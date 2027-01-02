export function changedFiles(baseline, current) {
  return [...new Set([...Object.keys(baseline), ...Object.keys(current)])].filter(
    (file) => baseline[file] !== current[file]
  );
}
// Restore the original text for files the editor normalized but the user never edited.
export function reconcileSnapshot(seed, initial, current) {
  if (!seed || !initial) return current;
  const reconciled = [];
  for (const [file, content] of Object.entries(current)) {
    if (Object.hasOwn(initial, file) && initial[file] === content) {
      if (Object.hasOwn(seed, file)) reconciled.push([file, seed[file]]);
    } else {
      reconciled.push([file, content]);
    }
  }
  return Object.fromEntries(reconciled);
}
export async function assessSwitch({
  baseline,
  workspace,
  active,
  vm,
  readSnapshot,
  initial = null,
  seed = null,
}) {
  let current = workspace;
  if (active && vm) {
    try {
      current = reconcileSnapshot(seed || workspace, initial, await readSnapshot(vm));
    } catch {
      return { current, unknown: true, changed: changedFiles(baseline, current) };
    }
  }
  const changed = changedFiles(baseline, current);
  return { current, unknown: false, changed };
}
