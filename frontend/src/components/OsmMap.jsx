import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

/*
 * A small OpenStreetMap viewer (no map library): Web-Mercator tiles as images, drag to pan, mouse wheel / buttons to zoom,
 * HTML markers and SVG lines on top. The tile server can be changed with VITE_MAP_TILE_URL (e.g. a paid provider for heavy use);
 * the OpenStreetMap tile policy asks for the attribution below and light use only.
 *
 * props: center [lat, lng], zoom, markers [{ id, lat, lng, node, title, onClick, z }], lines [{ id, points: [[lat, lng]], color, width, dash, opacity }],
 *        fit (array of [lat, lng]; the view fits them when fitKey changes), fitKey, onMapClick(lat, lng), height, crosshair
 */
const TILE = 256;
const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const MIN_Z = 3, MAX_Z = 18;
const worldX = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z;
const worldY = (lat, z) => { const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z; };
const toLng = (x, z) => (x / (TILE * 2 ** z)) * 360 - 180;
const toLat = (y, z) => { const n = Math.PI - (2 * Math.PI * y) / (TILE * 2 ** z); return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))); };

/** Great-circle distance in metres. */
export const metres = (a, b) => {
  const R = 6371000, t = Math.PI / 180;
  const dLat = (b[0] - a[0]) * t, dLng = (b[1] - a[1]) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

export default function OsmMap({ center = [11.0168, 76.9558], zoom = 13, markers = [], lines = [], fit, fitKey, onMapClick, height = 520, crosshair = false, children }) {
  const box = useRef(null);
  const [size, setSize] = useState({ w: 800, h: height });
  const [view, setView] = useState({ lat: center[0], lng: center[1], z: zoom });
  const drag = useRef(null);

  useLayoutEffect(() => {
    if (!box.current) return undefined;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(200, Math.floor(e.contentRect.width)), h: Math.max(200, Math.floor(e.contentRect.height)) }));
    ro.observe(box.current);
    return () => ro.disconnect();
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
  }, [size.w, size.h]);

  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const onWheel = (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top); };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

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
      tiles.push(<img key={`${view.z}/${tx}/${ty}`} className="osm-tile" alt="" draggable={false} loading="eager" decoding="async"
        src={TILE_URL.replace('{z}', view.z).replace('{x}', wx).replace('{y}', ty)} style={{ left: tx * TILE - left, top: ty * TILE - top }} />);
    }
  }

  return (
    <div ref={box} className={`osm ${crosshair ? 'pick' : ''}`} style={{ height }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onDoubleClick={(e) => { const r = box.current.getBoundingClientRect(); zoomAt(1, e.clientX - r.left, e.clientY - r.top); }}
      role="application" aria-label="Map">
      <div className="osm-tiles">{tiles}</div>
      <svg className="osm-lines" width={size.w} height={size.h} aria-hidden="true">
        {lines.map((l) => l.points?.length > 1 && (
          <polyline key={l.id} points={l.points.map(([a, b]) => px(a, b).join(',')).join(' ')} fill="none" stroke={l.color ?? '#2563eb'} strokeWidth={l.width ?? 4}
            strokeOpacity={l.opacity ?? 0.85} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={l.dash ?? undefined} />
        ))}
      </svg>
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
        <button type="button" onClick={() => zoomAt(1)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => zoomAt(-1)} aria-label="Zoom out">−</button>
      </div>
      {children}
      <div className="osm-ctl osm-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors</div>
    </div>
  );
}
