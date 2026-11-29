import { useEffect, useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { confirm, toast } from './alerts.jsx';

/*
 * Student / staff photos. The files are served by the API to signed-in users only, so an <img src> cannot load them
 * directly: AuthImg downloads the picture with the sign-in token and shows it from memory.
 */
const cache = new Map();          // url -> Promise<objectURL | null>

function load(url) {
  if (!cache.has(url)) {
    cache.set(url, api.get(url, { responseType: 'blob' })
      .then((r) => URL.createObjectURL(r.data))
      .catch(() => { cache.delete(url); return null; }));
  }
  return cache.get(url);
}

/** URL of a person's photo; the stored path (which changes on every upload) busts the cache. */
export const photoUrl = (kind, id, photoPath) => (photoPath && id ? `/photos/${kind}/${id}?v=${encodeURIComponent(photoPath)}` : null);

/** An image from the API, or `fallback` while loading / when there is none. */
export function AuthImg({ url, alt = '', className = '', style, fallback = null }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    setSrc(null);
    if (url) load(url).then((s) => { if (live) setSrc(s); });
    return () => { live = false; };
  }, [url]);
  return src ? <img src={src} alt={alt} className={className} style={style} /> : fallback;
}

const MIN = 30 * 1024;
const MAX = 2 * 1024 * 1024;

const toBlob = (canvas, type, q) => new Promise((res) => canvas.toBlob(res, type, q));
const readImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file is not a valid image.')); };
  img.src = url;
});

/**
 * Makes a photo fit the school's rule (JPG / PNG, 30 KB - 2 MB): large pictures are scaled to 800 px on the
 * longer side; tiny ones are saved at a higher quality. Returns a File ready to upload.
 */
export async function preparePhoto(file) {
  if (!/^image\//.test(file.type)) throw new Error('Choose a photo (JPG or PNG).');
  if (/^image\/(jpeg|png)$/.test(file.type) && file.size >= MIN && file.size <= MAX) {
    const img = await readImage(file);
    if (Math.max(img.width, img.height) <= 1600) return file;          // already fine
  }
  const img = await readImage(file);
  for (const side of [800, 1000, 1200]) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';                     // transparent PNGs become white, not black, as JPEG
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const [type, q] of [['image/jpeg', 0.88], ['image/jpeg', 0.96], ['image/png', undefined]]) {
      const blob = await toBlob(canvas, type, q);
      if (blob && blob.size >= MIN && blob.size <= MAX) {
        return new File([blob], file.name.replace(/\.\w+$/, '') + (type === 'image/png' ? '.png' : '.jpg'), { type });
      }
      if (blob && blob.size > MAX) break;      // too big at this size: try JPEG at a smaller size is not possible here
    }
    if (scale === 1) break;                    // the picture is smaller than the target already
  }
  throw new Error('The photo is too small. Use a clearer picture (at least 30 KB).');
}

/**
 * Photo panel with Upload / Change / Remove. kind: 'student' | 'staff'.
 * onChange(newPhotoPath | null) after a successful upload or removal.
 */
export function PhotoBox({ kind, id, photoPath, name = '', canEdit, onChange, size = 120 }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const url = photoUrl(kind, id, photoPath);
  const initials = name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

  async function upload(file) {
    if (!file) return;
    setBusy(true);
    try {
      const ready = await preparePhoto(file);
      const form = new FormData();
      form.append('file', ready);
      const { data } = await api.put(`/photos/${kind}/${id}`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
      toast(data.message);
      onChange?.(data.photoPath);
    } catch (e) {
      toast(e.response ? errorText(e) : e.message, 'error');
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!(await confirm({ title: 'Remove the photo?', text: `${name}'s photo will be deleted.`, confirmText: 'Remove', danger: true }))) return;
    setBusy(true);
    try {
      const { data } = await api.delete(`/photos/${kind}/${id}`);
      toast(data.message);
      onChange?.(null);
    } catch (e) { toast(errorText(e), 'error'); } finally { setBusy(false); }
  }

  return (
    <div className={`photo-box ${drag ? 'drag' : ''}`} style={{ '--ps': `${size}px` }}
      onDragOver={(e) => { if (canEdit) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); if (canEdit) upload(e.dataTransfer.files?.[0]); }}>
      <div className="photo-frame">
        <AuthImg url={url} alt={name} fallback={<span className="photo-initials">{initials}</span>} />
        {busy && <span className="photo-busy"><span className="spinner" /></span>}
      </div>
      {canEdit && (
        <div className="photo-actions">
          <button type="button" className="btn small" disabled={busy} onClick={() => fileRef.current?.click()}>{photoPath ? 'Change photo' : 'Upload photo'}</button>
          {photoPath && <button type="button" className="btn small danger" disabled={busy} onClick={remove}>Remove</button>}
          <span className="muted small">JPG / PNG · 30 KB – 2 MB · drag a file here</span>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden
            onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      )}
    </div>
  );
}
