import { Parser, Language } from 'web-tree-sitter';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const config = {
  javascript: ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts'],
  python: ['py'],
  java: ['java'],
  c: ['c', 'h'],
  cpp: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx'],
  go: ['go'],
  rust: ['rs'],
  ruby: ['rb'],
  php: ['php'],
  c_sharp: ['cs'],
};
export const supportedExtensions = Object.values(config).flat();
export function languageFor(file) {
  const ext = file.split('.').at(-1).toLowerCase();
  return Object.keys(config).find((lang) => config[lang].includes(ext));
}
await Parser.init();
const parsers = {};
async function loadParser(lang) {
  if (parsers[lang]) return;
  const p = new Parser();
  try {
    p.setLanguage(
      await Language.load(require.resolve('tree-sitter-wasms/out/tree-sitter-' + lang + '.wasm'))
    );
    parsers[lang] = p;
  } catch (e) {
    p.delete();
    throw e;
  }
}
for (const lang of ['python', 'java', 'c', 'cpp']) await loadParser(lang);
// Load extra grammar modules only when a project actually uses them.
export async function prepareLanguages(files) {
  for (const lang of new Set(
    Object.keys(files)
      .map(languageFor)
      .filter((x) => x && x !== 'javascript')
  )) {
    if (!parsers[lang]) await loadParser(lang);
  }
}
const field = (n, k) => n.childForFieldName(k);
const text = (n, k) => field(n, k)?.text || '';
const ident = (n) =>
  !n
    ? ''
    : /identifier$/.test(n.type)
      ? n.text
      : ident(field(n, 'declarator')) || ident(field(n, 'name'));
function declaration(n, lang) {
  if (lang === 'python' && n.type === 'function_definition')
    return { name: text(n, 'name'), kind: 'function', params: text(n, 'parameters') };
  if (lang === 'python' && n.type === 'class_definition')
    return { name: text(n, 'name'), kind: 'class', params: text(n, 'superclasses') };
  if (lang === 'java') {
    if (
      [
        'class_declaration',
        'interface_declaration',
        'enum_declaration',
        'record_declaration',
      ].includes(n.type)
    )
      return { name: text(n, 'name'), kind: 'class', params: text(n, 'superclass') };
    if (['method_declaration', 'constructor_declaration'].includes(n.type))
      return {
        name: text(n, 'name'),
        kind: 'method',
        params: text(n, 'parameters'),
        extra: text(n, 'type'),
      };
  }
  const generic = {
    go: ['function_declaration', 'method_declaration', 'type_declaration'],
    rust: ['function_item', 'struct_item', 'enum_item', 'trait_item'],
    ruby: ['method', 'singleton_method', 'class', 'module'],
    php: [
      'function_definition',
      'method_declaration',
      'class_declaration',
      'interface_declaration',
    ],
    c_sharp: [
      'method_declaration',
      'constructor_declaration',
      'class_declaration',
      'struct_declaration',
      'interface_declaration',
      'record_declaration',
    ],
  };
  if (generic[lang]?.includes(n.type)) {
    const name = text(n, 'name');
    if (!name) return null;
    const kind = /class|struct|enum|trait|interface|module|record|type_declaration/.test(n.type)
      ? 'class'
      : /method|constructor/.test(n.type)
        ? 'method'
        : 'function';
    return {
      name,
      kind,
      params: text(n, 'parameters'),
      extra: text(n, 'return_type') || text(n, 'result') || text(n, 'type'),
    };
  }
  if (lang === 'c' || lang === 'cpp') {
    if (n.type === 'function_definition') {
      const d = field(n, 'declarator');
      return {
        name: ident(d),
        kind: 'function',
        params: text(d, 'parameters'),
        extra: text(n, 'type'),
      };
    }
    if (['class_specifier', 'struct_specifier'].includes(n.type) && field(n, 'body'))
      return { name: text(n, 'name'), kind: 'class', params: '' };
  }
  return null;
}
function fingerprint(n) {
  const tokens = [];
  function walk(x) {
    if (x.type === 'comment') return;
    if (x.childCount === 0) tokens.push(x.type + ':' + x.text);
    else for (const c of x.children) walk(c);
  }
  walk(n);
  return crypto.createHash('sha256').update(tokens.join('|')).digest('hex');
}
export function buildOtherGraphs(groups) {
  const symbols = [],
    edges = [],
    unresolved = [],
    diagnostics = [],
    records = [],
    byLang = new Map(),
    byFile = new Map(),
    edgeKeys = new Set();
  const add = (from, to, kind, line, certainty = 'resolved') => {
    const key = from + '|' + to + '|' + kind;
    if (from !== to && !edgeKeys.has(key)) {
      edgeKeys.add(key);
      edges.push({ from, to, kind, line, certainty });
    }
  };
  for (const [lang, files] of Object.entries(groups)) {
    if (lang === 'javascript' || !parsers[lang]) continue;
    for (const [file, src] of Object.entries(files)) {
      const tree = parsers[lang].parse(src),
        root = tree.rootNode,
        rec = {
          lang,
          file,
          tree,
          root,
          imports: new Map(),
          staticImports: new Map(),
          package: '',
          module: file
            .replace(/\.[^.]+$/, '')
            .replaceAll('/', '.')
            .replace(/\.__init__$/, ''),
        };
      records.push(rec);
      if (root.hasError)
        diagnostics.push({
          file,
          line: 1,
          message: 'Parser reported syntax errors; partial analysis.',
        });
      const nodeOwners = new Map();
      rec.nodeOwners = nodeOwners;
      function scan(n, owner) {
        const d = declaration(n, lang);
        let current = owner;
        if (d?.name) {
          const qualified = owner ? owner.qualified + '.' + d.name : d.name;
          let id = file + '::' + qualified;
          const signature = (d.extra ? d.extra + ' ' : '') + d.name + (d.params || '');
          let sfx = 2;
          while (symbols.some((x) => x.id === id)) id = file + '::' + qualified + '#' + sfx++;
          current = {
            id,
            name: d.name,
            qualified,
            kind: d.kind,
            file,
            lang,
            start: n.startPosition.row + 1,
            end: n.endPosition.row + 1,
            signature,
            hash: fingerprint(n),
            exported: !d.name.startsWith('_'),
            parent: owner?.id || null,
            locals: [],
          };
          symbols.push(current);
          nodeOwners.set(n.id, current);
          (byLang.get(lang) || byLang.set(lang, []).get(lang)).push(current);
          (byFile.get(file) || byFile.set(file, []).get(file)).push(current);
          add('file:' + file, id, 'CONTAINS', current.start);
        }
        if (lang === 'python') {
          if (n.type === 'import_from_statement') {
            const module = text(n, 'module_name');
            for (const ch of n.namedChildren) {
              if (ch.id === field(n, 'module_name')?.id) continue;
              if (ch.type === 'aliased_import') {
                rec.imports.set(text(ch, 'alias'), { module, name: text(ch, 'name') });
              } else if (['dotted_name', 'identifier'].includes(ch.type))
                rec.imports.set(ch.text, { module, name: ch.text });
            }
          }
          if (n.type === 'import_statement') {
            for (const ch of n.namedChildren) {
              if (ch.type === 'aliased_import')
                rec.imports.set(text(ch, 'alias'), { module: text(ch, 'name'), name: '' });
              else rec.imports.set(ch.text.split('.')[0], { module: ch.text, name: '' });
            }
          }
        }
        if (lang === 'java' && n.type === 'package_declaration')
          rec.package = n.text.replace(/^package\s+|;$/g, '').trim();
        if (lang === 'java' && n.type === 'import_declaration') {
          const full = n.text.replace(/^import\s+|;$/g, '').trim();
          if (full.startsWith('static ')) {
            const a = full.slice(7).split('.');
            rec.staticImports.set(a.at(-1), a.slice(0, -1).join('.'));
          } else if (!full.endsWith('.*'))
            rec.imports.set(full.split('.').at(-1), { module: full });
        }
        if (current) {
          const parameters = [
            'parameters',
            'formal_parameters',
            'formal_parameter_list',
            'parameter_list',
            'method_parameters',
            'function_value_parameters',
          ];
          const isParameterContainer = parameters.includes(n.type);
          const localNodes = [
            'variable_declarator',
            'assignment',
            'short_var_declaration',
            'let_declaration',
            'local_variable_declaration',
            'simple_parameter',
            'formal_parameter',
            'parameter_declaration',
            'parameter',
          ];
          const addLocal = (name, kind) => {
            if (!name) return;
            const line = n.startPosition.row + 1;
            if (
              current.locals.length < 100 &&
              !current.locals.some((x) => x.name === name && x.kind === kind)
            )
              current.locals.push({ name, kind, line, type: text(n, 'type') || null });
          };
          if (isParameterContainer)
            for (const c of n.namedChildren) {
              const name =
                text(c, 'name') ||
                text(c, 'pattern') ||
                ident(field(c, 'declarator')) ||
                (['identifier', 'simple_identifier', 'variable_name'].includes(c.type)
                  ? c.text
                  : '');
              addLocal(name, 'parameter');
            }
          if (localNodes.includes(n.type)) {
            const name =
              text(n, 'name') ||
              text(n, 'left') ||
              text(n, 'pattern') ||
              ident(field(n, 'declarator'));
            if (name && /^[\w$]+$/.test(name))
              addLocal(name, /parameter/.test(n.type) ? 'parameter' : 'local variable');
          }
        }
        for (const c of n.namedChildren) scan(c, current);
      }
      scan(root, null);
    }
  }
  const recByFile = new Map(records.map((r) => [r.file, r]));
  function pyModule(r, q) {
    if (q.startsWith('.')) {
      const n = q.match(/^\.+/)[0].length,
        base = r.module.split('.');
      base.pop();
      for (let i = 1; i < n; i++) base.pop();
      q = [...base, q.slice(n)].filter(Boolean).join('.');
    }
    return records.filter(
      (x) => x.lang === 'python' && (x.module === q || x.module.endsWith('.' + q))
    );
  }
  const classCandidates = (lang, name, pkg) =>
    (byLang.get(lang) || []).filter(
      (s) =>
        s.kind === 'class' && s.name === name && (!pkg || recByFile.get(s.file)?.package === pkg)
    );
  function unique(arr) {
    return arr.length === 1 ? arr[0] : null;
  }
  for (const r of records) {
    const local = byFile.get(r.file) || [],
      all = byLang.get(r.lang) || [];
    const top = (file, name) =>
      (byFile.get(file) || []).filter((s) => s.name === name && !s.parent);
    for (const data of r.imports.values()) {
      const sources =
        r.lang === 'python'
          ? pyModule(r, data.module)
          : records.filter(
              (x) =>
                x.lang === 'java' &&
                x.package === data.module.split('.').slice(0, -1).join('.') &&
                (byFile.get(x.file) || []).some(
                  (s) => s.kind === 'class' && s.name === data.module.split('.').at(-1)
                )
            );
      if (sources.length === 1) add('file:' + r.file, 'file:' + sources[0].file, 'IMPORTS', 1);
    }
    function callTarget(expression, owner) {
      if (r.lang === 'python') {
        if (expression.includes('.')) {
          const [obj, name] = expression.split('.');
          if (obj === 'self' || obj === 'cls') {
            let parent = local.find((s) => s.id === owner.parent);
            return unique(local.filter((s) => s.parent === parent?.id && s.name === name));
          }
          const imp = r.imports.get(obj);
          if (imp && !imp.name)
            return unique(pyModule(r, imp.module).flatMap((m) => top(m.file, name)));
          return null;
        }
        const imp = r.imports.get(expression);
        if (imp?.name) return unique(pyModule(r, imp.module).flatMap((m) => top(m.file, imp.name)));
        return unique(
          local.filter((s) => s.name === expression && (s.parent === owner.parent || !s.parent))
        );
      }
      if (r.lang === 'java') {
        let [obj, name] = expression.includes('.')
          ? expression.split('.').slice(-2)
          : ['', expression];
        if (!obj && r.staticImports.has(name)) {
          const f = r.staticImports.get(name).split('.');
          obj = f.pop();
          const candidates = classCandidates('java', obj, f.join('.'));
          return unique(
            candidates.flatMap((cl) => all.filter((s) => s.parent === cl.id && s.name === name))
          );
        }
        if (!obj || obj === 'this')
          return unique(local.filter((s) => s.name === name && s.parent === owner.parent));
        const imp = r.imports.get(obj),
          pkg = imp ? imp.module.split('.').slice(0, -1).join('.') : r.package;
        return unique(
          classCandidates('java', obj, pkg).flatMap((cl) =>
            all.filter((s) => s.parent === cl.id && s.name === name)
          )
        );
      }
      // C/C++: only uniquely named calls in the same translation unit; cross-unit
      // linkage and member dispatch require semantic tooling and are not inferred.
      return expression.includes('.') || expression.includes('::')
        ? null
        : unique(
            local.filter(
              (s) =>
                s.name === expression &&
                ['function', 'method'].includes(s.kind) &&
                (s.parent === owner.parent || !s.parent)
            )
          );
    }
    function references(n, owner) {
      const own = r.nodeOwners.get(n.id) || owner;
      let call = '';
      if (own) {
        if (r.lang === 'python' && n.type === 'call') call = text(n, 'function');
        if (r.lang === 'java' && n.type === 'method_invocation')
          call = (text(n, 'object') ? text(n, 'object') + '.' : '') + text(n, 'name');
        if (['c', 'cpp'].includes(r.lang) && n.type === 'call_expression')
          call = text(n, 'function');
        if (['go', 'rust'].includes(r.lang) && n.type === 'call_expression')
          call = text(n, 'function');
        if (r.lang === 'ruby' && n.type === 'call' && !field(n, 'receiver'))
          call = text(n, 'method');
        if (r.lang === 'php' && n.type === 'function_call_expression') call = text(n, 'function');
        if (r.lang === 'c_sharp' && n.type === 'invocation_expression') call = text(n, 'function');
        if (call) {
          const target = callTarget(call, own);
          if (target)
            add(
              own.id,
              target.id,
              'CALLS',
              n.startPosition.row + 1,
              ['python', 'c', 'cpp'].includes(r.lang) ? 'resolved' : 'conservative'
            );
          else
            unresolved.push({
              file: r.file,
              line: n.startPosition.row + 1,
              kind: 'unresolved call',
              expression: call,
            });
        }
      }
      for (const ch of n.namedChildren) references(ch, own);
    }
    references(r.root, null);
  }
  for (const r of records) r.tree.delete();
  return { symbols, edges, unresolved, diagnostics };
}
