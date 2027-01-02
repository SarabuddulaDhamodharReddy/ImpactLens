import React, { useEffect, useMemo, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ReactFlow, Background, Controls, MiniMap, MarkerType, Position } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './style.css';
import { toStackBlitzProject, snapshotFromVM, externalPath } from './stackblitzAdapter.js';
import { assessSwitch, reconcileSnapshot } from './repositorySwitch.js';
import ArchitectureGraph from './ArchitectureGraph.jsx';
import WorkspaceTree from './WorkspaceTree.jsx';
import { makeDirectLink, parseDirectLink, parseGitHubLink } from './repositoryLink.js';

const extLang = (p) =>
  ({
    py: 'python',
    java: 'java',
    c: 'c',
    h: 'c',
    cpp: 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    hpp: 'cpp',
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    go: 'go',
    rs: 'rust',
    rb: 'ruby',
    php: 'php',
    cs: 'csharp',
  })[p?.split('.').at(-1)] || 'plaintext';
async function api(path, body) {
  const r = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
  );
  const d = await r.json();
  if (!r.ok) throw Error(d.error || 'Request failed');
  return d;
}
const short = (id) => id?.split('::').at(-1) || id;
function Graph({ graph, report, onSelect, moduleMode = false }) {
  const { nodes, edges } = useMemo(() => {
    const changes = new Map(
        (moduleMode
          ? (report?.modules?.assessments || []).map((x) => ({ ...x, id: x.file }))
          : report?.changes || []
        ).map((x) => [x.id, x])
      ),
      impacts = new Map(
        (moduleMode
          ? (report?.modules?.impacts || []).map((x) => ({ ...x, id: x.file }))
          : report?.impacts || []
        ).map((x) => [x.id, x])
      );
    const all = new Map(
      (moduleMode
        ? [
            ...(graph?.modules?.nodes || []),
            ...(report?.modules?.baseline?.nodes || []).filter((x) => changes.has(x.id)),
          ].map((x) => ({ ...x, qualified: x.name }))
        : [...(graph?.symbols || []), ...(report?.changes || [])]
      ).map((x) => [x.id, x])
    );
    let values = [...all.values()];
    if (changes.size) {
      const filtered = values.filter((x) => changes.has(x.id) || impacts.has(x.id));
      if (filtered.length) values = filtered;
    }
    values = values.slice(0, 160);
    const ids = new Set(values.map((x) => x.id)),
      cols = new Map();
    const nodes = values.map((s, i) => {
      const c = changes.get(s.id),
        imp = impacts.get(s.id),
        col = c ? 0 : imp ? Math.min(4, imp.distance) : i % 4,
        row = cols.get(col) || 0;
      cols.set(col, row + 1);
      const color = c
        ? '#ee855e'
        : imp?.level === 'direct'
          ? '#e5be65'
          : imp
            ? '#69c9d0'
            : '#94a6c2';
      return {
        id: s.id,
        position: { x: col * 245, y: row * 98 },
        data: {
          label: (
            <div className="node-label">
              <b>{s.qualified}</b>
              <small>{s.file}</small>
              <em style={{ color }}>{c ? c.type : imp ? imp.level.toUpperCase() : s.kind}</em>
            </div>
          ),
        },
        style: {
          width: 215,
          background: '#17243a',
          border: '1px solid ' + color,
          color: '#f5f7ff',
          borderRadius: 10,
        },
        type: 'default',
        sourcePosition: Position.Left,
        targetPosition: Position.Right,
      };
    });
    const seen = new Set();
    const edges = (
      moduleMode
        ? [...(graph?.modules?.edges || []), ...(report?.modules?.baseline?.edges || [])]
        : [...(graph?.edges || []), ...(report?.baseline?.edges || [])]
    )
      .filter(
        (e) =>
          ids.has(e.from) &&
          ids.has(e.to) &&
          !seen.has(e.from + '|' + e.to) &&
          seen.add(e.from + '|' + e.to)
      )
      .map((e, i) => ({
        id: 'edge-' + i,
        source: e.from,
        target: e.to,
        animated: !!report?.changes?.length,
        markerEnd: { type: MarkerType.ArrowClosed, color: '#7188a6' },
        style: { stroke: '#7188a6' },
        label: e.kind === 'CALLS' ? 'calls' : undefined,
        labelStyle: { fill: '#a9b9cd', fontSize: 9 },
      }));
    return { nodes, edges };
  }, [graph, report, moduleMode]);
  return (
    <div className="graph">
      {nodes.length ? (
        <ReactFlow
          key={nodes.map((n) => n.id).join('|')}
          nodes={nodes}
          edges={edges}
          onNodeClick={(_, n) => onSelect(n.id)}
          fitView
          fitViewOptions={{ padding: 0.25, maxZoom: 1.15 }}
          minZoom={0.08}
          maxZoom={1.8}
          nodesDraggable={false}
          nodesConnectable={false}
          proOptions={{ hideAttribution: true }}
        >
          <Background color="#34435b" gap={18} />
          <Controls />
          <MiniMap nodeColor={(n) => n.style.border.split(' ').at(-1)} maskColor="#0d142380" />
        </ReactFlow>
      ) : (
        <div className="empty">Import a repository or open the demo to visualize its symbols.</div>
      )}
    </div>
  );
}
function App() {
  const [name, setName] = useState('No repository'),
    [url, setUrl] = useState(() => parseDirectLink(location.href)?.githubUrl || ''),
    [ref, setRef] = useState(() => parseDirectLink(location.href)?.ref || ''),
    [directLink, setDirectLink] = useState(null),
    [baseline, setBaseline] = useState({}),
    [workspace, setWorkspace] = useState({}),
    [selected, setSelected] = useState(null),
    [graph, setGraph] = useState(null),
    [report, setReport] = useState(null),
    [error, setError] = useState(() =>
      location.pathname !== '/' && !parseDirectLink(location.href)
        ? 'This link is not a supported repository, branch or commit URL. Enter a public GitHub repository link.'
        : ''
    ),
    [busy, setBusy] = useState(''),
    [notice, setNotice] = useState(''),
    [tab, setTab] = useState('graph'),
    [explanation, setExplanation] = useState(null),
    [demoPatch, setDemoPatch] = useState(null),
    [history, setHistory] = useState([]),
    [moduleMode, setModuleMode] = useState(false),
    [architectureMode, setArchitectureMode] = useState(true),
    [includeSnippets, setIncludeSnippets] = useState(false),
    [aiConfigured, setAiConfigured] = useState(false);
  const [stackActive, setStackActive] = useState(false),
    [stackReady, setStackReady] = useState(false),
    [stackConsent, setStackConsent] = useState(false),
    [stackError, setStackError] = useState(''),
    [pendingSwitch, setPendingSwitch] = useState(null);
  const stackHost = useRef(null),
    stackVM = useRef(null),
    stackSeed = useRef(null),
    stackSeedFiles = useRef(null),
    stackInitial = useRef(null);
  const files = Object.keys(workspace).sort(),
    dirty = useMemo(
      () =>
        [...new Set([...Object.keys(baseline), ...files])].filter(
          (p) => baseline[p] !== workspace[p]
        ),
      [baseline, workspace]
    );
  async function task(label, f) {
    setBusy(label);
    setError('');
    try {
      await f();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }
  async function loadRepo(data) {
    const newGraph = await api('graph', { files: data.files });
    setStackActive(false);
    setStackReady(false);
    setStackError('');
    setStackConsent(false);
    setName(data.name);
    setBaseline(data.files);
    setWorkspace({ ...data.files });
    setSelected(Object.keys(data.files).sort()[0] || null);
    setReport(null);
    setExplanation(null);
    setIncludeSnippets(false);
    setArchitectureMode(true);
    setDemoPatch(data.demoChange || null);
    setNotice(
      data.partial
        ? 'Partial import: ' + data.skipped + ' eligible files were skipped because of the limit.'
        : data.sha
          ? 'Snapshot ' + data.sha.slice(0, 9)
          : 'Demo snapshot loaded'
    );
    setGraph(newGraph);
    setTab('graph');
    if (Object.keys(data.files).length) setStackConsent(true);
  }
  async function performLoad(request) {
    const data =
      request.kind === 'demo'
        ? await api('demo')
        : await api('repositories/import', { url: request.url, ref: request.ref || undefined });
    await loadRepo(data);
    const link =
      request.kind === 'repository'
        ? makeDirectLink(location.origin, data.name, request.ref)
        : null;
    setDirectLink(link);
    if (request.kind === 'repository') {
      setUrl(request.url);
      setRef(request.ref || '');
    }
    window.history.replaceState(null, '', link || '/');
  }
  async function requestLoad(request) {
    await task(request.kind === 'demo' ? 'Loading demo' : 'Importing repository', async () => {
      if (request.kind === 'repository') {
        const parsed = parseGitHubLink(request.url);
        if (!parsed) throw Error('Enter a valid public GitHub repository, branch or commit URL.');
        request = { ...request, url: parsed.githubUrl, ref: parsed.ref || request.ref.trim() };
      }
      const check = await assessSwitch({
        baseline,
        workspace,
        active: stackActive,
        vm: stackVM.current,
        readSnapshot: snapshotFromVM,
        initial: stackInitial.current,
        seed: stackSeedFiles.current,
      });
      if (check.changed.length || check.unknown) {
        setPendingSwitch({ request, ...check });
        return;
      }
      await performLoad(request);
    });
  }
  const demo = () => requestLoad({ kind: 'demo' });
  const importRepo = () => requestLoad({ kind: 'repository', url, ref });
  async function confirmSwitch() {
    const next = pendingSwitch?.request;
    if (!next) return;
    setPendingSwitch(null);
    await task('Switching repository', async () => performLoad(next));
  }
  function downloadWorkspace() {
    const data = pendingSwitch?.current || workspace,
      a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    );
    a.download = 'impactlens-workspace-snapshot.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  useEffect(() => {
    if (url) importRepo();
    api('health')
      .then((status) => setAiConfigured(status.ai === 'configured'))
      .catch(() => {});
  }, []);
  async function readEditedWorkspace() {
    return reconcileSnapshot(
      stackSeedFiles.current,
      stackInitial.current,
      await snapshotFromVM(stackVM.current)
    );
  }
  const run = () =>
    task('Analyzing changes', async () => {
      const current = stackActive ? await readEditedWorkspace() : workspace;
      setWorkspace(current);
      let out = await api('analyze', { name, baseline, workspace: current, save: true });
      setReport(out);
      if (!out.changes.length && out.modules?.summary.changed) setModuleMode(true);
      setGraph(out.workspace);
      setExplanation(null);
      setTab('graph');
    });
  const explain = () =>
    task('Generating AI impact review', async () =>
      setExplanation(
        await api('explain', {
          changes: report.changes,
          impacts: report.impacts,
          modules: report.modules?.assessments || [],
          moduleImpacts: report.modules?.impacts || [],
          warnings: report.warnings || [],
          includeSnippets,
          snippets: includeSnippets
            ? dirty.slice(0, 5).map((file) => ({
                file,
                before: baseline[file]?.slice(0, 3500),
                after: workspace[file]?.slice(0, 3500),
              }))
            : [],
        })
      )
    );
  function openSource(file) {
    setSelected(file);
    if (stackActive) {
      setTab('stackblitz');
      stackVM.current?.editor?.openFile(externalPath(file)).catch(() => {});
    } else setStackConsent(true);
  }
  function jump(id) {
    if (id.startsWith('file:')) id = id.slice(5);
    if (Object.hasOwn(workspace, id)) {
      openSource(id);
      return;
    }
    const s = [...(graph?.symbols || []), ...(report?.changes || [])].find((s) => s.id === id);
    if (s && Object.hasOwn(workspace, s.file)) {
      openSource(s.file);
    }
  }
  function reset() {
    if (stackActive) {
      setError('Close and synchronize StackBlitz before resetting the workspace.');
      return;
    }
    setWorkspace({ ...baseline });
    setSelected(Object.keys(baseline).sort()[0] || null);
    setReport(null);
    setExplanation(null);
    task('Resetting workspace', async () => setGraph(await api('graph', { files: baseline })));
  }
  function confirmStack() {
    try {
      if (!Object.keys(workspace).length)
        throw Error('Import a repository before opening StackBlitz.');
      stackSeed.current = toStackBlitzProject(name, workspace);
      stackSeedFiles.current = { ...workspace };
      stackInitial.current = null;
      setStackConsent(false);
      setStackActive(true);
      setStackReady(false);
      setStackError('');
      setTab('stackblitz');
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    if (!stackActive || !stackHost.current) return;
    let cancelled = false;
    const host = stackHost.current,
      mount = document.createElement('div');
    mount.className = 'stack-mount';
    host.replaceChildren(mount);
    let timer = setTimeout(() => {
      if (!cancelled && !stackVM.current)
        setStackError(
          'StackBlitz is taking longer than expected. Check your browser/network or close the external editor.'
        );
    }, 20000);
    (async () => {
      try {
        const { default: sdk } = await import('@stackblitz/sdk');
        if (cancelled) return;
        const vm = await sdk.embedProject(mount, stackSeed.current, {
          view: 'editor',
          hideNavigation: true,
          hideDevTools: true,
          clickToLoad: false,
          openFile: externalPath(selected || files[0] || ''),
          height: '100%',
          width: '100%',
        });
        if (cancelled) return;
        stackVM.current = vm;
        const expected = Object.keys(stackSeedFiles.current || {});
        let initial = null;
        for (let attempt = 0; attempt < 30 && !cancelled; attempt++) {
          try {
            const snap = await snapshotFromVM(vm);
            if (expected.every((p) => Object.hasOwn(snap, p))) {
              initial = snap;
              break;
            }
          } catch {}
          await new Promise((ok) => setTimeout(ok, 500));
        }
        if (cancelled) return;
        if (initial) {
          stackInitial.current = initial;
          setStackReady(true);
          setStackError('');
        } else {
          setStackError(
            'StackBlitz did not return the imported source snapshot. Close the editor and try opening it again.'
          );
        }
      } catch (e) {
        if (!cancelled) setStackError('External editor could not connect: ' + e.message);
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stackVM.current = null;
      stackInitial.current = null;
      stackSeedFiles.current = null;
      host.replaceChildren();
    };
  }, [stackActive]);
  async function closeStack() {
    await task('Synchronizing editor', async () => {
      if (stackVM.current) {
        const current = await readEditedWorkspace();
        setWorkspace(current);
        setSelected((p) => (Object.hasOwn(current, p) ? p : Object.keys(current)[0] || null));
      }
      setStackActive(false);
      setStackReady(false);
      setTab('graph');
    });
  }
  function download() {
    let data = JSON.stringify(
        { ...report, ...(explanation ? { aiReview: explanation } : {}) },
        null,
        2
      ),
      a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    a.download = 'impactlens-report.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div className="app">
      <header>
        <div className="brand">
          <div className="logo">⌬</div>
          <div>
            Impact<span>Lens</span>
            <small>CODE CHANGE INTELLIGENCE</small>
          </div>
        </div>
        <div className="header-right">
          <span className="badge">STATIC ANALYSIS{aiConfigured ? ' + GEMINI' : ''}</span>
          <button onClick={demo} disabled={!!busy}>
            Load demo
          </button>
          <button
            className="primary"
            onClick={run}
            disabled={!!busy || !graph || (stackActive && !stackReady)}
          >
            ▶ Analyze changes
          </button>
        </div>
      </header>
      <section className="import">
        <div>
          <label>GITHUB REPOSITORY</label>
          <div className="input-row">
            <input
              aria-label="GitHub repository URL"
              placeholder="https://github.com/owner/repository"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <input
              aria-label="Branch or commit"
              className="ref"
              placeholder="Branch (optional)"
              value={ref}
              onChange={(e) => setRef(e.target.value)}
            />
            <button onClick={importRepo} disabled={!!busy}>
              Import repository
            </button>
          </div>
        </div>
        <div className="repo">
          <b>{name}</b>
          <small>{notice}</small>
          {directLink && (
            <button
              className="direct-link"
              onClick={() =>
                task('Copying direct repository link', async () => {
                  await navigator.clipboard.writeText(directLink);
                  setNotice('Direct repository link copied');
                })
              }
              title={directLink}
            >
              Copy direct link
            </button>
          )}
        </div>
      </section>
      {busy && <div className="alert info">◌ {busy}…</div>}
      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      <main>
        <aside className="files">
          <div className="panel-heading">
            <div>
              <span>WORKSPACE</span>
              <h2>Source files</h2>
            </div>
          </div>
          <WorkspaceTree
            files={files}
            dirty={dirty}
            baseline={baseline}
            selected={selected}
            onOpen={openSource}
          />
          <div className="file-footer">
            <div>
              <b>{files.length}</b> files <span>·</span> <b>{dirty.length}</b> changed
            </div>
            <button onClick={reset} disabled={!dirty.length || !!busy}>
              Reset to baseline
            </button>
          </div>
        </aside>
        <section className="center">
          <div className="tabs">
            <button
              className={tab === 'stackblitz' ? 'active' : ''}
              disabled={!files.length || !!busy}
              title={!files.length ? 'Import a repository first' : 'Open StackBlitz editor'}
              onClick={() => (stackActive ? setTab('stackblitz') : setStackConsent(true))}
            >
              ▣ StackBlitz
            </button>
            <button className={tab === 'graph' ? 'active' : ''} onClick={() => setTab('graph')}>
              ⌘ Dependency graph
            </button>
            <button
              className={tab === 'history' ? 'active' : ''}
              onClick={() =>
                task('Loading saved reports', async () => {
                  setHistory(await api('reports'));
                  setTab('history');
                })
              }
            >
              ◷ Reports
            </button>
          </div>
          {stackActive && (
            <div className={'stack-panel ' + (tab === 'stackblitz' ? '' : 'stack-hidden')}>
              <div className="editorbar">
                <span>
                  {stackReady
                    ? 'Connected to StackBlitz · Analyze syncs edited files'
                    : 'Connecting to StackBlitz…'}
                </span>
                <div>
                  {demoPatch && stackReady && (
                    <button
                      onClick={() =>
                        task('Applying example change', async () => {
                          await stackVM.current.applyFsDiff({
                            create: { [externalPath('src/discount.js')]: demoPatch },
                            destroy: [],
                          });
                          await stackVM.current.editor.openFile(externalPath('src/discount.js'));
                          setWorkspace(await readEditedWorkspace());
                        })
                      }
                    >
                      Apply example change
                    </button>
                  )}
                  <button onClick={closeStack}>Close editor</button>
                </div>
              </div>
              {stackError && <div className="alert error">{stackError}</div>}
              <div className="stack-host" ref={stackHost} />
            </div>
          )}
          {tab === 'stackblitz' ? null : tab === 'graph' ? (
            <>
              <div className="legend">
                <span>
                  <i className="changed" /> Changed
                </span>
                <span>
                  <i className="direct" /> Direct
                </span>
                <span>
                  <i className="transitive" /> Transitive
                </span>
                <span>
                  <i className="neutral" /> Unchanged
                </span>
                <button
                  className={architectureMode ? 'selected-toggle' : ''}
                  onClick={() => setArchitectureMode(true)}
                >
                  Architecture
                </button>
                <button
                  className={!architectureMode && !moduleMode ? 'selected-toggle' : ''}
                  onClick={() => {
                    setArchitectureMode(false);
                    setModuleMode(false);
                  }}
                >
                  Symbols
                </button>
                <button
                  className={!architectureMode && moduleMode ? 'selected-toggle' : ''}
                  onClick={() => {
                    setArchitectureMode(false);
                    setModuleMode(true);
                  }}
                >
                  Modules
                </button>
                <small>Arrows point from caller to dependency</small>
              </div>
              {architectureMode ? (
                <ArchitectureGraph graph={graph} report={report} onSelect={jump} />
              ) : (
                <Graph graph={graph} report={report} onSelect={jump} moduleMode={moduleMode} />
              )}
            </>
          ) : (
            <div className="history">
              <h2>Saved reports</h2>
              {history.length ? (
                history.map((x) => (
                  <article key={x._id}>
                    <b>{x.name}</b>
                    <p>
                      {new Date(x.createdAt).toLocaleString()} · {x.summary.changes} changes ·{' '}
                      {x.summary.direct + x.summary.transitive} impacted
                    </p>
                  </article>
                ))
              ) : (
                <p>No saved reports. Configure optional MongoDB to persist analysis history.</p>
              )}
            </div>
          )}
        </section>
        <aside className="results">
          <div className="panel-heading">
            <div>
              <span>ANALYSIS</span>
              <h2>Impact report</h2>
            </div>
            {report && (
              <button className="icon" title="Download JSON" onClick={download}>
                ↓
              </button>
            )}
          </div>
          <div className="stats">
            <div>
              <small>{moduleMode ? 'Modules changed' : 'Symbols changed'}</small>
              <b>
                {(moduleMode ? report?.modules?.summary.changed : report?.summary.changes) ?? '—'}
              </b>
            </div>
            <div>
              <small>Direct</small>
              <b>
                {(moduleMode ? report?.modules?.summary.direct : report?.summary.direct) ?? '—'}
              </b>
            </div>
            <div>
              <small>Indirect</small>
              <b>
                {(moduleMode ? report?.modules?.summary.transitive : report?.summary.transitive) ??
                  '—'}
              </b>
            </div>
          </div>
          {report ? (
            <div className="report">
              <p className="muted">{report.explanation}</p>
              <section className="ai-review">
                <div className="ai-review-heading">
                  <h3>AI IMPACT REVIEW</h3>
                  <span className="ai-status">
                    {aiConfigured ? 'Gemini configured' : 'Static guidance'}
                  </span>
                </div>
                <p className="muted">
                  Review what might break, why, safer alternatives, and targeted tests. Clicking the
                  button sends dependency evidence to Google Gemini when configured.
                </p>
                <label className="ai-consent">
                  <input
                    type="checkbox"
                    checked={includeSnippets}
                    onChange={(e) => setIncludeSnippets(e.target.checked)}
                  />
                  Also send bounded changed-code excerpts for more precise fixes. Do not share
                  confidential code or credentials. Free-tier data may be used to improve Google's
                  products.
                </label>
                <button
                  className="wide primary"
                  disabled={
                    !!busy || (!report.changes.length && !report.modules?.assessments?.length)
                  }
                  onClick={explain}
                >
                  {aiConfigured ? 'Generate AI impact review' : 'Generate impact guidance'}
                </button>
                {explanation && (
                  <div className="explain" aria-live="polite">
                    <small>
                      {explanation.mode === 'gemini'
                        ? 'GEMINI · ' + explanation.model + (explanation.cached ? ' · cached' : '')
                        : 'RULE-BASED GUIDANCE'}
                    </small>
                    {explanation.warning && <p className="warning">{explanation.warning}</p>}
                    <p>{explanation.text}</p>
                    {explanation.analysis?.findings.map((finding, index) => (
                      <div className="ai-finding" key={finding.target + index}>
                        <div className="ai-finding-title">
                          <b>{finding.target}</b>
                          <span className="risk">{finding.risk}</span>
                        </div>
                        <strong>Why it matters</strong>
                        <p>{finding.why}</p>
                        <strong>Safer change</strong>
                        <p>{finding.mitigation}</p>
                        <strong>Regression test</strong>
                        <p>{finding.test}</p>
                        {finding.evidence.length > 0 && (
                          <p className="path">Evidence: {finding.evidence.join(' · ')}</p>
                        )}
                      </div>
                    ))}
                    {explanation.analysis?.limitations?.length > 0 && (
                      <div className="ai-finding">
                        <strong>Uncertainties</strong>
                        <ul className="mitigation">
                          {explanation.analysis.limitations.map((item, index) => (
                            <li key={index}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <p className="muted">
                      AI suggestions are advisory. Verify them using your actual code and tests.
                    </p>
                  </div>
                )}
              </section>
              <h3>MODULE CRITICALITY</h3>
              {report.modules?.assessments?.map((m) => (
                <article key={m.file}>
                  <div className="article-top">
                    <span className="pill change">{m.type}</span>
                    <span className="risk">
                      {m.risk} · {m.score}/100
                    </span>
                  </div>
                  <b>{m.file}</b>
                  <p className="contract">{m.label}</p>
                  <small>
                    {m.direct} direct · {m.transitive} transitive module dependencies
                  </small>
                  {m.entryPoints.length > 0 && (
                    <p className="path">Entry points: {m.entryPoints.join(', ')}</p>
                  )}
                  <ul className="mitigation">
                    {m.suggestions.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                  <small>{m.note}</small>
                </article>
              ))}
              <h3>MODULE IMPACT PATHS</h3>
              {report.modules?.impacts?.map((m) => (
                <article key={m.file}>
                  <div className="article-top">
                    <span className={'pill ' + m.level}>{m.level.toUpperCase()}</span>
                    <span className="risk">{m.certainty}</span>
                  </div>
                  <b>{m.file}</b>
                  <p className="path">{m.path.join(' → ')}</p>
                </article>
              ))}
              <h3>CHANGED SYMBOLS</h3>
              {report.changes.map((s) => (
                <article key={s.id} onClick={() => jump(s.id)}>
                  <span className="pill change">{s.type}</span>
                  <b>{s.qualified}</b>
                  <small>
                    {s.file}:{s.start}
                  </small>
                  {s.signatureChanged && <p className="contract">Signature changed</p>}
                </article>
              ))}
              {!report.changes.length && <p className="muted">No semantic symbol changes.</p>}
              <h3>AFFECTED SYMBOLS</h3>
              {report.impacts.map((s) => (
                <article key={s.id} onClick={() => jump(s.id)}>
                  <div className="article-top">
                    <span className={'pill ' + s.level}>{s.level.toUpperCase()}</span>
                    <span className="risk">
                      {s.risk} · {s.score}/100
                    </span>
                  </div>
                  <b>{s.qualified}</b>
                  <small>
                    {s.file}:{s.start}
                  </small>
                  <p className="path">{s.path.map(short).join(' → ')}</p>
                </article>
              ))}
              {!report.impacts.length && <p className="muted">No resolved dependent symbols.</p>}
              <h3>ANALYSIS LIMITATIONS</h3>
              <p className="muted">
                {report.warnings.length} unresolved calls/imports or syntax diagnostics. Risk is
                heuristic, not a probability. {report.modules?.coverage.fileOnly.length || 0} files
                have file-level coverage only.
              </p>
              {report.warnings.slice(0, 8).map((w, i) => (
                <p key={i} className="warning">
                  {w.file}:{w.line} · {w.expression || w.message}
                </p>
              ))}
            </div>
          ) : (
            <div className="empty">
              <div className="big-icon">⌖</div>
              <b>No analysis yet</b>
              <p>Edit a symbol, then select Analyze changes to trace its effects.</p>
            </div>
          )}
        </aside>
      </main>
      {pendingSwitch && (
        <div
          className="consent-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Switch repository"
        >
          <div className="consent-card">
            <h2>Switch repositories?</h2>
            <p>
              {pendingSwitch.unknown
                ? 'The previous editor could not be synchronized, so it may contain unsaved changes.'
                : pendingSwitch.changed.length +
                  ' file(s) contain temporary edits that have not been committed to GitHub.'}{' '}
              Opening another repository will close the current editor. You can preserve the
              available snapshot first.
            </p>
            <div className="consent-actions">
              <button onClick={() => setPendingSwitch(null)}>Keep working</button>
              <button onClick={downloadWorkspace}>Download snapshot</button>
              <button className="primary" onClick={confirmSwitch}>
                Switch repository
              </button>
            </div>
          </div>
        </div>
      )}
      {stackConsent && !pendingSwitch && (
        <div
          className="consent-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Connect StackBlitz"
        >
          <div className="consent-card">
            <h2>Open in StackBlitz?</h2>
            <p>
              ImpactLens will send the current source snapshot to the third-party StackBlitz editor.
              Do not share files containing credentials or confidential changes. The project is
              temporary and imported code is not configured to execute.
            </p>
            <p>
              Edits in the workspace folder will be synchronized when you analyze changes. GitHub
              remains unchanged.
            </p>
            <div className="consent-actions">
              <button onClick={() => setStackConsent(false)}>Cancel</button>
              <button className="primary" onClick={confirmStack}>
                Allow and open StackBlitz
              </button>
            </div>
          </div>
        </div>
      )}
      <footer>
        ImpactLens · Potential impacts, not guaranteed failures{' '}
        <span>Read-only GitHub import · Source is not configured to execute automatically</span>
      </footer>
    </div>
  );
}
createRoot(document.getElementById('root')).render(<App />);
