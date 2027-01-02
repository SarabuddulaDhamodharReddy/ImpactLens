import test from 'node:test';
import assert from 'node:assert/strict';
import { assessSwitch, changedFiles } from '../src/repositorySwitch.js';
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
