import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toStackBlitzProject,
  fromStackBlitzSnapshot,
  snapshotFromVM,
} from '../src/stackblitzAdapter.js';
test('external editor receives source under isolated workspace path and no root scripts', () => {
  const p = toStackBlitzProject('sample', {
    'package.json': '{"scripts":{"postinstall":"bad"}}',
    'src/index.js': 'export const x=1',
  });
  assert.equal(p.files['workspace/package.json'], '{"scripts":{"postinstall":"bad"}}');
  assert.deepEqual(JSON.parse(p.files['package.json']).scripts, {});
  assert.equal(JSON.parse(p.files['package.json']).stackblitz.installDependencies, false);
  assert.equal(p.files['workspace/src/index.js'], 'export const x=1');
});
test('snapshot returns edited, added and deleted files, excludes synthetic root', async () => {
  const snapshot = {
    'index.html': 'demo',
    'package.json': '{}',
    'workspace/src/x.js': 'export const x=2',
    'workspace/src/y.py': 'def y(): return 1',
  };
  const r = await snapshotFromVM({ getFsSnapshot: async () => snapshot });
  assert.deepEqual(r, { 'src/x.js': 'export const x=2', 'src/y.py': 'def y(): return 1' });
});
test('sensitive files and traversal paths are declined', () => {
  assert.throws(() => toStackBlitzProject('sample', { '.env': 'SECRET=x' }));
  assert.throws(() => fromStackBlitzSnapshot({ 'workspace/../outside.js': 'x' }));
});
