import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api, errorText } from '../api.js';
import { confirm, warn } from './alerts.jsx';

/*
 * Files attached to circulars and announcements (API: Controllers/NoticeFilesControllers.cs).
 *   noticeFilesFor(kind, idKey): { drawerExtra, afterSave, cardExtra } for a MasterPage config.
 *   <NoticeFileChips kind="announcement" id={…} />: the files of one notice, e.g. on a dashboard.
 * PDF and pictures open in a viewer; Word, Excel and the rest download.
 */

export const ACCEPT = '.pdf,.jpg,.jpeg,.png,.gif,.webp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv';
const EXTS = ACCEPT.split(',');
const MAX = 10 * 1024 * 1024;
const ICON = (name = '') => {
  const e = name.toLowerCase().split('.').pop();
  if (e === 'pdf') return ['📕', 'pdf'];
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(e)) return ['🖼️', 'img'];
  if (['doc', 'docx'].includes(e)) return ['📘', 'doc'];
  if (['xls', 'xlsx', 'csv'].includes(e)) return ['📗', 'xls'];
  if (['ppt', 'pptx'].includes(e)) return ['📙', 'ppt'];
  return ['📄', 'txt'];
};
export const fmtSize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/* ---- one shared list per kind, so every card does not ask the server ---- */
const store = new Map();   // kind -> { rows, listeners, loading }
function entry(kind) { if (!store.has(kind)) store.set(kind, { rows: null, listeners: new Set(), loading: false }); return store.get(kind); }
function load(kind) {
  const e = entry(kind); if (e.loading) return; e.loading = true;
  api.get(`/notice-files/${kind}`).then((r) => { e.rows = r.data; }).catch(() => { e.rows = e.rows ?? []; })
    .finally(() => { e.loading = false; e.listeners.forEach((l) => l()); });
}
export function reloadNoticeFiles(kind) { load(kind); }
function useFiles(kind) {
  const e = entry(kind);
  const rows = useSyncExternalStore((cb) => { e.listeners.add(cb); return () => e.listeners.delete(cb); }, () => e.rows);
  useEffect(() => { if (e.rows === null) load(kind); }, [kind, e]);
  return rows;
}

/** Opens a file: PDF / picture in the viewer, others download. */
async function openFile(f, setView) {
  try {
    const { data } = await api.get(`/notice-files/file/${f.noticeAttachmentId}`, { responseType: 'blob' });
    const url = URL.createObjectURL(data);
    if (/^(application\/pdf|image\/)/.test(f.contentType)) { setView({ url, name: f.fileName, pdf: f.contentType === 'application/pdf' }); return; }
    const a = document.createElement('a'); a.href = url; a.download = f.fileName; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  } catch (e) { warn(errorText(e), 'Could not open the file'); }
}

function Viewer({ view, onClose }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => { window.removeEventListener('keydown', k); URL.revokeObjectURL(view.url); }; }, [view, onClose]);
  return (
    <div className="jl-modal" role="dialog" aria-modal="true" aria-label={view.name} onClick={onClose}>
      <div className="jl-modal-box nf-view" onClick={(e) => e.stopPropagation()}>
        <div className="page-head"><b className="nf-vname">{view.name}</b><div className="spacer" /><a className="btn small" href={view.url} download={view.name}>⬇ Download</a><button type="button" className="btn small" onClick={onClose}>Close</button></div>
        {view.pdf ? <iframe title={view.name} src={view.url} /> : <div className="nf-img"><img src={view.url} alt={view.name} /></div>}
      </div>
    </div>
  );
}

/** The files of one circular / announcement as chips. */
export function NoticeFileChips({ kind, id, compact = false }) {
  const rows = useFiles(kind);
  const [view, setView] = useState(null);
  const files = (rows ?? []).filter((f) => f.noticeId === id);
  if (!files.length) return null;
  return (
    <div className={`nf-chips ${compact ? 'compact' : ''}`} onClick={(e) => e.stopPropagation()}>
      {files.map((f) => {
        const [ico, t] = ICON(f.fileName);
        return <button key={f.noticeAttachmentId} type="button" className={`nf-chip t-${t}`} title={`${f.fileName} · ${fmtSize(f.sizeBytes)} — open`} onClick={() => openFile(f, setView)}><span aria-hidden="true">{ico}</span><span className="nf-name">{f.fileName}</span></button>;
      })}
      {view && <Viewer view={view} onClose={() => setView(null)} />}
    </div>
  );
}

/** Drawer part: files already attached (remove) and files chosen now (uploaded when the record is saved). */
function FilesBox({ kind, idKey, row, isEdit, rights, pending }) {
  const rows = useFiles(kind);
  const [chosen, setChosen] = useState(() => [...pending.current]);
  const [view, setView] = useState(null);
  const [over, setOver] = useState(false);
  const input = useRef(null);
  const id = row[idKey];
  const attached = isEdit ? (rows ?? []).filter((f) => f.noticeId === id) : [];
  const canChange = isEdit ? rights.canEdit : rights.canAdd;
  const sync = (list) => { pending.current = list; setChosen(list); };
  function add(fileList) {
    const bad = []; const ok = [];
    [...fileList].forEach((file) => {
      const ext = `.${file.name.toLowerCase().split('.').pop()}`;
      if (!EXTS.includes(ext)) bad.push(`${file.name}: this file type is not allowed`);
      else if (file.size > MAX) bad.push(`${file.name}: larger than 10 MB`);
      else if (file.size === 0) bad.push(`${file.name}: the file is empty`);
      else ok.push(file);
    });
    const room = 10 - attached.length - chosen.length;
    if (ok.length > room) bad.push(`Up to 10 files can be attached; ${ok.length - Math.max(0, room)} left out.`);
    sync([...chosen, ...ok.slice(0, Math.max(0, room))]);
    if (bad.length) warn(bad.join('\n'), 'Some files were not added');
  }
  async function remove(f) {
    if (!(await confirm({ title: `Remove ${f.fileName}?`, text: 'Readers will no longer see this file.', confirmText: 'Remove', danger: true }))) return;
    try { await api.delete(`/notice-files/file/${f.noticeAttachmentId}`); load(kind); } catch (e) { warn(errorText(e), 'Could not remove'); }
  }
  return (
    <section className="drawer-sec nf-box" style={{ '--sec': '#2457c5' }}>
      <h4><span aria-hidden="true">📎</span>Attachments <small className="muted">PDF, pictures, Word, Excel, PowerPoint, TXT / CSV · up to 10 MB each</small></h4>
      {attached.length > 0 && (
        <ul className="nf-list">
          {attached.map((f) => {
            const [ico] = ICON(f.fileName);
            return (
              <li key={f.noticeAttachmentId}>
                <span aria-hidden="true">{ico}</span>
                <button type="button" className="linklike" onClick={() => openFile(f, setView)}>{f.fileName}</button>
                <span className="muted small">{fmtSize(f.sizeBytes)}</span>
                {rights.canEdit && <button type="button" className="icon-btn" title="Remove" onClick={() => remove(f)}>✕</button>}
              </li>
            );
          })}
        </ul>
      )}
      {chosen.length > 0 && (
        <ul className="nf-list new">
          {chosen.map((file, i) => (
            <li key={`${file.name}-${i}`}>
              <span aria-hidden="true">{ICON(file.name)[0]}</span><span className="nf-name">{file.name}</span><span className="muted small">{fmtSize(file.size)} · uploads when you save</span>
              <button type="button" className="icon-btn" title="Leave out" onClick={() => sync(chosen.filter((_, j) => j !== i))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {canChange ? (
        <div className={`nf-drop ${over ? 'over' : ''}`} role="button" tabIndex={0}
          onClick={() => input.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
          <span aria-hidden="true">⬆️</span><b>Drop files here or choose files</b><span className="muted small">You can attach several files</span>
          <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        </div>
      ) : attached.length === 0 && <p className="muted small">No files attached.</p>}
      {view && <Viewer view={view} onClose={() => setView(null)} />}
    </section>
  );
}

/** MasterPage extras for the Circular / Announcement screens. */
export function noticeFilesFor(kind, idKey) {
  return {
    drawerExtra: (props) => <FilesBox kind={kind} idKey={idKey} {...props} />,
    cardExtra: ({ row }) => <NoticeFileChips kind={kind} id={row[idKey]} />,
    afterSave: async ({ id, pending }) => {
      if (!id) throw new Error('The record was saved, but the files could not be attached. Open it and add them again.');
      const failed = [];
      for (const file of pending) {
        const form = new FormData(); form.append('file', file);
        try { await api.post(`/notice-files/${kind}/${id}`, form, { headers: { 'Content-Type': 'multipart/form-data' } }); }
        catch (e) { failed.push(errorText(e)); }
      }
      load(kind);
      if (failed.length) throw new Error(failed.join('\n'));
    },
  };
}
