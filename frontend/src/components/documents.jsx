import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { confirm, toast } from './alerts.jsx';
import { DateInput } from './inputs.jsx';
import { fmtDate, fmtDateTime } from '../format.js';

/*
 * Student documents: one card per document type (Birth Certificate, Aadhaar Card, Previous School TC ...).
 * Each type has its own Upload / Replace, View, Edit details, Verify and Remove. PDF, JPG or PNG up to 5 MB;
 * large phone photos are shrunk in the browser first.
 */
const MAX = 5 * 1024 * 1024;

export const fmtSize = (b) => (b == null ? '' : b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** A photo of a document that is too large is scaled to 2000 px and saved as JPEG. */
async function prepareDocument(file) {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    if (file.size > MAX) throw new Error('The PDF is larger than 5 MB. Scan it at a lower resolution and try again.');
    return file;
  }
  if (!/^image\//.test(file.type)) throw new Error('Choose a PDF, JPG or PNG file.');
  if (/^image\/(jpeg|png)$/.test(file.type) && file.size <= MAX) return file;
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This file is not a valid image.')); i.src = url; });
  URL.revokeObjectURL(url);
  for (const side of [2000, 1600, 1200]) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    if (blob && blob.size <= MAX) return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  }
  throw new Error('The picture is too large even after shrinking. Use a smaller scan.');
}

/** Opens a stored document in a new tab (downloaded with the sign-in token). */
export async function openDocument(url, fileName) {
  const w = window.open('', '_blank');          // open now, so the pop-up blocker allows it
  try {
    const r = await api.get(url, { responseType: 'blob' });
    const obj = URL.createObjectURL(r.data);
    if (w) { w.location.href = obj; } else {
      const a = document.createElement('a'); a.href = obj; a.download = fileName || 'document'; a.click();
    }
    setTimeout(() => URL.revokeObjectURL(obj), 60000);
  } catch (e) {
    w?.close();
    toast(e.response?.status === 404 ? 'The file could not be found.' : errorText(e), 'error');
  }
}

function DocIcon({ doc }) {
  const kind = !doc.studentDocumentId ? 'none' : doc.contentType === 'application/pdf' ? 'pdf' : 'img';
  return (
    <span className={`doc-icon ${kind}`} aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {kind === 'img'
          ? <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 17l-5-5-8 8" /></>
          : <><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" /><path d="M14 3v5h5" />{kind === 'none' && <path d="M12 12v5M9.5 14.5h5" />}</>}
      </svg>
      {kind === 'pdf' && <b>PDF</b>}
    </span>
  );
}

const statusOf = (d) => (!d.studentDocumentId ? (d.isMandatory ? 'missing' : 'none') : d.isVerified ? 'verified' : 'pending');
const STATUS_TEXT = { verified: 'Verified', pending: 'Uploaded · not verified', missing: 'Required · not uploaded', none: 'Not uploaded' };

/** The upload / edit-details panel inside a card. */
function DocForm({ doc, onDone, onCancel, upload }) {
  const [v, setV] = useState({ documentNo: doc.documentNo ?? '', issuedDate: doc.issuedDate?.slice(0, 10) ?? '', remarks: doc.remarks ?? '' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [drag, setDrag] = useState(false);
  const ref = useRef(null);
  const aadhaar = /aadhaar|aadhar/i.test(doc.documentTypeName);

  async function pick(f) {
    if (!f) return;
    setErr('');
    try { setFile(await prepareDocument(f)); } catch (e) { setErr(e.message); }
  }

  async function save() {
    setErr('');
    if (!doc.studentDocumentId && !file) { setErr(`Choose the ${doc.documentTypeName} file.`); return; }
    const no = v.documentNo.trim();
    if (aadhaar && no && !/^\d{12}$/.test(no.replace(/\s/g, ''))) { setErr('Aadhaar number must be 12 digits.'); return; }
    if (v.issuedDate && v.issuedDate > new Date().toISOString().slice(0, 10)) { setErr('Issued date cannot be in the future.'); return; }
    setBusy(true);
    try {
      const form = new FormData();
      if (file) form.append('file', file);
      form.append('documentNo', aadhaar ? no.replace(/\s/g, '') : no);
      if (v.issuedDate) form.append('issuedDate', v.issuedDate);
      form.append('remarks', v.remarks.trim());
      const { data } = await upload(form);
      toast(data.message);
      onDone();
    } catch (e) { setErr(errorText(e)); } finally { setBusy(false); }
  }

  return (
    <div className="doc-form">
      <div className={`doc-drop ${drag ? 'drag' : ''} ${file ? 'has' : ''}`} role="button" tabIndex={0}
        onClick={() => ref.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ref.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}>
        {file ? <><b>{file.name}</b><span className="muted small">{fmtSize(file.size)} · click to change</span></>
          : <><b>{doc.studentDocumentId ? 'Choose a new file to replace it' : 'Choose file or drag it here'}</b><span className="muted small">PDF, JPG or PNG · up to 5 MB{doc.studentDocumentId ? ' · optional' : ''}</span></>}
        <input ref={ref} type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp,image/heic"
          onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
      <div className="doc-form-grid">
        {(doc.needsDocumentNo || v.documentNo) && (
          <label>{aadhaar ? 'Aadhaar number' : 'Document / certificate no'}
            <input maxLength={aadhaar ? 14 : 50} inputMode={aadhaar ? 'numeric' : undefined} value={v.documentNo}
              placeholder={aadhaar ? '12 digits' : ''} onChange={(e) => setV({ ...v, documentNo: e.target.value })} />
          </label>
        )}
        <label>Issued on<DateInput value={v.issuedDate} onChange={(e) => setV({ ...v, issuedDate: e.target.value })} /></label>
        <label className="wide">Remarks<input maxLength={500} value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} placeholder="e.g. original seen, photocopy kept" /></label>
      </div>
      {err && <div className="alert error small">{err}</div>}
      <div className="actions">
        <button type="button" className="btn primary small" disabled={busy} onClick={save}>{busy ? 'Saving…' : doc.studentDocumentId ? 'Save' : 'Upload'}</button>
        <button type="button" className="btn small" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/**
 * The document checklist of one student.
 *   studentId    staff view (Student Records / Student Documents)
 *   mine         the signed-in student's own documents (read-only)
 *   onChanged    called after an upload / verify / remove (to refresh a summary)
 */
export function DocumentChecklist({ studentId, mine = false, canEdit = false, onChanged }) {
  const [docs, setDocs] = useState(null);
  const [editing, setEditing] = useState(null);      // documentTypeId
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    api.get(mine ? '/my/documents' : `/student-documents/${studentId}`)
      .then((r) => setDocs(r.data)).catch((e) => { setDocs([]); setError(errorText(e)); });
  }, [mine, studentId]);
  useEffect(() => { setDocs(null); setEditing(null); load(); }, [load]);

  const done = () => { setEditing(null); load(); onChanged?.(); };
  const fileUrl = (d) => (mine ? `/my/documents/${d.studentDocumentId}/file` : `/student-documents/file/${d.studentDocumentId}`);

  async function act(d, action) {
    if (action === 'Remove' && !(await confirm({ title: `Remove ${d.documentTypeName}?`, text: `The uploaded file "${d.fileName}" will be deleted.`, confirmText: 'Remove', danger: true }))) return;
    setBusy(d.documentTypeId);
    try {
      const { data } = await api.post(`/student-documents/doc/${d.studentDocumentId}/status`, { action });
      toast(data.message);
      load(); onChanged?.();
    } catch (e) { toast(errorText(e), 'error'); } finally { setBusy(null); }
  }

  if (!docs) return <div className="muted small">Loading documents…</div>;
  const uploaded = docs.filter((d) => d.studentDocumentId).length;
  const verified = docs.filter((d) => d.isVerified).length;
  const missing = docs.filter((d) => d.isMandatory && !d.studentDocumentId);
  const pct = docs.length ? Math.round((uploaded / docs.length) * 100) : 0;

  return (
    <div className="doc-checklist">
      {error && <div className="alert error">{error}</div>}
      <div className="doc-summary">
        <div className="doc-progress" style={{ '--p': `${pct}%` }}><span>{uploaded}/{docs.length}</span></div>
        <div className="doc-summary-text">
          <b>{uploaded} of {docs.length} documents uploaded</b>
          <span className="muted small">{verified} verified{missing.length ? '' : ' · all required documents received'}</span>
        </div>
        <div className="spacer" />
        {missing.length > 0 && <div className="doc-missing">Required, not yet uploaded: {missing.map((d) => d.documentTypeName).join(', ')}</div>}
      </div>

      <div className="doc-grid">
        {docs.map((d) => {
          const st = statusOf(d);
          return (
            <div key={d.documentTypeId} className={`doc-card ${st} ${editing === d.documentTypeId ? 'open' : ''}`}>
              <div className="doc-head">
                <DocIcon doc={d} />
                <div className="doc-title">
                  <b>{d.documentTypeName}</b>
                  {d.isMandatory && <span className="tag">Required</span>}
                  <div className={`doc-status ${st}`}>{STATUS_TEXT[st]}</div>
                </div>
              </div>
              {d.studentDocumentId ? (
                <dl className="doc-meta">
                  {d.documentNo && <><dt>No</dt><dd>{d.documentNo}</dd></>}
                  {d.issuedDate && <><dt>Issued</dt><dd>{fmtDate(d.issuedDate)}</dd></>}
                  <dt>File</dt><dd title={d.fileName}>{d.fileName} · {fmtSize(d.sizeBytes)}</dd>
                  <dt>Uploaded</dt><dd>{fmtDateTime(d.uploadedDateTime)}{d.uploadedByName && ` by ${d.uploadedByName}`}</dd>
                  {d.isVerified && <><dt>Verified</dt><dd>{fmtDateTime(d.verifiedDateTime)}{d.verifiedByName && ` by ${d.verifiedByName}`}</dd></>}
                  {d.remarks && <><dt>Remarks</dt><dd>{d.remarks}</dd></>}
                </dl>
              ) : (
                <p className="muted small doc-desc">{d.description || 'Not uploaded yet.'}</p>
              )}

              {editing === d.documentTypeId ? (
                <DocForm doc={d} onDone={done} onCancel={() => setEditing(null)}
                  upload={(form) => api.put(`/student-documents/${studentId}/${d.documentTypeId}`, form, { headers: { 'Content-Type': 'multipart/form-data' } })} />
              ) : (
                <div className="doc-actions">
                  {d.studentDocumentId && <button type="button" className="btn small" onClick={() => openDocument(fileUrl(d), d.fileName)}>View</button>}
                  {canEdit && !mine && (d.studentDocumentId ? <>
                    <button type="button" className="btn small" onClick={() => setEditing(d.documentTypeId)}>Replace / edit</button>
                    <button type="button" className={`btn small ${d.isVerified ? '' : 'primary'}`} disabled={busy === d.documentTypeId}
                      onClick={() => act(d, d.isVerified ? 'Unverify' : 'Verify')}>{d.isVerified ? 'Unverify' : 'Verify'}</button>
                    <button type="button" className="btn small danger" disabled={busy === d.documentTypeId} onClick={() => act(d, 'Remove')}>Remove</button>
                  </> : <button type="button" className="btn small primary" onClick={() => setEditing(d.documentTypeId)}>Upload</button>)}
                </div>
              )}
            </div>
          );
        })}
        {docs.length === 0 && <div className="muted">No document types are set up. Add them in Document Type Master.</div>}
      </div>
    </div>
  );
}
