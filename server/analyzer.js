import ts from 'typescript';
import path from 'node:path';
import crypto from 'node:crypto';
import { moduleAnalysis, fileGraph } from './modules.js';
import { buildOtherGraphs, languageFor } from './languages.js';
const ROOT = '/virtual';
const slash = (s) => s.replaceAll('\\', '/');
const normalize = (p) => path.posix.normalize('/' + slash(p)).slice(1);
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const opts = {
  allowJs: true,
  checkJs: false,
  noEmit: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  noLib: true,
  skipLibCheck: true,
};
function tokens(node) {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    true,
    ts.LanguageVariant.JSX,
    node.getText()
  );
  const arr = [];
  for (let k = scanner.scan(); k !== ts.SyntaxKind.EndOfFileToken; k = scanner.scan())
    arr.push(k + ':' + scanner.getTokenText());
  return arr.join('|');
}
function declarationInfo(n) {
  if (ts.isFunctionDeclaration(n)) return ['function', n.name?.text || 'default'];
  if (ts.isClassDeclaration(n)) return ['class', n.name?.text || 'default'];
  if (ts.isMethodDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isSetAccessorDeclaration(n))
    return ['method', n.name.getText()];
  if (ts.isConstructorDeclaration(n)) return ['constructor', 'constructor'];
  if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name))
    return [
      n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))
        ? 'function'
        : 'variable',
      n.name.text,
    ];
  return null;
}
function signature(n, name) {
  const m = ts.isVariableDeclaration(n) ? n.initializer : n;
  if (m?.parameters) return name + '(' + m.parameters.map((p) => p.getText()).join(', ') + ')';
  if (ts.isClassDeclaration(n))
    return 'class ' + name + ' ' + (n.heritageClauses || []).map((h) => h.getText()).join(' ');
  return name;
}
function buildJsGraph(input) {
  const files = Object.fromEntries(
    Object.entries(input).map(([p, s]) => [ROOT + '/' + normalize(p), s])
  );
  const host = ts.createCompilerHost(opts);
  host.fileExists = (f) => Object.hasOwn(files, slash(f));
  host.readFile = (f) => files[slash(f)];
  host.getSourceFile = (f, v) =>
    host.fileExists(f) ? ts.createSourceFile(f, host.readFile(f), v, true) : undefined;
  host.directoryExists = (d) =>
    Object.keys(files).some((f) => f.startsWith(slash(d).replace(/\/$/, '') + '/'));
  host.getCurrentDirectory = () => ROOT;
  host.realpath = (p) => p;
  host.getDirectories = () => [];
  const program = ts.createProgram(Object.keys(files), opts, host),
    checker = program.getTypeChecker();
  const symbols = [],
    edges = [],
    lookup = new Map(),
    byId = new Map(),
    unresolved = [],
    diagnostics = [];
  const keyFile = (sf) => sf.fileName.slice(ROOT.length + 1);
  const register = (n, owner, sf) => {
    const info = declarationInfo(n);
    let here = owner;
    if (info) {
      const [kind, name] = info;
      // Exclude locals to avoid noisy implementation detail; nested functions remain useful.
      if (kind !== 'variable' || !owner) {
        const qualified = owner ? owner.qualified + '.' + name : name;
        let id = keyFile(sf) + '::' + qualified;
        let count = 2;
        while (byId.has(id)) id = keyFile(sf) + '::' + qualified + '#' + count++;
        const start = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
          end = sf.getLineAndCharacterOfPosition(n.getEnd()).line + 1;
        const sym = {
          id,
          name,
          qualified,
          kind,
          file: keyFile(sf),
          start,
          end,
          signature: signature(n, name),
          hash: sha(tokens(n)),
          exported: !!(n.modifiers || n.parent?.parent?.modifiers || []).some(
            (m) => m.kind === ts.SyntaxKind.ExportKeyword
          ),
          parent: owner?.id || null,
        };
        symbols.push(sym);
        byId.set(id, sym);
        lookup.set(n, sym);
        here = sym;
      }
    }
    ts.forEachChild(n, (ch) => register(ch, here, sf));
  };
  for (const sf of program.getSourceFiles()) {
    register(sf, null, sf);
    for (const d of program.getSyntacticDiagnostics(sf))
      diagnostics.push({
        file: keyFile(sf),
        message: ts.flattenDiagnosticMessageText(d.messageText, ' '),
        line: d.start == null ? null : sf.getLineAndCharacterOfPosition(d.start).line + 1,
      });
  }
  // Local details are kept out of the global dependency graph and exposed on
  // demand when a developer drills into a particular symbol.
  for (const [node, sym] of lookup) {
    const locals = [],
      seen = new Set();
    function bind(name, kind, decl) {
      if (!name) return;
      if (ts.isIdentifier(name)) {
        const line = decl.getSourceFile().getLineAndCharacterOfPosition(decl.getStart()).line + 1,
          key = kind + '|' + name.text + '|' + line;
        if (!seen.has(key)) {
          seen.add(key);
          locals.push({ name: name.text, kind, line, type: decl.type?.getText() || null });
        }
      } else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name))
        for (const el of name.elements) if (ts.isBindingElement(el)) bind(el.name, kind, decl);
    }
    function scanLocal(n) {
      if (n !== node && lookup.has(n)) return;
      if (ts.isParameter(n)) bind(n.name, 'parameter', n);
      else if (ts.isVariableDeclaration(n) && n !== node) bind(n.name, 'local variable', n);
      else if (ts.isPropertyDeclaration(n)) bind(n.name, 'field', n);
      ts.forEachChild(n, scanLocal);
    }
    scanLocal(node);
    sym.locals = locals.slice(0, 100);
  }
  const ids = new Set();
  const add = (from, to, kind, line) => {
    if (!from || !to || from === to) return;
    const k = from + '|' + to + '|' + kind;
    if (!ids.has(k)) {
      ids.add(k);
      edges.push({ from, to, kind, line });
    }
  };
  function resolve(n) {
    let s = checker.getSymbolAtLocation(n);
    if (s && s.flags & ts.SymbolFlags.Alias) {
      try {
        s = checker.getAliasedSymbol(s);
      } catch {}
    }
    if (!s) return null;
    for (const d of s.declarations || []) {
      let cur = d;
      while (cur && !ts.isSourceFile(cur)) {
        if (lookup.has(cur)) return lookup.get(cur);
        cur = cur.parent;
      }
    }
    return null;
  }
  function scan(n, owner, sf) {
    const own = lookup.get(n) || owner,
      file = keyFile(sf),
      line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const spec = n.moduleSpecifier.text;
      if (spec.startsWith('.')) {
        const mod = ts.resolveModuleName(spec, sf.fileName, opts, host).resolvedModule;
        if (!mod) unresolved.push({ file, line, kind: 'import', expression: spec });
        else
          add(
            'file:' + file,
            'file:' + normalize(mod.resolvedFileName.slice(ROOT.length + 1)),
            'IMPORTS',
            line
          );
      }
    }
    if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && own) {
      const expr = n.expression,
        target = resolve(ts.isPropertyAccessExpression(expr) ? expr.name : expr);
      if (target) add(own.id, target.id, ts.isNewExpression(n) ? 'INSTANTIATES' : 'CALLS', line);
      else if (expr.kind === ts.SyntaxKind.ImportKeyword || ts.isElementAccessExpression(expr))
        unresolved.push({ file, line, kind: 'dynamic call', expression: expr.getText(sf) });
    }
    if (ts.isExpressionWithTypeArguments(n) && own) {
      let target = resolve(n.expression);
      if (target) add(own.id, target.id, 'EXTENDS', line);
    }
    if (
      ts.isIdentifier(n) &&
      own &&
      n !== n.parent?.name &&
      !(ts.isPropertyAccessExpression(n.parent) && n === n.parent.expression)
    ) {
      const target = resolve(n);
      if (target && target.id !== own.id) add(own.id, target.id, 'REFERENCES', line);
    }
    ts.forEachChild(n, (ch) => scan(ch, own, sf));
  }
  for (const sf of program.getSourceFiles()) scan(sf, null, sf);
  for (const s of symbols) add('file:' + s.file, s.id, 'CONTAINS', s.start);
  return { symbols, edges, unresolved, diagnostics, files: Object.keys(input).sort() };
}
export function buildGraph(input) {
  const groups = {};
  for (const [file, source] of Object.entries(input)) {
    const lang = languageFor(file);
    if (lang) (groups[lang] ??= {})[file] = source;
  }
  const js = buildJsGraph(groups.javascript || {});
  const others = buildOtherGraphs(groups);
  const graph = {
    symbols: [...js.symbols, ...others.symbols],
    edges: [...js.edges, ...others.edges],
    unresolved: [...js.unresolved, ...others.unresolved],
    diagnostics: [...js.diagnostics, ...others.diagnostics],
    files: Object.keys(input).sort(),
  };
  graph.modules = fileGraph(input, graph);
  return graph;
}
export function analyze(before, after) {
  const baseline = buildGraph(before),
    workspace = buildGraph(after),
    old = new Map(baseline.symbols.map((s) => [s.id, s])),
    now = new Map(workspace.symbols.map((s) => [s.id, s]));
  const changes = [];
  for (const [id, s] of old) {
    const next = now.get(id);
    if (!next) changes.push({ ...s, type: 'DELETED', signatureChanged: true });
    else if (s.hash !== next.hash || s.signature !== next.signature)
      changes.push({
        ...next,
        type: 'MODIFIED',
        signatureChanged: s.signature !== next.signature,
        previousSignature: s.signature,
      });
  }
  for (const [id, s] of now)
    if (!old.has(id)) changes.push({ ...s, type: 'ADDED', signatureChanged: false });
  const adjacency = new Map(),
    union = new Map();
  for (const e of [...baseline.edges, ...workspace.edges])
    if (!e.from.startsWith('file:') && !e.to.startsWith('file:'))
      union.set(e.from + '|' + e.to + '|' + e.kind, e);
  for (const e of union.values()) {
    if (!adjacency.has(e.to)) adjacency.set(e.to, []);
    adjacency.get(e.to).push(e.from);
  }
  const changed = new Set(changes.map((c) => c.id)),
    impacted = new Map();
  for (const c of changes) {
    const seen = new Set([c.id]),
      q = [{ id: c.id, trail: [c.id] }];
    for (let i = 0; i < q.length; i++) {
      const cur = q[i];
      for (const next of adjacency.get(cur.id) || []) {
        if (seen.has(next)) continue;
        seen.add(next);
        const trail = [next, ...cur.trail];
        q.push({ id: next, trail });
        if (changed.has(next)) continue;
        const s = now.get(next) || old.get(next);
        if (!s) continue;
        const d = trail.length - 1,
          score = Math.min(
            100,
            (c.signatureChanged ? 40 : 15) + (d === 1 ? 20 : 15) + (s.exported ? 15 : 0)
          );
        const risk =
          score >= 80 ? 'Critical' : score >= 60 ? 'High' : score >= 30 ? 'Medium' : 'Low';
        const entry = {
          ...s,
          distance: d,
          level: d === 1 ? 'direct' : 'transitive',
          path: trail,
          source: c.id,
          score,
          risk,
        };
        const prior = impacted.get(next);
        if (
          !prior ||
          entry.distance < prior.distance ||
          (entry.distance === prior.distance && entry.score > prior.score)
        )
          impacted.set(next, entry);
      }
    }
  }
  const impacts = [...impacted.values()].sort(
    (a, b) => a.distance - b.distance || b.score - a.score || a.id.localeCompare(b.id)
  );
  const modules = moduleAnalysis(before, after, { baseline, workspace, changes, impacts });
  return {
    baseline,
    workspace,
    changes,
    impacts,
    modules,
    changedFiles: [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
      (f) => before[f] !== after[f]
    ),
    affectedFiles: [...new Set(impacts.map((x) => x.file))],
    summary: {
      changes: changes.length,
      direct: impacts.filter((i) => i.level === 'direct').length,
      transitive: impacts.filter((i) => i.level === 'transitive').length,
    },
    warnings: [...workspace.unresolved, ...workspace.diagnostics],
    explanation: changes.length
      ? 'Potential impacts are derived from resolved static dependencies, not confirmed runtime failures. Review changed contracts and affected callers.'
      : modules.summary.changed
        ? 'File-level changes detected; inspect module evidence and coverage.'
        : 'No symbol changes detected.',
  };
}
