import test from 'node:test';
import assert from 'node:assert/strict';
import { assessSwitch, changedFiles, reconcileSnapshot } from '../src/repositorySwitch.js';
test('unchanged external editor can be switched without warning', async () => {
  const baseline = { 'a.js': 'x' };
  const r = await assessSwitch({
    baseline,
    workspace: baseline,
    active: true,
    vm: {},
    readSnapshot: async () => baseline,
  });
  assert.equal(r.changed.length, 0);
  assert.equal(r.unknown, false);
});
test('unsynchronized edits detected before repository switch', async () => {
  const baseline = { 'a.js': 'x', 'b.js': 'y' };
  const r = await assessSwitch({
    baseline,
    workspace: baseline,
    active: true,
    vm: {},
    readSnapshot: async () => ({ 'a.js': 'changed', 'c.js': 'new' }),
  });
  assert.deepEqual(r.changed, ['a.js', 'b.js', 'c.js']);
});
test('failed snapshot does not silently discard possibly unsaved changes', async () => {
  const baseline = { 'a.js': 'x' };
  const r = await assessSwitch({
    baseline,
    workspace: baseline,
    active: true,
    vm: {},
    readSnapshot: async () => {
      throw Error('offline');
    },
  });
  assert.equal(r.unknown, true);
});
test('provider-normalized initial snapshot is not mistaken for user edits', async () => {
  const baseline = { 'a.js': 'x\n' },
    initial = { 'a.js': 'x\r\n' };
  const r = await assessSwitch({
    baseline,
    workspace: baseline,
    active: true,
    vm: {},
    readSnapshot: async () => initial,
    initial,
    seed: baseline,
  });
  assert.deepEqual(r.changed, []);
});

test('analysis restores normalized unchanged files while preserving edits, additions and deletions', () => {
  const seed = { 'a.js': 'a\n', 'b.js': 'b\n', 'deleted.js': 'd' };
  const initial = { 'a.js': 'a\r\n', 'b.js': 'b\r\n', 'deleted.js': 'd', 'generated.js': 'g' };
  const current = { 'a.js': 'a\r\n', 'b.js': 'changed', 'generated.js': 'g', 'new.js': 'n' };
  const reconciled = reconcileSnapshot(seed, initial, current);
  assert.deepEqual(reconciled, { 'a.js': 'a\n', 'b.js': 'changed', 'new.js': 'n' });
  assert.deepEqual(changedFiles(seed, reconciled), ['b.js', 'deleted.js', 'new.js']);
});
