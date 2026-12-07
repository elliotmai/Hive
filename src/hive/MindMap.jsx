import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowSquareOut, ArrowsInSimple, ArrowsOutSimple, BookOpenText, CaretDown, CaretLeft, CaretRight, CaretUp, CornersOut, HandWaving, Lightbulb, MagnifyingGlass, MagnifyingGlassMinus, MagnifyingGlassPlus, Note, Path, Pause, Play, Smiley, Target, TreeStructure, X } from '@phosphor-icons/react';
import { EDGE_WORD, KIND_LABEL, KIND_ORDER, RANGES, buildMap, clusterNames, layoutMap, neighbors, searchNodes, shownIds, trailSteps } from './mindMapModel';

/**
 * Wren's mind map: what is in my mind and the trains of thought between things (what led to what, each link with its reason).
 * Drawn with Cytoscape.js (loaded only when this tab opens) on a fixed picture from layoutMap: every group is a round region,
 * interests sit in a sunflower spiral inside it, notes fan out around their interest. Zoomed out you read the groups; zoom in and
 * the interests, then the notes, get their names. Tap a thing and everything but its neighborhood fades while the panel tells all of
 * it, with my reason. Search, kind and time filters, and a replay of the trail narrow it down. Display only: nothing here steers me.
 */
const KIND_ICON = { interest: BookOpenText, note: Note, want: Target, ask: HandWaving, idea: Lightbulb, mood: Smiley };
const KIND_PLURAL = { interest: 'Interests', note: 'Notes', want: 'Wants', ask: 'Asks', idea: 'Ideas', mood: 'Moods' };
const KIND_COLOR = {
  light: { interest: '#0f766e', note: '#5b6b7d', want: '#c2331f', ask: '#b4235f', idea: '#1d5fd1', mood: '#4a7a12' },
  dark: { interest: '#5eead4', note: '#9fb0c3', want: '#ff8a78', ask: '#f58ab4', idea: '#7db0ff', mood: '#b5e35a' },
};
const TINTS = { light: ['15,118,110', '29,95,209', '194,51,31', '74,122,18', '91,107,125', '180,35,95', '3,105,161', '120,53,15'], dark: ['94,234,212', '125,176,255', '255,138,120', '181,227,90', '159,176,195', '245,138,180', '56,189,248', '251,146,60'] };
const dayText = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const timeText = (ms) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches;
const isDark = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

function sizeOf(n) {
  if (n.kind === 'interest') return 24 + (n.level || 0) * 0.2;
  if (n.kind === 'want' || n.kind === 'ask') return 26;
  if (n.kind === 'idea') return 28;
  if (n.kind === 'mood') return 16;
  return 13;
}

function buildStyle(dark, el) {
  const ink = dark ? '#e7ebe6' : '#1c2420'; const muted = dark ? '#a3ada6' : '#525c55'; const surface = dark ? '#1d221e' : '#fafbf8';
  const font = (el && getComputedStyle(el).fontFamily) || 'system-ui, sans-serif';
  return [
    { selector: 'node', style: { label: 'data(label)', color: ink, 'font-family': font, 'font-size': 17, 'font-weight': 600, 'text-wrap': 'wrap', 'text-max-width': 100, 'line-height': 1.15, 'text-valign': 'bottom', 'text-margin-y': 5, 'text-background-color': surface, 'text-background-opacity': 0.82, 'text-background-padding': 2, 'text-background-shape': 'roundrectangle', 'min-zoomed-font-size': 11, 'background-color': 'data(color)', width: 'data(size)', height: 'data(size)', 'border-width': 2, 'border-color': surface, 'overlay-opacity': 0, 'z-index': 10, 'z-index-compare': 'manual' } },
    { selector: 'node[kind="note"]', style: { shape: 'ellipse', 'font-size': 12, 'font-weight': 500, 'text-max-width': 92, 'min-zoomed-font-size': 14 } },
    { selector: 'node[kind="interest"]', style: { shape: 'round-rectangle' } },
    { selector: 'node[kind="want"]', style: { shape: 'hexagon' } },
    { selector: 'node[kind="ask"]', style: { shape: 'round-tag' } },
    { selector: 'node[kind="idea"]', style: { shape: 'star', 'border-width': 1 } },
    { selector: 'node[kind="mood"]', style: { shape: 'round-diamond', 'font-size': 13, 'font-weight': 500 } },
    { selector: 'node.halo', style: { shape: 'ellipse', label: 'data(label)', 'background-color': 'data(tint)', 'background-opacity': dark ? 0.14 : 0.12, 'border-width': 1.5, 'border-color': 'data(tint)', 'border-opacity': 0.5, 'text-valign': 'top', 'text-halign': 'center', 'text-margin-y': -10, 'text-wrap': 'wrap', 'text-max-width': 'data(lw)', 'font-weight': 700, color: muted, 'text-background-opacity': 0, 'min-zoomed-font-size': 0, 'z-index': 1 } },
    { selector: 'edge', style: { width: 1.6, 'curve-style': 'bezier', 'control-point-step-size': 26, 'line-color': ink, 'target-arrow-color': ink, 'target-arrow-shape': 'triangle', 'arrow-scale': 1, 'line-opacity': 0.2, 'target-arrow-fill': 'filled', 'z-index': 5, 'z-index-compare': 'manual', 'overlay-opacity': 0, 'font-family': font, 'font-size': 11, color: ink, 'text-background-color': surface, 'text-background-opacity': 0.92, 'text-background-padding': 2, 'text-background-shape': 'roundrectangle', 'text-rotation': 'autorotate', 'min-zoomed-font-size': 0 } },
    { selector: 'edge[kind="felt"]', style: { 'line-style': 'dotted', 'line-color': KIND_COLOR[dark ? 'dark' : 'light'].mood, 'target-arrow-color': KIND_COLOR[dark ? 'dark' : 'light'].mood } },
    { selector: 'edge[kind="connects"]', style: { 'line-style': 'dashed' } },
    { selector: 'edge[?structural]', style: { width: 1, 'curve-style': 'straight', 'line-color': muted, 'line-opacity': 0.16, 'target-arrow-shape': 'none', 'z-index': 2 } },
    { selector: 'node.dim', style: { opacity: 0.12, 'text-opacity': 0 } },
    { selector: 'edge.dim', style: { opacity: 0.05 } },
    { selector: 'node.lit', style: { opacity: 1, 'text-opacity': 1, label: 'data(full)', 'font-size': 13, 'font-weight': 700, 'text-max-width': 150, 'min-zoomed-font-size': 0, 'z-index': 50 } },
    { selector: 'edge.lit', style: { opacity: 1, 'line-opacity': 0.95, width: 3, label: 'data(word)', 'z-index': 40 } },
    { selector: 'edge.lit[?structural]', style: { label: '', width: 1.5, 'line-opacity': 0.6 } },
    { selector: 'node.sel', style: { 'border-width': 4, 'border-color': ink, 'z-index': 99 } },
    { selector: 'node.step', style: { 'border-width': 4, 'border-color': ink } },
    { selector: 'edge.pick', style: { width: 4.5, 'line-opacity': 1, 'z-index': 60 } },
    { selector: '.hid', style: { display: 'none' } },
    { selector: '.lodhide', style: { display: 'none' } },
  ];
}

function toElements(map, layout, dark) {
  const kc = KIND_COLOR[dark ? 'dark' : 'light']; const tints = TINTS[dark ? 'dark' : 'light'];
  const order = clusterNames(map);
  const halos = layout.halos.map((h) => ({ group: 'nodes', classes: 'halo', selectable: false, grabbable: false, position: { x: h.x, y: h.y }, data: { id: `cl:${h.cluster}`, kind: 'halo', cluster: h.cluster, label: h.cluster, full: h.cluster, size: h.r * 2, tint: `rgb(${tints[Math.max(0, order.indexOf(h.cluster)) % tints.length]})`, lw: h.r * 1.7 } }));
  const nodes = map.nodes.map((n) => ({ group: 'nodes', position: layout.pos.get(n.id), data: { id: n.id, label: n.label, full: n.full, kind: n.kind, cluster: n.cluster, color: kc[n.kind] || '#888', size: sizeOf(n), minor: n.kind === 'note' || n.kind === 'mood' } }));
  const edges = map.edges.map((e) => ({ group: 'edges', data: { id: e.id, source: e.a, target: e.b, structural: !!e.structural, kind: e.kind, word: EDGE_WORD[e.kind] || 'led to' } }));
  return [...halos, ...nodes, ...edges];
}

export function MindMap({ notes, items, onOpenInterest }) {
  const map = useMemo(() => buildMap({ studies: notes.studies, mind: notes.mind, ideas: items || [], graph: notes.graph || { edges: [], moods: [] } }), [notes, items]);
  const steps = useMemo(() => trailSteps(map), [map]);
  const layout = useMemo(() => layoutMap(map), [map]);
  const groups = useMemo(() => clusterNames(map), [map]);
  const [kinds, setKinds] = useState(() => new Set(KIND_ORDER));
  const [range, setRange] = useState('all');
  const [q, setQ] = useState(''); const [focused, setFocused] = useState(false);
  const [sel, setSel] = useState(null);                      // a node id
  const [edge, setEdge] = useState(null);                    // or an edge id
  const [hops, setHops] = useState(1);
  const [tab, setTab] = useState('detail');                  // panel: 'detail' | 'trail'
  const [sheet, setSheet] = useState('closed');              // phone: 'closed' | 'peek' | 'open'
  const [step, setStep] = useState(null);                    // index into the trail while replaying it, else null
  const [playing, setPlaying] = useState(false);
  const [full, setFull] = useState(false);
  const [err, setErr] = useState('');
  const [tick, setTick] = useState(0);                       // bumps when the graph library is ready
  const [drawn, setDrawn] = useState(0);                     // bumps after each redraw
  const [dark, setDark] = useState(isDark);
  const box = useRef(null); const cyRef = useRef(null); const sheetRef = useRef(null); const lod = useRef(1); const fitted = useRef(false);
  const live = useRef({}); // what the graph's event handlers and the apply step read

  const since = useMemo(() => { const r = RANGES.find((x) => x.id === range); return r?.ms ? Date.now() - r.ms : null; }, [range]);
  const until = step == null ? null : steps[step]?.at ?? null;
  const shown = useMemo(() => shownIds(map, { kinds, since, until }), [map, kinds, since, until]);
  const hits = useMemo(() => searchNodes(map, q, 60), [map, q]);
  const results = hits.slice(0, 8);

  useEffect(() => { // follow the theme
    const o = new MutationObserver(() => setDark(isDark()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => o.disconnect();
  }, []);

  // ---- the camera -----------------------------------------------------------------------------------------------
  const inset = () => (isPhone() && sheet !== 'closed' && sheetRef.current ? sheetRef.current.offsetHeight : 0);
  const fly = useCallback((eles, { onlyIfHidden = false, max = 1.25, min = 0, pad = 36 } = {}) => {
    const cy = cyRef.current; if (!cy || !eles || eles.empty() || cy.width() < 50) return;
    const bb = eles.boundingBox({ includeLabels: true, includeOverlays: false });
    const W = cy.width(); const H = cy.height() - inset();
    if (onlyIfHidden) {
      const z0 = cy.zoom(); const p = cy.pan();
      const x1 = bb.x1 * z0 + p.x; const x2 = bb.x2 * z0 + p.x; const y1 = bb.y1 * z0 + p.y; const y2 = bb.y2 * z0 + p.y;
      if (x1 >= 8 && x2 <= W - 8 && y1 >= 8 && y2 <= H - 8) return;
    }
    const z = Math.min(max, Math.max(cy.minZoom(), min, Math.min((W - 2 * pad) / Math.max(bb.w, 1), (H - 2 * pad) / Math.max(bb.h, 1))));
    const pan = { x: W / 2 - ((bb.x1 + bb.x2) / 2) * z, y: H / 2 - ((bb.y1 + bb.y2) / 2) * z };
    if (reduced()) { cy.zoom(z); cy.pan(pan); } else cy.animate({ zoom: z, pan }, { duration: 320, easing: 'ease-out-cubic' });
  }, [sheet]); // eslint-disable-line react-hooks/exhaustive-deps
  const fitAll = useCallback(() => { const cy = cyRef.current; if (cy) fly(cy.nodes('.halo').not('.hid'), { max: 1, pad: 24 }); }, [fly]);
  const flyGroup = useCallback((name) => { const cy = cyRef.current; if (cy) fly(cy.nodes().filter((n) => n.data('cluster') === name).not('.halo').not('.hid'), { max: 1.1, min: 0.68, pad: 24 }); }, [fly]);

  // ---- picking things -------------------------------------------------------------------------------------------
  const pickNode = useCallback((id, { jump = false } = {}) => {
    setStep(null); setPlaying(false); setEdge(null); setSel(id); setTab('detail'); setSheet((s) => (s === 'closed' ? 'peek' : s)); setQ('');
    setKinds((k) => { const n = map.byId.get(id); return n && !k.has(n.kind) ? new Set([...k, n.kind]) : k; });
    live.current.jump = jump ? id : null;
  }, [map]);
  const pickEdge = useCallback((id) => { setStep(null); setPlaying(false); setSel(null); setEdge(id); setTab('detail'); setSheet((s) => (s === 'closed' ? 'peek' : s)); }, []);
  const clear = useCallback(() => { setSel(null); setEdge(null); setSheet('closed'); }, []);
  live.current.tapNode = (id) => (id.startsWith('cl:') ? flyGroup(id.slice(3)) : pickNode(id));
  live.current.tapEdge = pickEdge; live.current.tapBack = clear;

  // ---- Cytoscape: load, draw ------------------------------------------------------------------------------------
  useEffect(() => {
    let dead = false; let cy = null;
    import('cytoscape').then(({ default: cytoscape }) => {
      if (dead || !box.current) return;
      cy = cytoscape({ container: box.current, style: buildStyle(isDark(), box.current), wheelSensitivity: 0.25, minZoom: 0.05, maxZoom: 2.5, boxSelectionEnabled: false, autoungrabify: true });
      cy.on('tap', 'node', (ev) => live.current.tapNode(ev.target.id()));
      cy.on('tap', 'edge', (ev) => live.current.tapEdge(ev.target.id()));
      cy.on('tap', (ev) => { if (ev.target === cy) live.current.tapBack(); });
      cy.on('zoom', () => { live.current.zoomed?.(); });
      cyRef.current = cy; setErr(''); setTick((t) => t + 1);
    }).catch(() => setErr('The map could not load. Check your connection and reopen this tab.'));
    return () => { dead = true; cyRef.current = null; if (cy) cy.destroy(); };
  }, []);

  useEffect(() => { // draw the picture; keep the camera where it is unless this is the first time
    const cy = cyRef.current; if (!cy) return;
    cy.style(buildStyle(dark, box.current));
    cy.batch(() => { cy.elements().remove(); cy.add(toElements(map, layout, dark)); });
    if (!fitted.current) { fitted.current = true; requestAnimationFrame(() => { cy.resize(); fitAll(); }); }
    setDrawn((d) => d + 1);
  }, [map, layout, dark, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Cytoscape: what is shown, faded and lit -------------------------------------------------------------------
  const lastStep = step != null ? steps[step] : null;
  const apply = useCallback(() => {
    const cy = cyRef.current; if (!cy) return;
    const far = cy.zoom() < 0.62;
    cy.batch(() => {
      cy.elements().removeClass('hid dim lit sel step pick lodhide');
      const live2 = new Set();
      cy.nodes().not('.halo').forEach((n) => { if (shown.nodes.has(n.id())) live2.add(n.data('cluster')); else n.addClass('hid'); });
      cy.nodes('.halo').forEach((h) => { if (!live2.has(h.data('cluster'))) h.addClass('hid'); });
      cy.edges().forEach((e) => { if (!shown.edges.has(e.id())) e.addClass('hid'); });
      let focus = null;
      if (lastStep) {
        const a = cy.getElementById(lastStep.a); const b = cy.getElementById(lastStep.b);
        focus = a.union(b).union(cy.getElementById(lastStep.id)); a.addClass('step'); b.addClass('step');
      } else if (edge && cy.getElementById(edge).nonempty()) {
        const e = cy.getElementById(edge); focus = e.union(e.connectedNodes()); e.addClass('pick');
      } else if (sel && cy.getElementById(sel).nonempty()) {
        const n = cy.getElementById(sel); n.addClass('sel'); focus = n.closedNeighborhood();
        if (hops > 1) focus = focus.union(focus.nodes().closedNeighborhood());
      } else if (q.trim() && hits.length) {
        focus = cy.collection(); hits.forEach((h) => { focus = focus.union(cy.getElementById(h.id)); });
      }
      if (focus) { focus = focus.not('.hid').not('.halo'); cy.elements().not('.halo').not(focus).addClass('dim'); focus.addClass('lit'); }
      if (far) cy.nodes('[?minor]').not('.lit').addClass('lodhide');
    });
    sizeLabels();
  }, [shown, sel, edge, hops, q, hits, lastStep]);
  // Labels keep a readable size on screen: group names and the things in focus grow as the picture shrinks.
  function sizeLabels() {
    const cy = cyRef.current; if (!cy) return;
    const z = cy.zoom();
    cy.batch(() => {
      cy.elements().removeStyle('font-size text-max-width width');
      cy.edges('[!structural]').style('width', Math.min(8, Math.max(1.6, 1.8 / z)));
      cy.nodes('.halo').style('font-size', Math.min(Math.max(15 / z, 14), 90));
      const f = Math.min(Math.max(13 / z, 15), 48);
      cy.nodes('.lit').not('.halo').style({ 'font-size': f, 'text-max-width': 150 * f / 15 });
      cy.edges('.lit[!structural]').style({ 'font-size': Math.min(Math.max(12 / z, 11), 36), width: Math.min(14, Math.max(3, 4 / z)) });
    });
  }
  live.current.zoomed = () => {
    const cy = cyRef.current; if (!cy) return;
    const level = cy.zoom() < 0.62 ? 0 : 1;
    if (level !== lod.current) { lod.current = level; applyRef.current?.(); } else sizeLabels();
  };
  const applyRef = useRef(null); applyRef.current = apply;
  useEffect(() => { apply(); }, [apply, drawn]);

  // The camera follows what was picked: from a link or the search always, from a tap on the map only when it is out of sight.
  useEffect(() => {
    const cy = cyRef.current; if (!cy) return;
    if (lastStep) { fly(cy.getElementById(lastStep.a).union(cy.getElementById(lastStep.b)), { max: 1 }); return; }
    if (edge) { const e = cy.getElementById(edge); if (e.nonempty()) fly(e.union(e.connectedNodes()), { onlyIfHidden: true, max: 1 }); return; }
    if (sel) { const n = cy.getElementById(sel); if (n.nonempty()) fly(n.closedNeighborhood().not('.halo').not('.hid'), { onlyIfHidden: !live.current.jump, max: 1.2 }); live.current.jump = null; }
  }, [sel, edge, lastStep, hops, sheet]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fit again when going full screen or back.
  useEffect(() => { const cy = cyRef.current; if (!cy) return; requestAnimationFrame(() => { cy.resize(); fitAll(); }); }, [full]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!full) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc);
  }, [full]);

  // Replay the trail on its own while playing.
  useEffect(() => {
    if (!playing) return undefined;
    const t = setInterval(() => setStep((i) => { const nx = (i == null ? -1 : i) + 1; if (nx >= steps.length) { setPlaying(false); return steps.length - 1; } return nx; }), 1500);
    return () => clearInterval(t);
  }, [playing, steps.length]);

  const zoom = (f) => { const cy = cyRef.current; if (cy) cy.animate({ zoom: { level: cy.zoom() * f, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } } }, { duration: reduced() ? 0 : 160 }); };
  const toggleKind = (k) => setKinds((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const startReplay = () => { setSel(null); setEdge(null); setTab('trail'); setSheet('peek'); setStep(0); setPlaying(true); };
  const stopReplay = () => { setStep(null); setPlaying(false); };
  const pickFrom = (id) => { pickNode(id, { jump: true }); };
  const onKeySearch = (e) => {
    if (e.key === 'Enter' && results[0]) { pickFrom(results[0].id); e.currentTarget.blur(); }
    if (e.key === 'Escape') { setQ(''); e.currentTarget.blur(); }
  };

  if (map.nodes.length === 0) {
    return (
      <div className="wk-empty"><TreeStructure weight="duotone" aria-hidden="true" /><h2>My map is still empty</h2><p>As I study, want things and make things, I draw what led to what here, with a reason for each link.</p></div>
    );
  }
  const node = sel ? map.byId.get(sel) : null;
  const edgeRow = edge ? map.edges.find((e) => e.id === edge) : null;
  const cur = step != null ? steps[step] : null;
  const counts = {}; for (const n of map.nodes) counts[n.kind] = (counts[n.kind] || 0) + 1;
  const dim = shown.nodes.size < map.nodes.length;

  return (
    <section className={`wk-map${full ? ' full' : ''}`} aria-label="My mind map">
      <div className="wk-map-top">
        <div className="wk-map-search">
          <MagnifyingGlass weight="bold" aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 150)} onKeyDown={onKeySearch}
            placeholder="Search my map" aria-label="Search my map" role="combobox" aria-expanded={focused && !!q.trim()} aria-controls="wk-map-results" aria-autocomplete="list" autoComplete="off" enterKeyHint="search" />
          {q && <button type="button" className="wk-map-clear" onClick={() => setQ('')} aria-label="Clear search"><X weight="bold" aria-hidden="true" /></button>}
          {focused && q.trim() && (
            <ul id="wk-map-results" className="wk-map-results" role="listbox" aria-label="Matches">
              {results.length === 0 && <li className="wk-quiet wk-map-none">Nothing in my map matches “{q.trim()}”.</li>}
              {results.map((n) => { const Icon = KIND_ICON[n.kind]; return (
                <li key={n.id}><button type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => pickFrom(n.id)}>
                  <Icon weight="fill" aria-hidden="true" style={{ color: KIND_COLOR[dark ? 'dark' : 'light'][n.kind] }} /><span><b>{n.full}</b><small>{KIND_LABEL[n.kind]}{n.cluster ? ` · ${n.cluster}` : ''}</small></span>
                </button></li>
              ); })}
            </ul>
          )}
        </div>
        <button type="button" className="wk-map-tool" onClick={startReplay} disabled={steps.length === 0}><Path weight="bold" aria-hidden="true" /><span>Replay</span></button>
        <button type="button" className="wk-map-tool" onClick={() => setFull((f) => !f)} aria-pressed={full} aria-label={full ? 'Leave full screen' : 'Full screen'}>
          {full ? <ArrowsInSimple weight="bold" aria-hidden="true" /> : <ArrowsOutSimple weight="bold" aria-hidden="true" />}<span>{full ? 'Close' : 'Full screen'}</span>
        </button>
      </div>
      <div className="wk-map-filters" role="group" aria-label="Show">
        {KIND_ORDER.filter((k) => counts[k]).map((k) => { const Icon = KIND_ICON[k]; return (
          <button key={k} type="button" className="wk-map-chip" aria-pressed={kinds.has(k)} onClick={() => toggleKind(k)}>
            <Icon weight="fill" aria-hidden="true" style={{ color: KIND_COLOR[dark ? 'dark' : 'light'][k] }} />{KIND_PLURAL[k]}<span className="n">{counts[k]}</span>
          </button>
        ); })}
        <span className="wk-map-sep" aria-hidden="true" />
        {RANGES.map((r) => <button key={r.id} type="button" className="wk-map-chip range" aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>)}
      </div>
      {groups.length > 1 && (
        <div className="wk-map-filters groups" role="group" aria-label="Zoom to a group">
          {groups.map((g) => <button key={g} type="button" className="wk-map-chip group" onClick={() => flyGroup(g)}>{g}<span className="n">{map.nodes.filter((n) => n.cluster === g).length}</span></button>)}
        </div>
      )}
      <div className="wk-map-body">
        <div className="wk-map-stage">
          <div className="wk-map-view">
          <div ref={box} className="wk-map-canvas" role="img" aria-label={`Mind map with ${map.nodes.length} things in ${groups.length} groups and ${steps.length} trains of thought. The search box, the group buttons and the trail list give the same things as text.`} />
          {err && <p className="wk-note wk-map-err" role="alert">{err}</p>}
          {dim && shown.nodes.size > 0 && <p className="wk-map-status" role="status">Showing {shown.nodes.size} of {map.nodes.length} things</p>}
          {shown.nodes.size === 0 && (
            <div className="wk-map-empty" role="status"><p>Nothing here with these filters.</p><button type="button" className="wk-map-chip ghost" onClick={() => { setKinds(new Set(KIND_ORDER)); setRange('all'); stopReplay(); }}>Show everything again</button></div>
          )}
          <div className="wk-map-zoom" role="group" aria-label="Zoom">
            <button type="button" onClick={() => zoom(1.4)} aria-label="Zoom in"><MagnifyingGlassPlus weight="bold" aria-hidden="true" /></button>
            <button type="button" onClick={() => zoom(1 / 1.4)} aria-label="Zoom out"><MagnifyingGlassMinus weight="bold" aria-hidden="true" /></button>
            <button type="button" onClick={fitAll} aria-label="Fit everything"><CornersOut weight="bold" aria-hidden="true" /></button>
          </div>
          </div>
          <aside className="wk-map-panel" ref={sheetRef} data-sheet={sheet} aria-label="Details">
            <div className="wk-map-panel-head">
              <button type="button" className="wk-map-grab" onClick={() => setSheet((s) => (s === 'open' ? 'peek' : 'open'))} aria-label={sheet === 'open' ? 'Show less' : 'Show more'}>{sheet === 'open' ? <CaretDown weight="bold" aria-hidden="true" /> : <CaretUp weight="bold" aria-hidden="true" />}</button>
              <div className="wk-map-tabs" role="tablist" aria-label="Panel">
                <button type="button" role="tab" aria-selected={tab === 'detail'} onClick={() => setTab('detail')}>Details</button>
                <button type="button" role="tab" aria-selected={tab === 'trail'} onClick={() => { setTab('trail'); setSheet((s) => (s === 'closed' ? 'peek' : s)); }}>Trail <span className="n">{steps.length}</span></button>
              </div>
              <button type="button" className="wk-map-x" onClick={() => { clear(); stopReplay(); }} aria-label="Close details"><X weight="bold" aria-hidden="true" /></button>
            </div>
            <div className="wk-map-panel-body">
              {tab === 'trail' && (
                <Trail steps={steps} step={step} cur={cur} playing={playing} setPlaying={setPlaying} setStep={setStep} stopReplay={stopReplay} onPick={pickFrom} />
              )}
              {tab === 'detail' && edgeRow && <EdgeDetail e={edgeRow} map={map} onPick={pickFrom} />}
              {tab === 'detail' && !edgeRow && node && <NodeDetail node={node} map={map} hops={hops} setHops={setHops} onPick={pickFrom} onOpenInterest={onOpenInterest} dark={dark} />}
              {tab === 'detail' && !edgeRow && !node && <Overview map={map} steps={steps} groups={groups} onPick={pickEdge} />}
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}

function Trail({ steps, step, cur, playing, setPlaying, setStep, stopReplay, onPick }) {
  const when = (ms) => timeText(ms);
  return (
    <div className="wk-map-trailtab">
      <div className="wk-map-walk" role="group" aria-label="Replay my trains of thought in time order">
        <div className="wk-map-walk-row">
          <button type="button" onClick={() => { setPlaying(false); setStep((i) => Math.max(0, (i == null ? steps.length : i) - 1)); }} aria-label="Previous step" disabled={steps.length === 0}><CaretLeft weight="bold" aria-hidden="true" /></button>
          <button type="button" className="play" onClick={() => { if (!playing && (step == null || step >= steps.length - 1)) setStep(0); setPlaying((p) => !p); }} aria-pressed={playing} aria-label={playing ? 'Pause the replay' : 'Replay my trail'} disabled={steps.length === 0}>{playing ? <Pause weight="fill" aria-hidden="true" /> : <Play weight="fill" aria-hidden="true" />}</button>
          <button type="button" onClick={() => { setPlaying(false); setStep((i) => Math.min(steps.length - 1, (i == null ? -1 : i) + 1)); }} aria-label="Next step" disabled={steps.length === 0}><CaretRight weight="bold" aria-hidden="true" /></button>
          <input type="range" min={0} max={Math.max(0, steps.length - 1)} value={step ?? Math.max(0, steps.length - 1)} onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} aria-label="Step along the trail" disabled={steps.length === 0} />
          <button type="button" className="wk-map-chip ghost" onClick={stopReplay} disabled={step == null}>All</button>
        </div>
        <p className="wk-quiet" aria-live="polite">{cur ? `Step ${step + 1} of ${steps.length} · ${when(cur.at)}` : `${steps.length} trains of thought, oldest to newest`}</p>
      </div>
      {cur && (
        <article className="wk-map-step">
          <p className="wk-cat-tag">{cur.from.full} {EDGE_WORD[cur.kind] || 'led to'} {cur.to.full}</p>
          <p className="wk-why"><b>Why:</b> {cur.why}</p>
        </article>
      )}
      {steps.length === 0 && <p className="wk-quiet">I have not recorded any links yet. They appear as I think.</p>}
      <ol className="wk-map-list">
        {steps.map((s, i) => (
          <li key={s.id} data-on={step === i || undefined}>
            <button type="button" onClick={() => { setPlaying(false); setStep(i); }}>
              <time>{when(s.at)}</time>
              <span><b>{s.from.full}</b> {EDGE_WORD[s.kind] || 'led to'} <b>{s.to.full}</b>. {s.why}</span>
            </button>
            <button type="button" className="go" onClick={() => onPick(s.b)} aria-label={`Open ${s.to.full}`}><CaretRight weight="bold" aria-hidden="true" /></button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Overview({ map, steps, groups, onPick }) {
  const newest = steps.slice(-4).reverse();
  return (
    <div className="wk-map-over">
      <h3>My map</h3>
      <p className="wk-quiet">{map.nodes.length} things in {groups.length} groups, joined by {steps.length} trains of thought. Zoomed out you see the groups; zoom in for the interests, then the notes.</p>
      <ul className="wk-map-how">
        <li>Tap a group name above to zoom into it.</li>
        <li>Tap a thing to fade everything but what it touches.</li>
        <li>Tap a line to read why one thing led to another.</li>
      </ul>
      {newest.length > 0 && <>
        <h4>Latest trains of thought</h4>
        <ul className="wk-map-newest">
          {newest.map((s) => <li key={s.id}><button type="button" onClick={() => onPick(s.id)}><b>{s.from.label}</b> {EDGE_WORD[s.kind] || 'led to'} <b>{s.to.label}</b><small>{timeText(s.at)}</small></button></li>)}
        </ul>
      </>}
    </div>
  );
}

function EdgeDetail({ e, map, onPick }) {
  const a = map.byId.get(e.a); const b = map.byId.get(e.b);
  return (
    <article className="wk-map-detail">
      <p className="wk-cat-tag">{e.structural ? 'Where it belongs' : 'A train of thought'}{e.at ? ` · ${timeText(e.at)}` : ''}</p>
      <h3>{a.full} <span className="wk-map-word">{EDGE_WORD[e.kind] || 'led to'}</span> {b.full}</h3>
      <p className="wk-why"><b>Why:</b> {e.why || 'I did not write down a reason for this one.'}</p>
      <div className="wk-map-jump"><button type="button" onClick={() => onPick(a.id)}>{a.full}</button><button type="button" onClick={() => onPick(b.id)}>{b.full}</button></div>
    </article>
  );
}

/** One thing, in full: what it is, why it is in my mind (my own words), its details, and what led to it and from it. */
function NodeDetail({ node, map, hops, setHops, onPick, onOpenInterest, dark }) {
  const nb = neighbors(map, node.id);
  const n = node; const Icon = KIND_ICON[n.kind];
  return (
    <article className="wk-map-detail">
      <p className="wk-cat-tag"><Icon weight="fill" aria-hidden="true" style={{ color: KIND_COLOR[dark ? 'dark' : 'light'][n.kind] }} />{KIND_LABEL[n.kind]}{n.cluster ? ` · ${n.cluster}` : ''}{n.at ? ` · ${dayText(n.at)}` : ''}</p>
      <h3>{n.full}</h3>
      {n.why ? <p className="wk-why"><b>Why:</b> {n.why}</p> : <p className="wk-quiet">I have not put my reason into words yet.</p>}
      {(n.kind === 'want' || n.kind === 'ask') && <p className="wk-map-pct"><span className="wk-bar-track" role="img" aria-label={`${n.p} percent`}><span className="wk-bar-fill" style={{ width: `${n.p}%` }} /></span><span className="wk-pct">{n.p}%</span></p>}
      {n.kind === 'interest' && <p className="wk-map-pct"><span className="wk-bar-track" role="img" aria-label={`I know ${n.level} percent`}><span className="wk-bar-fill" style={{ width: `${n.level}%` }} /></span><span className="wk-pct">{n.level}%</span></p>}
      <button type="button" className="wk-map-chip ghost wk-map-reach" aria-pressed={hops > 1} onClick={() => setHops(hops > 1 ? 1 : 2)}>{hops > 1 ? 'Showing two steps out' : 'Show two steps out'}</button>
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
