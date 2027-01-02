import React, { useMemo, useState, useEffect } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  MarkerType,
  Position,
  BaseEdge,
  EdgeLabelRenderer,
  Panel,
  useReactFlow,
} from '@xyflow/react';
import { buildArchitecture, buildHierarchy, architectureMermaid } from './architecture.js';
const palette = {
  Frontend: '#6ab9ea',
  Backend: '#b797f4',
  Shared: '#78ccbb',
  Configuration: '#b0bdd0',
  Tests: '#e5c17a',
  Variables: '#8bcf94',
};
const statusColor = { changed: '#ee855e', direct: '#e5be65', transitive: '#69c9d0' };
function RoutedEdge({ id, data, markerEnd, style }) {
  const points = data?.points || [],
    path = points.map((p, i) => (i ? 'L' : 'M') + p.x + ',' + p.y).join(' '),
    mid = points[Math.floor(points.length / 2)];
  return (
    <>
      <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
      {mid && data.label && (
        <EdgeLabelRenderer>
          <div
            className="architecture-edge-label"
            style={{
              transform: 'translate(-50%, -50%) translate(' + mid.x + 'px,' + mid.y + 'px)',
            }}
            title={data.evidence}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
const edgeTypes = { routed: RoutedEdge },
  W = 220,
  H = 76;
const nodeHeight = (n) =>
  n.scopeType === 'fileGroup'
    ? (Math.min(9, n.members.length) + (n.members.length > 9 ? 1 : 0)) * 23 + 88
    : H;
function groupedFiles(graph, report) {
  const m = buildArchitecture(graph, report);
  return {
    ...m,
    groups: [],
    title: 'File dependency overview',
    path: 'Repository',
    nodes: m.nodes.map((n) => ({
      ...n,
      scopeType: n.members.length === 1 ? 'file' : 'fileGroup',
      kind: n.members.length === 1 ? 'file' : 'folder',
      path: n.members.length === 1 ? n.members[0] : n.path,
      title: n.members.length === 1 ? n.members[0].split('/').at(-1) : n.title,
    })),
    hiddenNodes: 0,
  };
}
function GraphControls() {
  const flow = useReactFlow();
  return (
    <Panel position="bottom-left">
      <div className="architecture-zoom">
        <button title="Zoom in" onClick={() => flow.zoomIn()}>
          +
        </button>
        <button title="Zoom out" onClick={() => flow.zoomOut()}>
          −
        </button>
        <button title="Fit diagram" onClick={() => flow.fitView({ padding: 0.2, duration: 180 })}>
          Fit
        </button>
      </div>
    </Panel>
  );
}
function fallback(model) {
  if (!model.groups?.length)
    return {
      children: model.nodes.map((n, i) => ({
        id: n.id,
        x: (i % 3) * 260,
        y: Math.floor(i / 3) * 115,
      })),
      edges: [],
    };
  let y = 0;
  const children = model.groups.map((g) => {
    let ns = model.nodes.filter((n) => n.groupId === g.id);
    let width = Math.min(3, ns.length) * 240 + 38,
      height = Math.ceil(ns.length / 3) * 112 + 54;
    const box = {
      id: g.id,
      x: 0,
      y,
      width,
      height,
      children: ns.map((n, i) => ({
        id: n.id,
        x: 20 + (i % 3) * 240,
        y: 40 + Math.floor(i / 3) * 112,
      })),
    };
    y += height + 36;
    return box;
  });
  return { children, edges: [] };
}
function layoutInput(model, orientation) {
  const options = {
    'elk.algorithm': 'layered',
    'elk.direction': orientation,
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.spacing.nodeNode': '35',
    'elk.layered.spacing.nodeNodeBetweenLayers': '70',
    'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
    'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  };
  const child = (n) => ({ id: n.id, width: W, height: nodeHeight(n) });
  const groupIds = new Set((model.groups || []).map((g) => g.id));
  const children = [
    ...(model.groups || []).map((g) => ({
      id: g.id,
      layoutOptions: { ...options, 'elk.padding': '[top=40,left=18,bottom=18,right=18]' },
      children: model.nodes.filter((n) => n.groupId === g.id).map(child),
    })),
    ...model.nodes.filter((n) => !groupIds.has(n.groupId)).map(child),
  ];
  return {
    id: 'architecture',
    layoutOptions: {
      ...options,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.aspectRatio': '1.45',
      'elk.separateConnectedComponents': 'true',
      'elk.layered.compaction.postCompaction.strategy': 'EDGE_LENGTH',
    },
    children,
    edges: model.edges.map((e) => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  };
}
export default function ArchitectureGraph({ graph, report, onSelect }) {
  const [scope, setScope] = useState({ type: 'files' }),
    [layout, setLayout] = useState(null),
    [copyText, setCopyText] = useState('Copy Mermaid'),
    [expanded, setExpanded] = useState(false),
    [orientation, setOrientation] = useState('DOWN');
  useEffect(() => {
    setScope({ type: 'files' });
  }, [graph?.files?.join('|')]);
  useEffect(() => {
    setOrientation(['file', 'symbol'].includes(scope.type) ? 'RIGHT' : 'DOWN');
  }, [scope.type]);
  const model = useMemo(
    () =>
      scope.type === 'files'
        ? groupedFiles(graph, report)
        : scope.type === 'summary'
          ? {
              ...buildArchitecture(graph, report),
              groups: [],
              title: 'Architecture summary',
              path: 'Repository',
            }
          : scope.type === 'allfiles'
            ? buildHierarchy(graph, report, { type: 'files' })
            : buildHierarchy(graph, report, scope),
    [graph, report, scope]
  );
  useEffect(() => {
    let cancelled = false;
    setLayout(null);
    (async () => {
      if (!model.nodes.length) {
        setLayout({ children: [], edges: [] });
        return;
      }
      try {
        const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
        const result = await new ELK().layout(layoutInput(model, orientation));
        if (!cancelled) setLayout(result);
      } catch {
        if (!cancelled) setLayout(fallback(model));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [model, orientation]);
  const { nodes, edges } = useMemo(() => {
    if (!layout) return { nodes: [], edges: [] };
    const positions = new Map(),
      routes = new Map();
    const walk = (node, parentId = null, offset = { x: 0, y: 0 }) => {
      for (const e of node.edges || []) routes.set(e.id, { edge: e, offset });
      for (const ch of node.children || []) {
        positions.set(ch.id, { ...ch, parentId });
        walk(ch, ch.id, { x: offset.x + (ch.x || 0), y: offset.y + (ch.y || 0) });
      }
    };
    walk(layout);
    const groups = (model.groups || []).map((g) => {
      const p = positions.get(g.id) || { x: 0, y: 0, width: 240, height: 120 },
        color = palette[g.family] || palette.Shared;
      return {
        id: g.id,
        position: { x: p.x, y: p.y },
        className: 'architecture-group-node',
        data: {
          label: (
            <div className="architecture-group-label">
              <b style={{ color }}>
                {g.family} · {g.title}
              </b>
              <small>{g.path}</small>
            </div>
          ),
        },
        style: {
          width: p.width,
          height: p.height,
          background: color + '0a',
          border: '1px solid ' + color + '66',
          borderRadius: 13,
          display: 'block',
          textAlign: 'left',
          padding: '8px 12px',
          zIndex: -1,
        },
        selectable: false,
        draggable: false,
        connectable: false,
      };
    });
    const nodes = model.nodes.map((n) => {
      const p = positions.get(n.id) || { x: 0, y: 0 },
        color = statusColor[n.status] || palette[n.family] || palette.Shared;
      return {
        id: n.id,
        position: { x: p.x, y: p.y },
        ...(p.parentId ? { parentId: p.parentId, extent: 'parent' } : {}),
        data: {
          label: (
            <div className="architecture-node">
              <div className="architecture-node-top" style={{ color }}>
                {(n.kind || n.family).toUpperCase()}{' '}
                {n.status !== 'neutral' && <span>{n.status.toUpperCase()}</span>}
              </div>
              <b title={n.title}>{n.title}</b>
              <small title={n.path}>{n.path}</small>
              <div className="architecture-node-meta">
                {n.scopeType === 'file'
                  ? n.symbols + ' symbols'
                  : n.scopeType === 'symbol'
                    ? n.symbols + ' local details'
                    : n.scopeType === 'local'
                      ? n.detail || 'local declaration'
                      : n.files + ' files'}
                {['file', 'symbol'].includes(n.scopeType) && <span>Explore ↗</span>}
              </div>
              {n.scopeType === 'fileGroup' && (
                <div className="architecture-file-links">
                  {n.members.slice(0, 9).map((file) => (
                    <button
                      type="button"
                      className="nodrag nopan"
                      key={file}
                      onClick={(e) => {
                        e.stopPropagation();
                        setScope({ type: 'file', id: file });
                      }}
                      title={file}
                    >
                      <span>▤</span>
                      {file.split('/').at(-1)}
                    </button>
                  ))}
                  {n.members.length > 9 && (
                    <button
                      type="button"
                      className="nodrag nopan"
                      onClick={(e) => {
                        e.stopPropagation();
                        setScope({ type: 'folder', id: n.id });
                      }}
                    >
                      + {n.members.length - 9} more files
                    </button>
                  )}
                </div>
              )}
            </div>
          ),
        },
        style: {
          width: W,
          height: nodeHeight(n),
          background: '#162337',
          border: '1px solid ' + color,
          borderRadius: 10,
          color: '#eef4ff',
          padding: 8,
        },
        sourcePosition: orientation === 'RIGHT' ? Position.Right : Position.Bottom,
        targetPosition: orientation === 'RIGHT' ? Position.Left : Position.Top,
        draggable: false,
      };
    });
    const edges = model.edges.map((e) => {
      const r = routes.get(e.id),
        section = r?.edge.sections?.[0],
        points = section
          ? [section.startPoint, ...(section.bendPoints || []), section.endPoint].map((p) => ({
              x: p.x + r.offset.x,
              y: p.y + r.offset.y,
            }))
          : null;
      return {
        id: e.id,
        source: e.from,
        target: e.to,
        type: points ? 'routed' : 'smoothstep',
        label: points ? undefined : e.label,
        data: {
          points,
          label: e.label,
          evidence: e.evidence.map((v) => v.from + ' → ' + v.to).join('\n'),
        },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#8194ae' },
        style: {
          stroke: '#8194ae',
          strokeWidth: Math.min(2.6, 1 + e.count / 9),
          strokeDasharray: e.heuristic ? '5 4' : undefined,
        },
      };
    });
    return { nodes: [...groups, ...nodes], edges };
  }, [layout, model, orientation]);
  const select = (_, node) => {
    let n = model.nodes.find((x) => x.id === node.id);
    if (!n) return;
    if (scope.type === 'summary') {
      if (n.members.length === 1) setScope({ type: 'file', id: n.members[0] });
      else setScope({ type: 'folder', id: n.id });
    } else if (n.scopeType === 'file') setScope({ type: 'file', id: n.path });
    else if (n.scopeType === 'fileGroup') setScope({ type: 'folder', id: n.id });
    else if (n.scopeType === 'symbol') setScope({ type: 'symbol', id: n.id });
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(architectureMermaid(model));
      setCopyText('Copied');
      setTimeout(() => setCopyText('Copy Mermaid'), 1600);
    } catch {
      setCopyText('Copy unavailable');
    }
  }
  const goBack = () => {
    if (scope.type === 'symbol') setScope({ type: 'file', id: model.path });
    else setScope({ type: 'files' });
  };
  return (
    <div className={'architecture-wrap' + (expanded ? ' architecture-fullscreen' : '')}>
      <div className="architecture-toolbar">
        <div>
          {scope.type !== 'files' ? (
            <button onClick={goBack}>‹ {scope.type === 'symbol' ? 'File' : 'Files'}</button>
          ) : (
            <strong>File dependency overview</strong>
          )}
          <small>
            {model.title || model.path} ·{' '}
            {scope.type === 'files'
              ? model.files + ' files in ' + model.nodes.length + ' components'
              : model.nodes.length + ' nodes'}{' '}
            · {model.edges.length} links
            {model.hiddenNodes ? ' · ' + model.hiddenNodes + ' more files' : ''}
            {model.hiddenEdges ? ' · ' + model.hiddenEdges + ' more links' : ''}
          </small>
        </div>
        <div className="architecture-actions">
          {scope.type === 'files' ? (
            <button onClick={() => setScope({ type: 'allfiles' })}>Full file map</button>
          ) : null}
          {['file', 'symbol'].includes(scope.type) && (
            <button onClick={() => onSelect('file:' + model.path)}>Open in editor</button>
          )}
          <button onClick={() => setOrientation((x) => (x === 'RIGHT' ? 'DOWN' : 'RIGHT'))}>
            {orientation === 'RIGHT' ? '↕ Vertical' : '↔ Horizontal'}
          </button>
          <button onClick={copy}>{copyText}</button>
          <button onClick={() => setExpanded((v) => !v)}>
            {expanded ? 'Exit expanded view' : '⛶ Expand'}
          </button>
        </div>
      </div>
      {model.hiddenNodes > 0 && model.allFolders && (
        <div className="architecture-family">
          <span>Filter by folder:</span>
          <select
            value={scope.type === 'folder' ? scope.id : ''}
            onChange={(e) =>
              setScope(e.target.value ? { type: 'folder', id: e.target.value } : { type: 'files' })
            }
          >
            <option value="">All files</option>
            {model.allFolders.map((g) => (
              <option key={g.key} value={g.key}>
                {g.path}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="architecture-family">
        {Object.entries(palette)
          .filter(([k]) => model.nodes.some((n) => n.family === k))
          .map(([k, c]) => (
            <span key={k}>
              <i style={{ background: c }} />
              {k}
            </span>
          ))}
        <small>
          {['files', 'allfiles'].includes(scope.type)
            ? 'Click a file to explore its functions and classes'
            : scope.type === 'file'
              ? 'Click a function or class to explore its details'
              : 'Variables and resolved symbol relationships'}
        </small>
      </div>
      <div className="graph">
        {layout ? (
          nodes.length ? (
            <ReactFlow
              key={model.nodes.map((n) => n.id).join('|') + orientation + expanded}
              nodes={nodes}
              edges={edges}
              edgeTypes={edgeTypes}
              onNodeClick={select}
              fitView
              fitViewOptions={{ padding: 0.22, maxZoom: 1.35 }}
              minZoom={0.04}
              maxZoom={2.2}
              nodesDraggable={false}
              nodesConnectable={false}
              proOptions={{ hideAttribution: true }}
            >
              <Background color="#2c3c55" gap={24} />
              <GraphControls />
              <MiniMap
                nodeColor={(n) => n.style?.border?.split(' ').at(-1) || '#333'}
                maskColor="#0d142380"
              />
            </ReactFlow>
          ) : (
            <div className="empty">Import a repository to see its architecture.</div>
          )
        ) : (
          <div className="empty">Organizing the graph…</div>
        )}
      </div>
      <div className="architecture-caption">
        Navigate files → functions and classes → variables. Dependency links use resolved evidence;
        dashed links denote containment or heuristic references.
      </div>
    </div>
  );
}
