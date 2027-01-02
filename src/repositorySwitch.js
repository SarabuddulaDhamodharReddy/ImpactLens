export function changedFiles(baseline, current) {
  return [...new Set([...Object.keys(baseline), ...Object.keys(current)])].filter(
    (file) => baseline[file] !== current[file]
  );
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
      current = await readSnapshot(vm);
    } catch {
      return { current, unknown: true, changed: changedFiles(baseline, current) };
    }
  }
  const changed = initial
    ? Array.from(
        new Set([...changedFiles(baseline, seed || workspace), ...changedFiles(initial, current)])
      )
    : changedFiles(baseline, current);
  return { current, unknown: false, changed };
}
