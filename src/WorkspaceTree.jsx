import React, { useState, useEffect, useMemo } from 'react';
import { buildWorkspaceTree, ancestors } from './workspaceTree.js';
export default function WorkspaceTree({ files, dirty, baseline, selected, onOpen }) {
  const [expanded, setExpanded] = useState(new Set()),
    deleted = dirty.filter((p) => !files.includes(p));
  const model = useMemo(
    () => buildWorkspaceTree([...files, ...deleted]),
    [files.join('|'), deleted.join('|')]
  );
  useEffect(() => {
    if (selected) setExpanded((old) => new Set([...old, ...ancestors(selected)]));
  }, [selected]);
  const toggle = (p) =>
    setExpanded((old) => {
      const next = new Set(old);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  function render(node, depth = 0) {
    if (node.folder) {
      let isOpen = expanded.has(node.path);
      return (
        <React.Fragment key={node.path}>
          <button
            className="tree-folder"
            style={{ paddingLeft: 10 + depth * 15 }}
            aria-expanded={isOpen}
            onClick={() => toggle(node.path)}
          >
            <span className="tree-chevron">{isOpen ? '▾' : '▸'}</span>
            <span className="tree-icon">📁</span>
            <span>{node.name}</span>
          </button>
          {isOpen && node.children.map((n) => render(n, depth + 1))}
        </React.Fragment>
      );
    }
    const removed = deleted.includes(node.path),
      status = removed
        ? 'D'
        : dirty.includes(node.path)
          ? Object.hasOwn(baseline, node.path)
            ? 'M'
            : 'A'
          : '';
    return (
      <button
        key={node.path}
        className={
          'file tree-file ' +
          (selected === node.path ? 'selected ' : '') +
          (removed ? 'removed' : '')
        }
        style={{ paddingLeft: 27 + depth * 15 }}
        title={node.path}
        disabled={removed}
        onClick={() => onOpen(node.path)}
      >
        <span className="tree-file-icon">▤</span>
        <span>{node.name}</span>
        {status && <em>{status}</em>}
      </button>
    );
  }
  return <div className="file-list workspace-tree">{model.map((n) => render(n))}</div>;
}
