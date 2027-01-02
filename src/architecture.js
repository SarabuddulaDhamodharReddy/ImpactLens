const MAX_GROUPS = 18,
  MAX_SCOPE = 24,
  MAX_VISIBLE_EDGES = 32;
const roleNames = {
  pages: 'Pages',
  components: 'UI Components',
  context: 'State & Context',
  contexts: 'State & Context',
  utils: 'Utilities',
  utilities: 'Utilities',
  hooks: 'Hooks',
  routes: 'API Routes',
  controllers: 'Controllers',
  services: 'Services',
  models: 'Data Models',
  schemas: 'Data Schemas',
  middleware: 'Middleware',
  config: 'Configuration',
  configs: 'Configuration',
  public: 'Static Assets',
  assets: 'Static Assets',
  api: 'API Client',
  lib: 'Libraries',
  tests: 'Tests',
  test: 'Tests',
  fixtures: 'Fixtures',
  docs: 'Documentation',
  database: 'Database',
  db: 'Database',
  styles: 'Styles',
  store: 'State Store',
};
const fileName = (p) => p.split('/').at(-1);
const familyOf = (p) => {
  let first = p.split('/')[0].toLowerCase();
  if (['frontend', 'client', 'web', 'ui', 'app'].includes(first)) return 'Frontend';
  if (['backend', 'server', 'api'].includes(first)) return 'Backend';
  if (['test', 'tests', '__tests__'].includes(first)) return 'Tests';
  return 'Shared';
};
function area(file) {
  const parts = file.split('/'),
    family = familyOf(file);
  if (parts.length === 1)
    return {
      key: 'root',
      title: 'Project metadata',
      path: 'Repository root',
      family: 'Configuration',
    };
  const base = parts[0];
  let idx = 1;
  if (parts[idx] === 'src' && parts.length > 2) idx++;
  if (base === 'src') idx = 1;
  const folder = idx < parts.length - 1 ? parts[idx] : '';
  if (!folder)
    return {
      key: parts.slice(0, idx).join('/') + '::entry',
      title:
        family === 'Frontend'
          ? idx === 1
            ? 'Frontend configuration'
            : 'App shell'
          : family === 'Backend'
            ? 'Server entry & config'
            : base === 'src'
              ? 'Application entry'
              : base,
      path: parts.slice(0, idx).join('/'),
      family,
    };
  const key = parts.slice(0, idx + 1).join('/');
  return {
    key,
    title:
      roleNames[folder.toLowerCase()] ||
      folder.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase()),
    path: key,
    family: folder === 'tests' || folder === 'test' ? 'Tests' : family,
  };
}
function statusFor(files, report) {
  const changed = new Set((report?.modules?.assessments || []).map((x) => x.file)),
    impacted = new Map((report?.modules?.impacts || []).map((x) => [x.file, x.level]));
  if (files.some((p) => changed.has(p))) return 'changed';
  if (files.some((p) => impacted.get(p) === 'direct')) return 'direct';
  if (files.some((p) => impacted.get(p) === 'transitive')) return 'transitive';
  return 'neutral';
}
export function buildArchitecture(graph, report = null, scope = null) {
  const paths = [
    ...new Set([
      ...(graph?.modules?.nodes || []).map((n) => n.file || n.id),
      ...(report?.modules?.assessments || [])
        .filter((x) => x.type === 'DELETED')
        .map((x) => x.file),
    ]),
  ].sort();
  const symbols = new Map();
  for (const s of graph?.symbols || []) symbols.set(s.file, (symbols.get(s.file) || 0) + 1);
  const sourceEdges = new Map();
  for (const e of [...(graph?.modules?.edges || []), ...(report?.modules?.baseline?.edges || [])])
    sourceEdges.set(e.from + '|' + e.to, e);
  const central = new Map(paths.map((p) => [p, 0]));
  for (const e of sourceEdges.values()) {
    central.set(e.from, (central.get(e.from) || 0) + 1);
    central.set(e.to, (central.get(e.to) || 0) + 1);
  }
  const sortByWeight = (a, b) =>
    b.members.reduce((n, f) => n + (central.get(f) || 0), 0) -
      a.members.reduce((n, f) => n + (central.get(f) || 0), 0) || a.id.localeCompare(b.id);
  const raw = new Map();
  for (const p of paths) {
    const a = area(p),
      key = paths.length <= 10 ? 'file:' + p : a.key;
    let group = raw.get(key);
    if (!group) {
      group = {
        id: key,
        title: paths.length <= 10 ? fileName(p) : a.title,
        path: paths.length <= 10 ? p : a.path,
        family: a.family,
        members: [],
      };
      raw.set(key, group);
    }
    group.members.push(p);
  }
  let groups = [...raw.values()].sort(sortByWeight);
  if (groups.length > MAX_GROUPS) {
    const keep = groups.slice(0, MAX_GROUPS - 1),
      others = groups.slice(MAX_GROUPS - 1).flatMap((x) => x.members);
    groups = [
      ...keep,
      {
        id: 'other',
        title: 'Other project files',
        path: 'Additional components',
        family: 'Shared',
        members: others,
      },
    ];
  }
  const scoped = groups.find((g) => g.id === scope);
  let nodes;
  if (scoped) {
    const members = [...scoped.members].sort(
      (a, b) => (central.get(b) || 0) - (central.get(a) || 0) || a.localeCompare(b)
    );
    const visible = members.slice(0, MAX_SCOPE - 1);
    nodes = visible.map((p) => ({
      id: 'file:' + p,
      title: fileName(p),
      path: p,
      family: scoped.family,
      members: [p],
    }));
    if (members.length > visible.length)
      nodes.push({
        id: 'scope:other',
        title: 'Additional files',
        path: scoped.path,
        family: scoped.family,
        members: members.slice(visible.length),
      });
    // Retain immediate neighbouring architecture components for orientation, but cap the detail.
    const inside = new Set(scoped.members),
      neighbors = new Set();
    for (const e of sourceEdges.values()) {
      if (inside.has(e.from) && !inside.has(e.to)) neighbors.add(e.to);
      if (inside.has(e.to) && !inside.has(e.from)) neighbors.add(e.from);
    }
    for (const g of groups
      .filter((x) => x.id !== scope && x.members.some((f) => neighbors.has(f)))
      .slice(0, 6))
      nodes.push({ ...g, context: true });
  } else nodes = groups;
  const mapping = new Map();
  for (const n of nodes) for (const f of n.members) mapping.set(f, n.id);
  const aggregate = new Map();
  for (const e of sourceEdges.values()) {
    const from = mapping.get(e.from),
      to = mapping.get(e.to);
    if (!from || !to || from === to) continue;
    const key = from + '→' + to;
    let link = aggregate.get(key);
    if (!link) {
      link = { id: key, from, to, count: 0, kinds: new Set(), evidence: [], heuristic: false };
      aggregate.set(key, link);
    }
    link.count++;
    link.kinds.add(e.kind);
    if (link.evidence.length < 8) link.evidence.push({ from: e.from, to: e.to, kind: e.kind });
    if (e.certainty === 'heuristic') link.heuristic = true;
  }
  const allEdges = [...aggregate.values()].sort(
    (a, b) => b.count - a.count || a.id.localeCompare(b.id)
  );
  const edges = allEdges.slice(0, MAX_VISIBLE_EDGES).map((e) => ({
    ...e,
    kinds: [...e.kinds],
    label:
      e.count === 1
        ? e.kinds.has('CALLS')
          ? 'calls'
          : e.kinds.has('IMPORTS')
            ? 'imports'
            : 'uses'
        : e.count + ' links',
  }));
  return {
    scope: scoped ? { id: scoped.id, title: scoped.title, path: scoped.path } : null,
    groups: groups.length,
    files: paths.length,
    nodes: nodes.map((n) => ({
      ...n,
      files: n.members.length,
      symbols: n.members.reduce((v, f) => v + (symbols.get(f) || 0), 0),
      status: statusFor(n.members, report),
      drillable: n.members.length > 1 && !n.context && n.id !== 'scope:other',
    })),
    edges,
    hiddenEdges: allEdges.length - edges.length,
  };
}
export function architectureMermaid(model) {
  const sanitize = (s) =>
    String(s)
      .replace(/["<>\n\r]/g, ' ')
      .replace(/&/g, 'and');
  const ids = new Map(model.nodes.map((n, i) => [n.id, 'n' + i]));
  return [
    'flowchart LR',
    ...model.nodes.map(
      (n) =>
        '  ' +
        ids.get(n.id) +
        '["' +
        sanitize(n.family + ' / ' + n.title) +
        ' (' +
        n.files +
        ' files)"]'
    ),
    ...model.edges.map(
      (e) => '  ' + ids.get(e.from) + ' -->|' + sanitize(e.label) + '| ' + ids.get(e.to)
    ),
  ].join('\n');
}
/** File-first, symbol-second, local-variable-third navigation. */
export function buildHierarchy(graph, report, scope = { type: 'files' }) {
  const pathSet = new Set([
      ...(graph?.modules?.nodes || []).map((n) => n.file || n.id),
      ...(report?.modules?.assessments || [])
        .filter((x) => x.type === 'DELETED')
        .map((x) => x.file),
    ]),
    paths = [...pathSet].sort();
  const symbols = new Map(
    [...(graph?.symbols || []), ...(report?.changes || []).filter((x) => x.type === 'DELETED')].map(
      (x) => [x.id, x]
    )
  );
  const allEdges = new Map();
  for (const e of [...(graph?.modules?.edges || []), ...(report?.modules?.baseline?.edges || [])])
    allEdges.set(e.from + '|' + e.to, e);
  const symEdges = [...(graph?.edges || []), ...(report?.baseline?.edges || [])];
  if (scope.type === 'symbol') {
    const s = symbols.get(scope.id);
    if (!s) return buildHierarchy(graph, report, { type: 'files' });
    const locals = s.locals || [],
      nodes = [
        {
          id: s.id,
          title: s.qualified,
          path: s.file,
          family: area(s.file).family,
          status: statusFor([s.file], report),
          kind: s.kind,
          scopeType: 'symbol',
          members: [s.file],
          files: 1,
          symbols: locals.length,
        },
      ];
    const edges = [];
    for (let i = 0; i < locals.length; i++) {
      let v = locals[i],
        id = 'local:' + i;
      nodes.push({
        id,
        title: v.name,
        path: 'line ' + v.line,
        family: 'Variables',
        status: 'neutral',
        kind: v.kind,
        scopeType: 'local',
        members: [],
        files: 0,
        symbols: 0,
        detail: v.type,
      });
      edges.push({
        id: s.id + '→' + id,
        from: s.id,
        to: id,
        label: v.kind === 'parameter' ? 'parameter' : 'declares',
        count: 1,
        evidence: [],
      });
    }
    const seen = new Set();
    for (const e of symEdges.filter((e) => e.from === s.id && !e.to.startsWith('file:'))) {
      const t = symbols.get(e.to);
      if (!t || seen.has(t.id) || t.id === s.id || nodes.length >= 35) continue;
      seen.add(t.id);
      nodes.push({
        id: t.id,
        title: t.qualified,
        path: t.file,
        family: area(t.file).family,
        status: statusFor([t.file], report),
        kind: t.kind,
        scopeType: 'symbol',
        members: [t.file],
        files: 1,
        symbols: (t.locals || []).length,
      });
      edges.push({
        id: s.id + '→' + t.id,
        from: s.id,
        to: t.id,
        label: e.kind.toLowerCase(),
        count: 1,
        evidence: [{ from: s.id, to: t.id }],
      });
    }
    return {
      scope,
      nodes,
      edges,
      groups: [],
      files: 1,
      hiddenEdges: 0,
      title: s.qualified + ' · variables and dependencies',
      path: s.file,
    };
  }
  if (scope.type === 'file') {
    const file = scope.id,
      items = [...symbols.values()].filter((x) => x.file === file),
      selected = items.slice(0, 45),
      root = 'root:' + file,
      nodes = [
        {
          id: root,
          title: fileName(file),
          path: file,
          family: area(file).family,
          status: statusFor([file], report),
          kind: 'file',
          scopeType: 'fileRoot',
          members: [file],
          files: 1,
          symbols: items.length,
        },
      ];
    const changed = new Set((report?.changes || []).map((x) => x.id)),
      impacts = new Map((report?.impacts || []).map((x) => [x.id, x.level]));
    for (const s of selected)
      nodes.push({
        id: s.id,
        title: s.qualified,
        path: s.signature,
        family: area(file).family,
        status: changed.has(s.id) ? 'changed' : impacts.get(s.id) || 'neutral',
        kind: s.kind,
        scopeType: 'symbol',
        members: [file],
        files: 1,
        symbols: (s.locals || []).length,
        detail: 'Line ' + s.start,
      });
    const ids = new Set(selected.map((x) => x.id)),
      edges = selected.map((s) => ({
        id: 'contains:' + s.id,
        from: ids.has(s.parent) ? s.parent : root,
        to: s.id,
        label: 'contains',
        count: 1,
        evidence: [],
        heuristic: true,
      }));
    const seen = new Set();
    for (const e of symEdges) {
      if (ids.has(e.from) && ids.has(e.to) && !seen.has(e.from + '|' + e.to) && e.from !== e.to) {
        seen.add(e.from + '|' + e.to);
        edges.push({
          id: 'edge:' + e.from + '|' + e.to,
          from: e.from,
          to: e.to,
          label: e.kind.toLowerCase(),
          count: 1,
          evidence: [{ from: e.from, to: e.to }],
        });
      }
    }
    return {
      scope,
      nodes,
      edges: edges.slice(0, 75),
      groups: [],
      files: 1,
      hiddenEdges: Math.max(0, edges.length - 75),
      hiddenNodes: items.length - selected.length,
      title: fileName(file) + ' · symbols',
      path: file,
    };
  }
  // Default overview: actual files grouped into named directory/role sections.
  const filtered = scope.type === 'folder' ? paths.filter((p) => area(p).key === scope.id) : paths;
  const overviewLimit = scope.type === 'folder' ? 60 : 60,
    visible = filtered.slice(0, overviewLimit);
  const groupsMap = new Map(),
    counts = new Map();
  for (const s of symbols.values()) counts.set(s.file, (counts.get(s.file) || 0) + 1);
  const nodes = visible.map((file) => {
    const a = area(file);
    if (!groupsMap.has(a.key))
      groupsMap.set(a.key, {
        id: 'group:' + a.key,
        title: a.title,
        path: a.path,
        family: a.family,
      });
    return {
      id: 'file:' + file,
      title: fileName(file),
      path: file,
      family: a.family,
      kind: 'file',
      scopeType: 'file',
      groupId: 'group:' + a.key,
      members: [file],
      files: 1,
      symbols: counts.get(file) || 0,
      status: statusFor([file], report),
    };
  });
  const ids = new Set(visible),
    edges = [...allEdges.values()]
      .filter((e) => ids.has(e.from) && ids.has(e.to))
      .slice(0, 85)
      .map((e) => ({
        id: e.from + '→' + e.to,
        from: 'file:' + e.from,
        to: 'file:' + e.to,
        label: e.kind === 'CALLS' ? 'calls' : e.kind === 'IMPORTS' ? 'imports' : 'uses',
        count: 1,
        evidence: [e],
        heuristic: e.certainty === 'heuristic',
      }));
  return {
    scope,
    nodes,
    edges,
    groups: [...groupsMap.values()],
    files: paths.length,
    hiddenNodes: filtered.length - visible.length,
    hiddenEdges: Math.max(
      0,
      [...allEdges.values()].filter((e) => ids.has(e.from) && ids.has(e.to)).length - 85
    ),
    title: 'File dependency overview',
    path: 'Repository',
    allFolders: [
      ...new Map(
        paths.map((p) => {
          const x = area(p);
          return [x.key, x];
        })
      ).values(),
    ],
  };
}
