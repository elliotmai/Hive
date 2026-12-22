import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Briefcase, CornersOut, House, MapPin, Minus, Plus, X } from '@phosphor-icons/react';
import { driveField, driveRings, hasSpot, milesPerMinute, money, scoreColor } from './landModel';

/**
 * Land's map: your matches as pins, and the places you want to be near with
 * drive-time rings around them. Leaflet only draws the tiles and pans/zooms;
 * the pins and labels are React buttons laid over it, so they are real,
 * focusable controls with names. Every gesture has a button: + and − zoom,
 * "Show all" fits everything, and the list is one tap away in the top bar.
 *
 * Tiles: Esri World Imagery (aerial photos) with Esri's transparent place-name
 * layer on top, attribution kept. The selected place flies to the middle of
 * the open area between the header and the cards (land.css mutes the colors).
 */
const TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const LABELS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
const ATTRIB = 'Tiles &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community';
const MI = 1609.344;
const US = [[24.5, -124.8], [49.4, -66.9]];
const KIND_ICON = { work: Briefcase, job: Briefcase, family: House, other: MapPin };

export function LandMap({ rows, anchors, criteria, listings, selectedId, onOpen, padBottom = 0, padTop = 0 }) {
  const box = useRef(null);
  const mapRef = useRef(null);
  const tilesRef = useRef(null);
  const ringsRef = useRef(null);
  const fitted = useRef(false);
  const [, setTick] = useState(0);

  const pins = useMemo(() => rows.filter((r) => hasSpot(r.listing)), [rows]);
  const spots = useMemo(() => anchors.filter(hasSpot), [anchors]);
  const mpm = useMemo(() => milesPerMinute(listings, anchors), [listings, anchors]);
  // Rings go around the places your wish list has a drive rule for; with no drive rule at all, around the first place.
  const rings = useMemo(() => {
    const ruled = spots.filter((a) => (criteria || []).some((c) => c.field === driveField(a.id)));
    return (ruled.length ? ruled : spots.slice(0, 1)).flatMap((a) => driveRings(a, criteria, mpm).map((r) => ({ ...r, a })));
  }, [spots, criteria, mpm]);

  // Make the map once.
  useEffect(() => {
    const map = L.map(box.current, {
      zoomControl: false, attributionControl: false, zoomAnimation: false, markerZoomAnimation: false, fadeAnimation: true,
      minZoom: 3, maxZoom: 17, worldCopyJump: false, keyboard: true, tapHold: false,
    });
    L.control.attribution({ position: 'bottomleft', prefix: false }).addAttribution(ATTRIB).addTo(map);
    tilesRef.current = L.tileLayer(TILES, { maxZoom: 19 }).addTo(map);
    L.tileLayer(LABELS, { maxZoom: 19, opacity: 0.9 }).addTo(map);
    ringsRef.current = L.layerGroup().addTo(map);
    map.fitBounds(US);
    let raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setTick((t) => t + 1)); };
    map.on('move zoom resize viewreset', redraw);
    const ro = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    ro.observe(box.current);
    mapRef.current = map;
    redraw();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); map.remove(); mapRef.current = null; };
  }, []);

  // Rings: drawn by Leaflet (they scale with the map), colored by CSS (.ld-ring).
  useEffect(() => {
    const g = ringsRef.current;
    if (!g) return;
    g.clearLayers();
    for (const r of rings) {
      L.circle([r.a.lat, r.a.lng], {
        radius: r.miles * MI, interactive: false, className: `ld-ring${r.limit ? ' is-limit' : ''}`,
        weight: r.limit ? 2.5 : 1.5, dashArray: r.limit ? null : '4 6', fill: r.limit, fillOpacity: r.limit ? 0.07 : 0,
      }).addTo(g);
    }
  }, [rings]);

  const fitAll = useCallback((animate = true) => {
    const map = mapRef.current;
    if (!map) return;
    const pts = [...pins.map((r) => [r.listing.lat, r.listing.lng]), ...spots.map((a) => [a.lat, a.lng])];
    // Include the limit ring, so "Under 45 min" is in view around each place.
    for (const r of rings) if (r.limit) {
      const dLat = (r.miles / 69);
      pts.push([r.a.lat + dLat, r.a.lng], [r.a.lat - dLat, r.a.lng]);
    }
    const pad = { paddingTopLeft: [24, 24 + padTop], paddingBottomRight: [24, 24 + padBottom], maxZoom: 13, animate };
    if (!pts.length) map.fitBounds(US, { animate });
    else if (pts.length === 1) map.setView(pts[0], 11, { animate });
    else map.fitBounds(L.latLngBounds(pts), pad);
  }, [pins, spots, rings, padBottom, padTop]);

  // Fit to what there is the first time there is something.
  useEffect(() => {
    if (fitted.current || (!pins.length && !spots.length)) return;
    fitted.current = true;
    fitAll(false);
  }, [pins.length, spots.length, fitAll]);

  // The selected place comes to the middle of the open area (not under the header or the cards).
  const seenSel = useRef(null);
  useEffect(() => {
    const m = mapRef.current;
    const first = seenSel.current === null;
    seenSel.current = selectedId || '';
    if (!m || !selectedId || first) return;
    const r = pins.find((x) => x.listing.id === selectedId);
    if (!r) return;
    const z = Math.max(m.getZoom(), 10);
    const pt = m.project([r.listing.lat, r.listing.lng], z).add([0, (padBottom - padTop) / 2]);
    m.setView(m.unproject(pt, z), z, { animate: true });
  }, [selectedId, pins, padBottom, padTop]);

  const map = mapRef.current;
  const at = (lat, lng) => (map ? map.latLngToContainerPoint([lat, lng]) : { x: -999, y: -999 });
  const zoom = map ? map.getZoom() : 4;
  const canIn = map ? zoom < map.getMaxZoom() : true;
  const canOut = map ? zoom > map.getMinZoom() : true;

  return (
    <div className="ld-map">
      <div ref={box} className="ld-map-tiles" aria-label="Map of places" role="region" />
      <div className="ld-map-over" aria-hidden={!map}>
        {map && rings.filter((r) => r.limit || rings.filter((x) => x.a.id === r.a.id && x.limit).length === 0).map((r) => {
          const p = at(r.a.lat + r.miles / 69, r.a.lng);
          return <span key={`${r.a.id}-${r.minutes}`} className={`ld-ring-tag${r.limit ? ' is-limit' : ''}`} style={{ transform: `translate(${p.x}px, ${p.y}px)` }} aria-hidden="true">about {r.minutes} min</span>;
        })}
        {map && spots.map((a) => {
          const p = at(a.lat, a.lng);
          const Icon = KIND_ICON[a.kind] || MapPin;
          return (
            <span key={a.id} className="ld-anchor" style={{ transform: `translate(${p.x}px, ${p.y}px)` }}>
              <span className="ld-anchor-dot"><Icon size={18} weight="fill" aria-hidden="true" /></span>
              <span className="ld-anchor-name">{a.label}</span>
            </span>
          );
        })}
        {map && pins.map((r) => {
          const l = r.listing;
          const p = at(l.lat, l.lng);
          const name = l.title || l.address || 'Place';
          const cls = !r.fit ? 'is-miss' : r.maybe ? 'is-maybe' : 'is-fit';
          const on = selectedId === l.id;
          const tag = [l.price !== null && l.price !== undefined && money(l.price), l.acres !== null && l.acres !== undefined && `${Number(l.acres)} ac`].filter(Boolean).join(' · ');
          return (
            <button key={l.id} type="button" className={`ld-pin ${cls}${on ? ' is-on' : ''}${l.status === 'passed' ? ' is-passed' : ''}`}
              style={{ transform: `translate(${p.x}px, ${p.y}px)`, '--p': r.fit ? r.score : 0, '--rc': scoreColor(r.score), zIndex: on ? 3 : undefined }} onClick={() => onOpen(l.id)}
              aria-label={`${name}, ${r.fit ? `${r.score} percent match` : 'misses a must'}${on ? ', selected. Tap again to open' : ''}`}>
              <span className="ld-pin-head">{r.fit ? r.score : <X size={14} weight="bold" aria-hidden="true" />}</span>
              {on && tag && <span className="ld-pin-tag" aria-hidden="true">{tag}</span>}
            </button>
          );
        })}
      </div>
      <div className="ld-map-ctl" style={{ bottom: padBottom + 12 }}>
        <button type="button" onClick={() => map?.zoomIn()} disabled={!canIn} aria-label="Zoom in"><Plus size={20} weight="bold" aria-hidden="true" /></button>
        <button type="button" onClick={() => map?.zoomOut()} disabled={!canOut} aria-label="Zoom out"><Minus size={20} weight="bold" aria-hidden="true" /></button>
        <button type="button" onClick={() => fitAll(true)} aria-label="Show all places" title="Show all places"><CornersOut size={20} weight="bold" aria-hidden="true" /></button>
      </div>
    </div>
  );
}
