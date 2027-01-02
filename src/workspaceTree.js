export function buildWorkspaceTree(paths) {
  const root = { name: '', path: '', folder: true, children: new Map() };
  for (const file of [...new Set(paths)].sort()) {
    const parts = file.split('/').filter(Boolean);
    let node = root;
    for (let i = 0; i < parts.length; i++) {
      const path = parts.slice(0, i + 1).join('/'),
        folder = i < parts.length - 1;
      let child = node.children.get(parts[i]);
      if (!child) {
        child = { name: parts[i], path, folder, children: new Map() };
        node.children.set(parts[i], child);
      }
      node = child;
    }
  }
  function order(node) {
    return {
      ...node,
      children: [...node.children.values()]
        .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name))
        .map(order),
    };
  }
  return order(root).children;
}
export function ancestors(file) {
  const a = (file || '').split('/');
  return a.slice(0, -1).map((_, i) => a.slice(0, i + 1).join('/'));
}
