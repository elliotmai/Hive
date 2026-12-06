import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowsInSimple, ArrowsOutSimple, CaretLeft, CaretRight, CornersOut, MagnifyingGlassMinus, MagnifyingGlassPlus, Pause, Play, TreeStructure, ArrowSquareOut } from '@phosphor-icons/react';
import { EDGE_WORD, KIND_LABEL, KIND_ORDER, buildMap, clusterNames, defaultCollapsed, neighbors, trailSteps, visible } from './mindMapModel';

/**
 * Wren's mind map: a graph of what is in my mind and the trains of thought between things (what led to what, each link with its reason).
 * Drawn by Cytoscape.js (a real graph library: pan, pinch zoom, tap) and loaded only when this tab opens. Groups fold into one node so
 * 100+ things stay readable; a slider walks the trail in time order; tapping a node shows everything about it, in full, with its reason.
 * Display only: nothing here steers me.
 */
const COLOR = { interest: '#2dd4bf', note: '#93c5fd', want: '#fb7185', ask: '#f472b6', idea: '#a78bfa', mood: '#60a5fa', cluster: '#cbd5e1' };
const KIND_PLURAL = { interest: 'Interests', note: 'Notes', want: 'Wants', ask: 'Asks', idea: 'Ideas', mood: 'Moods' };
const dayText = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const timeText = (ms) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const STYLE = [
  { selector: 'node', style: { label: 'data(label)', color: '#eef0ff', 'font-size': 10, 'text-wrap': 'ellipsis', 'text-max-width': 96, 'text-valign': 'bottom', 'text-margin-y': 4, 'text-outline-color': '#0d1736', 'text-outline-width': 2, 'min-zoomed-font-size': 7, 'background-color': 'data(color)', width: 'data(size)', height: 'data(size)', 'border-width': 2, 'border-color': '#0d1736', 'overlay-opacity': 0 } },
  { selector: 'node[kind="note"]', style: { 'min-zoomed-font-size': 12, shape: 'ellipse' } },
  { selector: 'node[kind="interest"]', style: { shape: 'round-rectangle' } },
  { selector: 'node[kind="want"]', style: { shape: 'hexagon' } },
  { selector: 'node[kind="ask"]', style: { shape: 'round-tag' } },
  { selector: 'node[kind="idea"]', style: { shape: 'star' } },
  { selector: 'node[kind="mood"]', style: { shape: 'round-diamond' } },
  { selector: 'node[kind="cluster"]', style: { shape: 'round-rectangle', width: 'label', height: 30, padding: '12px', 'border-style': 'dashed', 'border-color': '#9fb4ff', 'border-width': 2, 'font-weight': 700, 'font-size': 11, 'text-valign': 'center', 'text-margin-y': 0, 'text-max-width': 200, 'text-wrap': 'none', color: '#0d1736', 'text-outline-width': 0 } },
  { selector: 'edge', style: { width: 'data(w)', 'line-color': '#7c8cf8', 'target-arrow-color': '#7c8cf8', 'target-arrow-shape': 'triangle', 'curve-style': 'bezier', 'arrow-scale': 0.9, opacity: 0.85 } },
  { selector: 'edge[?structural]', style: { 'line-color': '#475089', 'target-arrow-shape': 'none', 'line-style': 'dotted', opacity: 0.5, width: 1 } },
  { selector: '.faded', style: { opacity: 0.3 } },
  { selector: 'node.near', style: { 'border-color': '#fff', 'border-width': 3 } },
  { selector: 'edge.near', style: { 'line-color': '#fff', 'target-arrow-color': '#fff', width: 3, opacity: 1 } },
  { selector: 'node.sel', style: { 'border-color': '#fff', 'border-width': 5, 'z-index': 99 } },
  { selector: 'node.step', style: { 'border-color': '#fff', 'border-width': 4, 'font-size': 12, 'min-zoomed-font-size': 0 } },
];

function sizeOf(n) {
  if (n.kind === 'cluster') return 34 + Math.min(34, n.count * 2);
  if (n.kind === 'interest') return 26 + (n.level || 0) * 0.18;
  if (n.kind === 'want' || n.kind === 'ask') return 24 + (n.p || 0) * 0.2;
  if (n.kind === 'idea') return 30;
  if (n.kind === 'mood') return 24;
  return 14;
}

function toElements(vis) {
  return [
    ...vis.nodes.map((n) => ({ group: 'nodes', data: { id: n.id, label: n.kind === 'cluster' ? `${n.label} · ${n.count}` : n.label, kind: n.kind, color: COLOR[n.kind] || '#ccc', size: sizeOf(n) } })),
    ...vis.edges.map((e) => ({ group: 'edges', data: { id: e.id, source: e.a, target: e.b, structural: e.structural, edgeId: e.edgeId || '', w: e.structural ? 1 : Math.min(5, 1.6 + e.count * 0.4) } })),
  ];
}

export function MindMap({ notes, items, onOpenInterest }) {
  const map = useMemo(() => buildMap({ studies: notes.studies, mind: notes.mind, ideas: items || [], graph: notes.graph || { edges: [], moods: [] } }), [notes, items]);
  const steps = useMemo(() => trailSteps(map), [map]);
  const clusters = useMemo(() => clusterNames(map), [map]);
  const [kinds, setKinds] = useState(() => new Set(KIND_ORDER));
  const [collapsed, setCollapsed] = useState(null);       // null until the map first has data, then the user's folds
  const [sel, setSel] = useState(null);                     // node id
  const [step, setStep] = useState(null);                   // index into the trail while walking it, else null
  const [playing, setPlaying] = useState(false);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);                    // bumps when the graph library is ready, so the first draw happens
  const box = useRef(null); const cyRef = useRef(null); const pos = useRef(new Map()); const handlers = useRef({});
  const fold = collapsed || (map.nodes.length ? defaultCollapsed(map) : new Set());
  const until = step == null ? null : steps[step]?.at ?? null;
  const vis = useMemo(() => visible(map, { kinds, collapsed: fold, until }), [map, kinds, fold, until]);

  handlers.current.pick = (id) => {
    if (id.startsWith('cl:')) { setCollapsed((c) => { const n = new Set(c || fold); n.delete(id.slice(3)); return n; }); setSel(null); } else setSel(id);
  };
  handlers.current.clear = () => setSel(null);

  // Cytoscape loads only when the tab opens.
  useEffect(() => {
    let dead = false; let cy = null;
    import('cytoscape').then(({ default: cytoscape }) => {
      if (dead || !box.current) return;
      cy = cytoscape({ container: box.current, style: STYLE, wheelSensitivity: 0.25, minZoom: 0.15, maxZoom: 3.5, boxSelectionEnabled: false });
      cy.on('tap', 'node', (ev) => handlers.current.pick(ev.target.id()));
      cy.on('tap', (ev) => { if (ev.target === cy) handlers.current.clear(); });
      cyRef.current = cy; setErr(''); setTick((t) => t + 1);
    }).catch(() => setErr('The map could not load. Check your connection and reopen this tab.'));
    return () => { dead = true; cyRef.current = null; if (cy) cy.destroy(); };
  }, []);

  // Draw: keep where things already were, lay out only what is new.
  useEffect(() => {
    const cy = cyRef.current; if (!cy) return;
    cy.nodes().forEach((n) => pos.current.set(n.id(), n.position()));
    const els = toElements(vis);
    cy.batch(() => { cy.elements().remove(); cy.add(els); });
    let fresh = 0;
    cy.nodes().forEach((n) => { const p = pos.current.get(n.id()); if (p) n.position(p); else fresh++; });
    if (fresh) {
      cy.layout({ name: 'cose', animate: false, fit: pos.current.size === 0 || fresh === cy.nodes().length, padding: 28, randomize: pos.current.size === 0, nodeRepulsion: () => 14000, idealEdgeLength: () => 80, nodeOverlap: 14, gravity: 0.5, numIter: 900 }).run();
      cy.nodes().forEach((n) => pos.current.set(n.id(), n.position()));
    }
  }, [vis, tick]);

  // Highlight the picked node and what it touches, or the step being walked.
  const repOf = useCallback((id) => (vis.nodes.some((n) => n.id === id) ? id : `cl:${map.byId.get(id)?.cluster}`), [vis, map]);
  useEffect(() => {
    const cy = cyRef.current; if (!cy) return;
    cy.elements().removeClass('faded near sel step');
    let focus = null;
    if (step != null && steps[step]) {
      const s = steps[step]; const a = cy.getElementById(repOf(s.a)); const b = cy.getElementById(repOf(s.b));
      focus = a.union(b).union(cy.edges().filter((e) => e.data('edgeId') === s.id)); a.addClass('step'); b.addClass('step');
    } else if (sel && cy.getElementById(sel).nonempty()) {
      const n = cy.getElementById(sel); n.addClass('sel'); focus = n.closedNeighborhood();
    }
    if (focus) { cy.elements().not(focus).addClass('faded'); focus.addClass('near'); if (step != null) { try { cy.animate({ center: { eles: focus }, duration: 250 }); } catch { /* no animation */ } } }
  }, [sel, step, steps, vis, repOf, tick]);

  // Walk the trail on its own while playing.
  useEffect(() => {
    if (!playing) return undefined;
    const t = setInterval(() => setStep((i) => { const nx = (i == null ? -1 : i) + 1; if (nx >= steps.length) { setPlaying(false); return steps.length - 1; } return nx; }), 1400);
    return () => clearInterval(t);
  }, [playing, steps.length]);

  const detailRef = useRef(null); const canvasWrap = useRef(null);
  useEffect(() => { // on a phone the detail sits below the map: bring it into view when something is tapped
    if (sel && detailRef.current && typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches) detailRef.current.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [sel]);
  const zoom = (f) => { const cy = cyRef.current; if (cy) cy.zoom({ level: cy.zoom() * f, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } }); };
  const fit = () => { const cy = cyRef.current; if (cy) cy.fit(undefined, 28); };
  const toggleKind = (k) => setKinds((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const allFolded = clusters.length > 0 && clusters.every((c) => fold.has(c));
  const goTo = (id) => { setStep(null); setPlaying(false); setCollapsed((c) => { const n = new Set(c || fold); const cl = map.byId.get(id)?.cluster; if (cl) n.delete(cl); return n; }); setKinds(new Set(KIND_ORDER)); setSel(id); };

  if (map.nodes.length === 0) {
    return (
      <div className="wk-empty"><TreeStructure weight="duotone" aria-hidden="true" /><h2>My map is still empty</h2><p>As I study, want things and make things, I draw what led to what here, with a reason for each link.</p></div>
    );
  }
  const node = sel ? map.byId.get(sel) : null;
  const cur = step != null ? steps[step] : null;
  return (
    <section className="wk-map" aria-label="My mind map">
      <p className="wk-explain">Everything in my mind and what led to what. Each line is a train of thought with my reason for it. Drag to move, pinch or scroll to zoom, tap a thing to read all of it, tap a dashed group to open it.</p>
      <div className="wk-map-kinds" role="group" aria-label="Show">
        {KIND_ORDER.map((k) => (
          <button key={k} type="button" className="wk-map-chip" aria-pressed={kinds.has(k)} onClick={() => toggleKind(k)}>
            <i style={{ background: COLOR[k] }} aria-hidden="true" />{KIND_PLURAL[k]}
          </button>
        ))}
        <button type="button" className="wk-map-chip ghost" onClick={() => setCollapsed(allFolded ? new Set() : new Set(clusters))}>
          {allFolded ? <ArrowsOutSimple weight="bold" aria-hidden="true" /> : <ArrowsInSimple weight="bold" aria-hidden="true" />}{allFolded ? 'Open all groups' : 'Fold all groups'}
        </button>
      </div>
      <div className="wk-map-grid">
        <div className="wk-map-canvas-wrap" ref={canvasWrap}>
          <div ref={box} className="wk-map-canvas" role="img" aria-label={`Mind map with ${map.nodes.length} things and ${steps.length} trains of thought. The trail list below has the same links as text.`} />
          {err && <p className="wk-note" role="alert">{err}</p>}
          <div className="wk-map-zoom" role="group" aria-label="Zoom">
            <button type="button" onClick={() => zoom(1.4)} aria-label="Zoom in"><MagnifyingGlassPlus weight="bold" aria-hidden="true" /></button>
            <button type="button" onClick={() => zoom(1 / 1.4)} aria-label="Zoom out"><MagnifyingGlassMinus weight="bold" aria-hidden="true" /></button>
            <button type="button" onClick={fit} aria-label="Fit everything"><CornersOut weight="bold" aria-hidden="true" /></button>
          </div>
        </div>
        <div className="wk-map-side" ref={detailRef}>
          {steps.length > 0 && (
            <div className="wk-map-walk" role="group" aria-label="Walk the trail in time order">
              <div className="wk-map-walk-row">
                <button type="button" onClick={() => { setPlaying(false); setStep((i) => Math.max(0, (i == null ? steps.length : i) - 1)); }} aria-label="Previous step"><CaretLeft weight="bold" aria-hidden="true" /></button>
                <button type="button" className="play" onClick={() => { if (!playing && (step == null || step >= steps.length - 1)) setStep(0); setPlaying((p) => !p); }} aria-pressed={playing} aria-label={playing ? 'Pause the walk' : 'Walk my trail'}>{playing ? <Pause weight="fill" aria-hidden="true" /> : <Play weight="fill" aria-hidden="true" />}</button>
                <button type="button" onClick={() => { setPlaying(false); setStep((i) => Math.min(steps.length - 1, (i == null ? -1 : i) + 1)); }} aria-label="Next step"><CaretRight weight="bold" aria-hidden="true" /></button>
                <input type="range" min={0} max={steps.length - 1} value={step ?? steps.length - 1} onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} aria-label="Step along the trail" />
                <button type="button" className="wk-map-chip ghost" onClick={() => { setStep(null); setPlaying(false); }} disabled={step == null}>All</button>
              </div>
              <p className="wk-quiet" aria-live="polite">{cur ? `Step ${step + 1} of ${steps.length}, ${timeText(cur.at)}` : `${steps.length} trains of thought, oldest to newest`}</p>
            </div>
          )}
          {cur && (
            <article className="wk-map-detail">
              <p className="wk-cat-tag">{cur.from.full} {EDGE_WORD[cur.kind] || 'led to'} {cur.to.full}</p>
              <p className="wk-why"><b>Why:</b> {cur.why}</p>
              <div className="wk-map-jump"><button type="button" onClick={() => goTo(cur.a)}>{cur.from.full}</button><button type="button" onClick={() => goTo(cur.b)}>{cur.to.full}</button></div>
            </article>
          )}
          {!cur && node && <NodeDetail node={node} map={map} onPick={goTo} onOpenInterest={onOpenInterest} onBack={() => canvasWrap.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })} />}
          {!cur && !node && <p className="wk-quiet wk-map-hint">Tap anything on the map to read it in full, with why it is there.</p>}
          <details className="wk-map-trail" open={steps.length > 0 && steps.length <= 12}>
            <summary>The trail, oldest first <span>{steps.length}</span></summary>
            {steps.length === 0 && <p className="wk-quiet">I have not recorded any links yet. They appear as I think.</p>}
            <ol>
              {steps.map((s, i) => (
                <li key={s.id} data-on={step === i || undefined}>
                  <button type="button" onClick={() => { setPlaying(false); setStep(i); }}>
                    <time>{timeText(s.at)}</time>
                    <span><b>{s.from.full}</b> {EDGE_WORD[s.kind] || 'led to'} <b>{s.to.full}</b>. {s.why}</span>
                  </button>
                </li>
              ))}
            </ol>
          </details>
        </div>
      </div>
    </section>
  );
}

/** One thing, in full: what it is, why it is in my mind (my own words), its details, and what led to it and from it. */
function NodeDetail({ node, map, onPick, onOpenInterest, onBack }) {
  const nb = neighbors(map, node.id);
  const n = node;
  return (
    <article className="wk-map-detail">
      <button type="button" className="wk-map-back" onClick={onBack}><CaretLeft weight="bold" aria-hidden="true" />Back to the map</button>
      <p className="wk-cat-tag"><i style={{ background: COLOR[n.kind] }} aria-hidden="true" />{KIND_LABEL[n.kind]}{n.cluster && n.kind !== 'cluster' ? ` · ${n.cluster}` : ''}{n.at ? ` · ${dayText(n.at)}` : ''}</p>
      <h3>{n.full}</h3>
      {(n.kind === 'want' || n.kind === 'ask') && <p className="wk-map-pct"><span className="wk-bar-track" role="img" aria-label={`${n.p} percent`}><span className="wk-bar-fill" style={{ width: `${n.p}%` }} /></span><span className="wk-pct">{n.p}%</span></p>}
      {n.kind === 'interest' && <p className="wk-map-pct"><span className="wk-bar-track" role="img" aria-label={`I know ${n.level} percent`}><span className="wk-bar-fill" style={{ width: `${n.level}%` }} /></span><span className="wk-pct">{n.level}%</span></p>}
      {n.why ? <p className="wk-why"><b>Why:</b> {n.why}</p> : <p className="wk-quiet">I have not put my reason into words yet.</p>}
      {n.kind === 'interest' && (<>{n.known && <p><b>What I know:</b> {n.known}</p>}{n.next && <p><b>Next:</b> {n.next}</p>}<button type="button" className="pill" onClick={() => onOpenInterest(n.slug)}>Open my notebook</button></>)}
      {n.kind === 'note' && (<><div className="wk-entry">{String(n.text || '').split(/\n+/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}</div>
        {n.sources?.length > 0 && <ul className="wk-sources">{n.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />{s.label || s.url}</a></li>)}</ul>}</>)}
      {(n.kind === 'want' || n.kind === 'ask') && (<>
        {n.kind === 'ask' && n.ask && <p><b>What I would say to Eli:</b> {n.ask.ask}</p>}
        {n.note && <p><b>Latest:</b> {n.note}</p>}
        {n.trail?.length > 0 && <ol className="wk-map-moves">{n.trail.map((t) => <li key={t.t}><b>{t.p}%</b> {t.why}</li>)}</ol>}</>)}
      {n.kind === 'idea' && (<>{n.text && <p>{n.text}</p>}<p className="wk-quiet">{n.status}</p>{n.link && <a href={n.link} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" /> Open it</a>}</>)}
      {n.kind === 'mood' && <p className="wk-quiet">Low-to-good {n.valence >= 0 ? '+' : ''}{n.valence}, calm-to-wired {n.arousal}.</p>}
      {(nb.from.length > 0 || nb.to.length > 0) && (
        <div className="wk-map-links">
          {nb.from.length > 0 && <><h4>What led to this</h4><ul>{nb.from.map((e) => <li key={e.id}><button type="button" onClick={() => onPick(e.a)}>{map.byId.get(e.a).full}</button><span>{e.why}</span></li>)}</ul></>}
          {nb.to.length > 0 && <><h4>What this led to</h4><ul>{nb.to.map((e) => <li key={e.id}><button type="button" onClick={() => onPick(e.b)}>{map.byId.get(e.b).full}</button><span>{e.why}</span></li>)}</ul></>}
        </div>
      )}
    </article>
  );
}
