import test from 'node:test';
import assert from 'node:assert/strict';
import { buildArchitecture, architectureMermaid } from '../src/architecture.js';
const files = Array.from({ length: 30 }, (_, i) =>
  i < 12
    ? 'frontend/src/pages/Page' + i + '.js'
    : i < 22
      ? 'backend/routes/route' + i + '.js'
      : 'backend/models/model' + i + '.js'
);
const graph = {
  modules: {
    nodes: files.map((file) => ({ id: file, file })),
    edges: [
      { from: files[0], to: files[12], kind: 'CALLS', certainty: 'resolved' },
      { from: files[1], to: files[13], kind: 'IMPORTS', certainty: 'resolved' },
      { from: files[12], to: files[22], kind: 'CALLS', certainty: 'resolved' },
    ],
  },
  symbols: [],
};
test('architecture groups real folders and aggregates evidence without invented connections', () => {
  const r = buildArchitecture(graph);
  assert.equal(r.nodes.length, 3);
  assert.equal(r.files, 30);
  assert.equal(r.edges.length, 2);
  assert.equal(r.edges.find((e) => e.count === 2).evidence.length, 2);
  assert.match(architectureMermaid(r), /flowchart LR/);
});
test('architecture drill-down shows actual files and impact on grouped node', () => {
  let r = buildArchitecture(graph, {
    modules: { assessments: [{ file: files[0], type: 'MODIFIED' }], impacts: [] },
  });
  const pages = r.nodes.find((n) => n.title === 'Pages');
  assert.equal(pages.status, 'changed');
  const detail = buildArchitecture(graph, null, pages.id);
  assert.ok(detail.scope);
  assert.ok(detail.nodes.some((n) => n.path === files[0]));
});
test('large architecture remains bounded and accounts for all files', () => {
  const f = Array.from({ length: 90 }, (_, i) => 'root' + i + '/file.js');
  const g = { modules: { nodes: f.map((file) => ({ file })), edges: [] }, symbols: [] };
  const m = buildArchitecture(g);
  assert.ok(m.nodes.length <= 18);
  assert.equal(
    m.nodes.reduce((s, n) => s + n.files, 0),
    90
  );
});
import { buildHierarchy } from '../src/architecture.js';
import { buildWorkspaceTree, ancestors } from '../src/workspaceTree.js';
test('file overview displays actual file nodes in folder groups', () => {
  const m = buildHierarchy(graph);
  assert.equal(m.nodes.length, 30);
  assert.equal(m.groups.length, 3);
  assert.ok(m.nodes.every((n) => n.scopeType === 'file'));
});
test('file click reveals symbols and function click reveals locals', () => {
  const file = 'src/a.js',
    g = {
      modules: { nodes: [{ file }], edges: [] },
      symbols: [
        {
          id: file + '::f',
          qualified: 'f',
          file,
          kind: 'function',
          signature: 'f(x)',
          start: 1,
          locals: [
            { name: 'x', kind: 'parameter', line: 1 },
            { name: 'answer', kind: 'local variable', line: 2 },
          ],
        },
      ],
      edges: [],
    };
  let f = buildHierarchy(g, null, { type: 'file', id: file });
  assert.equal(f.nodes.length, 2);
  let s = buildHierarchy(g, null, { type: 'symbol', id: file + '::f' });
  assert.deepEqual(
    s.nodes.map((n) => n.title),
    ['f', 'x', 'answer']
  );
});
test('workspace explorer sorts folders before files and tracks ancestor paths', () => {
  const t = buildWorkspaceTree([
    'README.md',
    'backend/server.js',
    'backend/routes/auth.js',
    'frontend/src/App.js',
  ]);
  assert.deepEqual(
    t.map((n) => n.name),
    ['backend', 'frontend', 'README.md']
  );
  assert.equal(t[0].children[0].name, 'routes');
  assert.deepEqual(ancestors('backend/routes/auth.js'), ['backend', 'backend/routes']);
});
