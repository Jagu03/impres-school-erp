import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/*
 * A small map viewer (no map library): Web-Mercator tiles as images, drag to pan, mouse wheel / buttons to zoom,
 * HTML markers and SVG lines on top. Google-Maps-like controls: Map / Satellite / Hybrid layers (bottom left),
 * zoom, my location (blue dot) and full screen (top left). The chosen layer is remembered in this browser.
 *   Map       - OpenStreetMap (or VITE_MAP_TILE_URL, e.g. a paid provider for heavy use)
 *   Satellite - Esri World Imagery
 *   Hybrid    - Esri World Imagery with Esri roads and place names on top
 * Each provider's credit is shown bottom right, as their terms ask.
 *
 * props: center [lat, lng], zoom, markers [{ id, lat, lng, node, title, onClick, z }], lines [{ id, points: [[lat, lng]], color, width, dash, opacity }],
 *        fit (array of [lat, lng]; the view fits them when fitKey changes), fitKey,
 *        panTo [lat, lng] + panKey (moves the view there, same zoom, when panKey changes: "follow the bus"),
 *        onMapClick(lat, lng), height, crosshair, layers (false = no layer switcher)
 */
const TILE = 256;
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const LAYERS = {
  map: { label: 'Map', tiles: [import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'], max: 19,
    credit: <>© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors</> },
  satellite: { label: 'Satellite', tiles: [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`], max: 18,
    credit: <>Imagery © <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a>, Maxar, Earthstar Geographics</> },
  hybrid: { label: 'Hybrid', tiles: [`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, `${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`], max: 18,
    credit: <>Imagery, roads, labels © <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a>, Maxar, HERE, Garmin</> },
};
const LAYER_KEY = 'erp.map.layer';
const MIN_Z = 3;
const worldX = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z;
const worldY = (lat, z) => { const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z; };
const toLng = (x, z) => (x / (TILE * 2 ** z)) * 360 - 180;
const toLat = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z); return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };
const tileUrl = (t, z, x, y) => t.replace('{z}', z).replace('{x}', x).replace('{y}', y);

/** Great-circle distance in metres. */
export const metres = (a, b) => {
  const R = 6371000, t = Math.PI / 180;
  const dLat = (b[0] - a[0]) * t, dLng = (b[1] - a[1]) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

const Ico = ({ d }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

export default function OsmMap({ center = [11.0168, 76.9558], zoom = 13, markers = [], lines = [], fit, fitKey, panTo, panKey, onMapClick, height = 520, crosshair = false, layers = true, children }) {
  const box = useRef(null);
  const [size, setSize] = useState({ w: 800, h: height });
  const [view, setView] = useState({ lat: center[0], lng: center[1], z: zoom });
  const [layer, setLayer] = useState(() => { try { return LAYERS[localStorage.getItem(LAYER_KEY)] ? localStorage.getItem(LAYER_KEY) : 'map'; } catch { return 'map'; } });
  const [me, setMe] = useState(null);           // my location: { lat, lng, acc } or { error }
  const [full, setFull] = useState(false);
  const drag = useRef(null);
  const L = LAYERS[layer];
  const MAX_Z = L.max;

  const pickLayer = (k) => { setLayer(k); setView((v) => ({ ...v, z: Math.min(v.z, LAYERS[k].max) })); try { localStorage.setItem(LAYER_KEY, k); } catch { /* ignore */ } };

  useLayoutEffect(() => {
    if (!box.current) return undefined;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(200, Math.floor(e.contentRect.width)), h: Math.max(200, Math.floor(e.contentRect.height)) }));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const on = () => setFull(document.fullscreenElement === box.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  // fit the given points when fitKey changes
  useEffect(() => {
    const pts = (fit ?? []).filter((p) => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (!pts.length) return;
    const lats = pts.map((p) => p[0]), lngs = pts.map((p) => p[1]);
    const c = [(Math.min(...lats) + Math.max(...lats)) / 2, (Math.min(...lngs) + Math.max(...lngs)) / 2];
    let z = MAX_Z - 2;
    if (pts.length > 1) {
      for (z = MAX_Z - 1; z > MIN_Z; z--) {
        const w = worldX(Math.max(...lngs), z) - worldX(Math.min(...lngs), z);
        const h = worldY(Math.min(...lats), z) - worldY(Math.max(...lats), z);
        if (w <= size.w - 80 && h <= size.h - 80) break;
      }
    }
    setView({ lat: c[0], lng: c[1], z });
  }, [fitKey, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  // follow: move to panTo (keeping the zoom) when panKey changes
  useEffect(() => {
    if (panTo && Number.isFinite(panTo[0]) && Number.isFinite(panTo[1])) setView((v) => ({ ...v, lat: panTo[0], lng: panTo[1] }));
  }, [panKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const cx = worldX(view.lng, view.z), cy = worldY(view.lat, view.z);
  const left = cx - size.w / 2, top = cy - size.h / 2;
  const px = (lat, lng) => [worldX(lng, view.z) - left, worldY(lat, view.z) - top];

  const zoomAt = useCallback((dz, sx, sy) => {
    setView((v) => {
      const z = Math.max(MIN_Z, Math.min(MAX_Z, v.z + dz));
      if (z === v.z) return v;
      const ox = sx ?? size.w / 2, oy = sy ?? size.h / 2;
      // keep the point under the cursor in place
      const wx = worldX(v.lng, v.z) - size.w / 2 + ox, wy = worldY(v.lat, v.z) - size.h / 2 + oy;
      const lng = toLng(wx, v.z), lat = toLat(wy, v.z);
      const nx = worldX(lng, z) - ox + size.w / 2, ny = worldY(lat, z) - oy + size.h / 2;
      return { z, lng: toLng(nx, z), lat: toLat(ny, z) };
    });
  }, [size.w, size.h, MAX_Z]);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const onWheel = (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  function locate() {
    if (!navigator.geolocation) { setMe({ error: 'This browser cannot share its location.' }); return; }
    setMe({ busy: true });
    navigator.geolocation.getCurrentPosition(
      (p) => { const m = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }; setMe(m); setView((v) => ({ lat: m.lat, lng: m.lng, z: Math.max(v.z, 15) })); },
      (e) => setMe({ error: e.code === 1 ? 'Location is blocked for this site in the browser.' : 'Could not find your location.' }),
      { enableHighAccuracy: true, timeout: 15000 });
  }
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen?.(); else box.current?.requestFullscreen?.().catch(() => {});
  }

  function down(e) {
    if (e.button !== 0 || e.target.closest('.osm-ctl, .osm-marker')) return;
    drag.current = { x: e.clientX, y: e.clientY, cx, cy, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved) setView((v) => ({ ...v, lng: toLng(d.cx - dx, v.z), lat: toLat(d.cy - dy, v.z) }));
  }
  function up(e) {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && onMapClick) {
      const r = box.current.getBoundingClientRect();
      onMapClick(toLat(top + e.clientY - r.top, view.z), toLng(left + e.clientX - r.left, view.z));
    }
  }

  const n = 2 ** view.z;
  const tiles = [];
  for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + size.h) / TILE); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + size.w) / TILE); tx++) {
      const wx = ((tx % n) + n) % n;
      L.tiles.forEach((t, i) => tiles.push(<img key={`${layer}/${i}/${view.z}/${tx}/${ty}`} className={`osm-tile ${i ? 'over' : ''}`} alt="" draggable={false} loading="eager" decoding="async"
        src={tileUrl(t, view.z, wx, ty)} style={{ left: tx * TILE - left, top: ty * TILE - top }} />));
    }
  }
  const meMarker = me?.lat != null && (() => {
    const [x, y] = px(me.lat, me.lng);
    const rpx = me.acc / ((40075016 * Math.cos((me.lat * Math.PI) / 180)) / (TILE * n));   // accuracy in screen pixels
    return <div className="osm-me" style={{ left: x, top: y }} title={`You are here (±${Math.round(me.acc)} m)`}><i style={{ width: Math.min(400, rpx * 2), height: Math.min(400, rpx * 2) }} /><b /></div>;
  })();

  return (
    <div ref={box} className={`osm layer-${layer} ${crosshair ? 'pick' : ''} ${full ? 'full' : ''}`} style={{ height: full ? '100vh' : height }} onPointerDown={down} onPointerMove={move} onPointerUp={up}
      onDoubleClick={(e) => { const r = box.current.getBoundingClientRect(); zoomAt(1, e.clientX - r.left, e.clientY - r.top); }} role="application" aria-label="Map">
      <div className="osm-tiles">{tiles}</div>
      <svg className="osm-lines" width={size.w} height={size.h} aria-hidden="true">
        {lines.map((l) => l.points?.length > 1 && (
          <polyline key={l.id} points={l.points.map(([a, b]) => px(a, b).join(',')).join(' ')} fill="none" stroke={l.color ?? '#2563eb'} strokeWidth={l.width ?? 4}
            strokeOpacity={l.opacity ?? 0.85} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={l.dash ?? undefined} />
        ))}
      </svg>
      {meMarker}
      {markers.map((m) => {
        if (!Number.isFinite(m.lat) || !Number.isFinite(m.lng)) return null;
        const [x, y] = px(m.lat, m.lng);
        if (x < -60 || y < -60 || x > size.w + 60 || y > size.h + 60) return null;
        return (
          <div key={m.id} className={`osm-marker ${m.onClick ? 'click' : ''}`} style={{ left: x, top: y, zIndex: m.z ?? 2 }} title={m.title}
            onClick={m.onClick ? (e) => { e.stopPropagation(); m.onClick(); } : undefined}>{m.node}</div>
        );
      })}
      <div className="osm-ctl osm-zoom">
        <button type="button" onClick={() => zoomAt(1)} aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" onClick={() => zoomAt(-1)} aria-label="Zoom out" title="Zoom out">−</button>
      </div>
      <div className="osm-ctl osm-tools">
        <button type="button" onClick={locate} title="My location" aria-label="My location" className={me?.lat != null ? 'on' : ''}><Ico d="M12 2v3M12 19v3M2 12h3M19 12h3M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z" /></button>
        <button type="button" onClick={toggleFull} title={full ? 'Exit full screen' : 'Full screen'} aria-label="Full screen"><Ico d={full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} /></button>
      </div>
      {me?.error && <div className="osm-ctl osm-toast" role="status">{me.error} <button type="button" onClick={() => setMe(null)} aria-label="Close">×</button></div>}
      {layers && (
        <div className="osm-ctl osm-layers" role="group" aria-label="Map type">
          {Object.entries(LAYERS).map(([k, x]) => (
            <button key={k} type="button" className={`osm-layer l-${k} ${layer === k ? 'on' : ''}`} onClick={() => pickLayer(k)} aria-pressed={layer === k} title={x.label}>
              <span className="osm-layer-thumb" /><span>{x.label}</span>
            </button>
          ))}
        </div>
      )}
      {children}
      <div className="osm-ctl osm-attr">{L.credit}</div>
    </div>
  );
}
