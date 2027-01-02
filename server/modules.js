import path from 'node:path';
import crypto from 'node:crypto';
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const known = [
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.ts',
  '.tsx',
  '.mts',
  '.cts',
  '.py',
  '.java',
  '.c',
  '.h',
  '.cpp',
  '.cc',
  '.cxx',
  '.hpp',
  '.hh',
  '.hxx',
  '.go',
  '.rs',
  '.rb',
  '.php',
  '.cs',
  '.kt',
  '.kts',
  '.swift',
  '.scala',
  '.dart',
  '.lua',
  '.sh',
  '.bash',
  '.r',
  '.sql',
  '.html',
  '.css',
  '.scss',
  '.vue',
  '.svelte',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
  '.xml',
  '.gradle',
  '.clj',
  '.cljs',
  '.ex',
  '.exs',
  '.erl',
  '.hs',
  '.ml',
  '.mli',
  '.fs',
  '.fsx',
  '.vb',
  '.pl',
  '.pm',
  '.m',
  '.mm',
  '.zig',
  '.nim',
  '.jl',
  '.sol',
  '.groovy',
  '.proto',
  '.tf',
  '.cmake',
  '.md',
];
export const sourceFile = (p) => {
  const name = path.posix.basename(p).toLowerCase(),
    ext = path.posix.extname(name);
  if (
    /^\.env(?:\.|$)/.test(name) ||
    /\.(?:pem|key|p12|pfx|png|jpg|jpeg|gif|webp|svg|ico|mp[34]|wav|woff2?|ttf|zip|gz|tar|pdf|jar|class|dll|exe|so|a|o|bin|lock)$/.test(
      name
    ) ||
    /^(?:package-lock\.json|yarn\.lock)$/.test(name)
  )
    return false;
  return known.includes(ext) || !!ext || /^(dockerfile|makefile|gemfile|rakefile)$/i.test(name);
};
export function acceptableSource(s) {
  return !s.includes('\0') && !s.includes('\uFFFD');
}
export function fileGraph(files, symbolGraph) {
  const set = new Set(Object.keys(files)),
    edges = new Map(),
    sym = new Map(symbolGraph.symbols.map((x) => [x.id, x]));
  function link(from, to, kind, certainty) {
    if (from !== to && set.has(from) && set.has(to)) {
      const k = from + '|' + to;
      const old = edges.get(k);
      if (!old || old.certainty !== 'resolved') edges.set(k, { from, to, kind, certainty });
    }
  }
  for (const e of symbolGraph.edges) {
    const a = e.from.startsWith('file:') ? e.from.slice(5) : sym.get(e.from)?.file;
    const b = e.to.startsWith('file:') ? e.to.slice(5) : sym.get(e.to)?.file;
    if (a && b) link(a, b, e.kind, e.certainty || 'resolved');
  }
  // A deliberately conservative fallback: only paths resolving to one imported file.
  // Never guess based solely on a symbol name or external package.
  const ext = [...new Set([...set].map((x) => path.posix.extname(x)).filter(Boolean))];
  function resolve(file, spec) {
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
    const candidates = [
      base,
      ...ext.map((e) => base + e),
      ...ext.map((e) => base + '/index' + e),
    ].filter((x) => set.has(x));
    return candidates.length === 1 ? candidates[0] : null;
  }
  for (const [file, src] of Object.entries(files)) {
    const patterns = [
      /^\s*#\s*include\s*"([^"]+)"/gm,
      /\b(?:from\s+|import\s*)["'](\.?\.?\/[^"']+)["']/g,
      /\b(?:require|require_relative|include|load)\s*\(?\s*["']([^"']+)["']/g,
      /(?:src|href)\s*=\s*["'](\.?\.?\/[^"']+)["']/g,
    ];
    for (const pattern of patterns)
      for (const match of src.matchAll(pattern)) {
        const target = resolve(file, match[1]);
        if (target) link(file, target, 'PATH_REFERENCE', 'heuristic');
      }
  }
  return {
    nodes: [...set].sort().map((file) => ({
      id: file,
      file,
      name: path.posix.basename(file),
      kind: 'module',
      hash: sha(files[file]),
    })),
    edges: [...edges.values()],
  };
}
const entryPattern =
  /(^|\/)(main|index|app|server|startup|bootstrap|manage|application|program)(\.[^/]+)?$/i;
export function moduleAnalysis(before, after, symbolResult) {
  const baseline = fileGraph(before, symbolResult.baseline),
    workspace = fileGraph(after, symbolResult.workspace),
    old = new Map(baseline.nodes.map((x) => [x.id, x])),
    now = new Map(workspace.nodes.map((x) => [x.id, x]));
  const all = [...new Set([...old.keys(), ...now.keys()])],
    changed = all.filter((f) => old.get(f)?.hash !== now.get(f)?.hash);
  const union = new Map();
  for (const e of [...baseline.edges, ...workspace.edges]) union.set(e.from + '|' + e.to, e);
  const reverse = new Map();
  for (const e of union.values()) {
    if (!reverse.has(e.to)) reverse.set(e.to, []);
    reverse.get(e.to).push(e);
  }
  const symbolsByFile = new Map();
  for (const c of symbolResult.changes) {
    if (!symbolsByFile.has(c.file)) symbolsByFile.set(c.file, []);
    symbolsByFile.get(c.file).push(c);
  }
  const impacts = new Map(),
    assessments = [];
  for (const file of changed) {
    const q = [{ file, path: [file], heuristic: false }],
      seen = new Set([file]),
      entryPoints = [],
      affected = [];
    for (let i = 0; i < q.length; i++) {
      let cur = q[i];
      if (entryPattern.test(cur.file)) entryPoints.push(cur.file);
      for (const e of reverse.get(cur.file) || []) {
        if (seen.has(e.from)) continue;
        seen.add(e.from);
        const next = {
          file: e.from,
          path: [e.from, ...cur.path],
          heuristic: cur.heuristic || e.certainty !== 'resolved',
        };
        q.push(next);
        affected.push(next);
        const prior = impacts.get(e.from);
        if (!prior || next.path.length < prior.path.length)
          impacts.set(e.from, {
            ...next,
            source: file,
            distance: next.path.length - 1,
            level: next.path.length === 2 ? 'direct' : 'transitive',
            certainty: next.heuristic ? 'heuristic' : 'resolved',
          });
      }
    }
    const deletion = !now.has(file),
      addition = !old.has(file),
      changes = symbolsByFile.get(file) || [],
      contract = changes.some((x) => x.signatureChanged || x.type === 'DELETED'),
      direct = affected.filter((x) => x.path.length === 2).length,
      reach = affected.length;
    const score = Math.min(
      100,
      (deletion ? 35 : contract ? 30 : addition ? 5 : 10) +
        Math.min(30, direct * 10) +
        Math.min(15, Math.max(0, reach - direct) * 5) +
        (entryPoints.length ? 20 : 0)
    );
    const risk = score >= 80 ? 'Critical' : score >= 60 ? 'High' : score >= 30 ? 'Medium' : 'Low';
    const label = entryPoints.length
      ? deletion || contract
        ? 'Potential application-wide impact'
        : 'Entry-point dependency affected'
      : reach
        ? 'Dependent modules affected'
        : entryPattern.test(file)
          ? 'Possible entry point'
          : 'No resolved downstream modules';
    const suggestions = [];
    if (deletion) {
      suggestions.push(
        'Replace the deleted module with a compatible implementation or migrate every direct consumer before removing it.'
      );
    }
    for (const c of changes.filter((x) => x.signatureChanged && x.type === 'MODIFIED').slice(0, 5))
      suggestions.push(
        'Update callers of ' +
          c.qualified +
          ' from ' +
          c.previousSignature +
          ' to ' +
          c.signature +
          ' or preserve a backward-compatible wrapper/default parameter.'
      );
    if (direct)
      suggestions.push(
        'Review direct consumers: ' +
          affected
            .filter((x) => x.path.length === 2)
            .map((x) => x.file)
            .slice(0, 8)
            .join(', ') +
          '. Add call-site regression tests.'
      );
    if (entryPoints.length)
      suggestions.push(
        'Run startup and integration smoke tests for ' +
          entryPoints.join(', ') +
          '. Verify the application still initializes before merging.'
      );
    if (!suggestions.length)
      suggestions.push(
        'Run unit tests covering the edited behavior and manually inspect unresolved or dynamic dependencies.'
      );
    assessments.push({
      file,
      type: deletion ? 'DELETED' : addition ? 'ADDED' : 'MODIFIED',
      score,
      risk,
      label,
      direct,
      transitive: reach - direct,
      entryPoints,
      affected: affected.map((x) => x.file),
      suggestions,
      certainty: affected.some((x) => x.heuristic) ? 'mixed' : 'static',
      note: 'This is a static risk estimate, not proof that the application will crash.',
    });
  }
  const supported = all.filter(
    (x) =>
      symbolResult.baseline.symbols.some((s) => s.file === x) ||
      symbolResult.workspace.symbols.some((s) => s.file === x)
  );
  return {
    baseline,
    workspace,
    assessments,
    impacts: [...impacts.values()].sort((a, b) => a.distance - b.distance),
    summary: {
      changed: changed.length,
      direct: [...impacts.values()].filter((x) => x.level === 'direct').length,
      transitive: [...impacts.values()].filter((x) => x.level === 'transitive').length,
    },
    coverage: {
      fileCount: all.length,
      filesWithSymbols: supported.length,
      fileOnly: all.filter((x) => !supported.includes(x)),
    },
  };
}
