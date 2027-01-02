const prefix = 'workspace/';
const safePath = (p) =>
  typeof p === 'string' &&
  p.length > 0 &&
  p.length < 251 &&
  !p.startsWith('/') &&
  !p.split('/').includes('..') &&
  !p.includes('\\') &&
  !p.includes('\0') &&
  !p.split('/').includes('node_modules') &&
  !/(?:^|\/)\.env(?:\.|$)/.test(p) &&
  !/\.(?:pem|key|p12|pfx)$/i.test(p);
export const externalPath = (p) => prefix + p;
// Imported code stays in a subdirectory. The synthetic project root has no
// imported scripts, dependencies, or entry points, and does not auto-run them.
export function toStackBlitzProject(name, files) {
  const safe = Object.entries(files).filter(([p, s]) => safePath(p) && typeof s === 'string');
  if (safe.length !== Object.keys(files).length)
    throw Error('Remove sensitive or unsupported file paths before sharing with StackBlitz.');
  return {
    title: 'ImpactLens - ' + name,
    description:
      'Temporary editor workspace for static analysis. Imported code is not configured to run.',
    template: 'node',
    files: {
      'index.html':
        '<!doctype html><html><body><p>ImpactLens editing workspace. No imported code runs automatically.</p></body></html>',
      'package.json': JSON.stringify(
        {
          name: 'impactlens-editor-workspace',
          version: '1.0.0',
          private: true,
          scripts: {},
          dependencies: {},
          stackblitz: { installDependencies: false, startCommand: false, compileTrigger: 'auto' },
        },
        null,
        2
      ),
      ...Object.fromEntries(safe.map(([p, s]) => [externalPath(p), s])),
    },
    settings: { compile: { trigger: 'auto', clearConsole: false } },
  };
}
export function fromStackBlitzSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot))
    throw Error('StackBlitz did not return a valid file snapshot.');
  const files = {};
  let total = 0;
  for (const [p, s] of Object.entries(snapshot)) {
    if (!p.startsWith(prefix)) continue;
    const file = p.slice(prefix.length);
    if (!safePath(file) || typeof s !== 'string')
      throw Error('StackBlitz snapshot contains unsupported or sensitive files.');
    total += new TextEncoder().encode(s).length;
    if (total > 4_000_000 || Object.keys(files).length >= 300)
      throw Error('External editor snapshot exceeds the supported size.');
    Object.defineProperty(files, file, {
      value: s,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return files;
}
export async function snapshotFromVM(vm) {
  if (!vm || typeof vm.getFsSnapshot !== 'function')
    throw Error('StackBlitz is not connected yet.');
  return fromStackBlitzSnapshot(await vm.getFsSnapshot());
}
