import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, toast, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import Drawer from '../components/Drawer.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { SchoolLogo, useSchoolProfile } from '../components/schoolProfile.jsx';
import { CARD_FIELDS, FIELD_LABEL, buildIdCardsPdf, fieldValue, rowFields } from '../components/idCardPdf.js';
import { downloadBytes } from '../components/letterPdf.js';
import { formatRollCode, useRollPattern } from '../components/rollCode.js';

const SAMPLE = { studentId: 0, studentType: 'Hosteller', studentName: 'Adhira R', className: 'I', sectionName: 'A', rollNo: 1, admissionNo: 'ADM2026-0001', dob: '2020-02-17', bloodGroup: 'B+', fatherName: 'Ramesh K', motherName: 'Priya R', mobileNo: '98xxxxxx10', fatherMobileNo: '98xxxxxx10', motherMobileNo: '97xxxxxx22', address: '12, Gandhi Street, Coimbatore', yearName: '2026-2027' };
const ALL_KEYS = CARD_FIELDS.map(([k]) => k);
const ICON = { class: '🏫', className: '🏫', section: '🔤', rollNo: '#️⃣', rollCode: '🏷️', admissionNo: '🆔', dob: '🎂', bloodGroup: '🩸', fatherName: '👨', motherName: '👩', fatherMobile: '📱', motherMobile: '📱', mobile: '📞', address: '🏠', year: '📅', studentType: '🛏️' };

/**
 * Choose and arrange the details on the card: drag a detail from "Available" onto "On the card" (or tap it), drag the chosen
 * ones to change their order, ✕ to take one off. ↑ / ↓ do the same for keyboards and touch screens. The order is the print order.
 */
function FieldArranger({ value, onChange }) {
  const chosen = String(value ?? '').split(',').map((x) => x.trim()).filter((x) => ALL_KEYS.includes(x));
  const free = ALL_KEYS.filter((k) => !chosen.includes(k));
  const [drag, setDrag] = useState(null);       // { key, from: 'free' | 'on' }
  const [over, setOver] = useState(null);       // index in chosen to drop before (chosen.length = end)
  const set = (list) => onChange(list.join(','));
  const placeAt = (key, at) => { const l = chosen.filter((k) => k !== key); l.splice(Math.min(at, l.length), 0, key); set(l); };
  const move = (i, d) => { const j = i + d; if (j < 0 || j >= chosen.length) return; const l = [...chosen]; [l[i], l[j]] = [l[j], l[i]]; set(l); };
  const start = (key, from) => (e) => { setDrag({ key, from }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', key); };
  const end = () => { setDrag(null); setOver(null); };
  const dropOn = (at) => (e) => { e.preventDefault(); const key = drag?.key ?? e.dataTransfer.getData('text/plain'); if (key) placeAt(key, at); end(); };
  const Chip = ({ k }) => <><span aria-hidden="true">{ICON[k]}</span>{CARD_FIELDS.find(([x]) => x === k)?.[1]}</>;
  return (
    <div className="fa">
      <div className="fa-col">
        <div className="fa-head">Available details <span className="muted small">drag across, or tap</span></div>
        <div className={`fa-list free ${drag?.from === 'on' ? 'target' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag?.from === 'on') set(chosen.filter((k) => k !== drag.key)); end(); }}>
          {free.map((k) => <button key={k} type="button" className="fa-item" draggable onDragStart={start(k, 'free')} onDragEnd={end} onClick={() => set([...chosen, k])} title="Add to the card"><Chip k={k} /><span className="fa-add">＋</span></button>)}
          {!free.length && <span className="muted small">All details are on the card.</span>}
        </div>
      </div>
      <div className="fa-col">
        <div className="fa-head">On the card <span className="muted small">in print order · {chosen.length}</span></div>
        <div className={`fa-list on ${drag ? 'target' : ''}`} onDragOver={(e) => { e.preventDefault(); if (over == null) setOver(chosen.length); }} onDrop={dropOn(over ?? chosen.length)}>
          {chosen.map((k, i) => (
            <div key={k} className={`fa-item on ${over === i && drag ? 'gap' : ''} ${drag?.key === k ? 'dragging' : ''}`} draggable onDragStart={start(k, 'on')} onDragEnd={end}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setOver(e.clientY < r.top + r.height / 2 ? i : i + 1); }} onDrop={(e) => { e.stopPropagation(); dropOn(over ?? i)(e); }}>
              <span className="fa-grip" aria-hidden="true">⋮⋮</span><span className="fa-n">{i + 1}</span><Chip k={k} />
              <span className="fa-acts">
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${FIELD_LABEL[k]} up`}>↑</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === chosen.length - 1} aria-label={`Move ${FIELD_LABEL[k]} down`}>↓</button>
                <button type="button" onClick={() => set(chosen.filter((x) => x !== k))} aria-label={`Remove ${FIELD_LABEL[k]}`}>✕</button>
              </span>
            </div>
          ))}
          {drag && over === chosen.length && <div className="fa-drop-end">Drop here</div>}
          {!chosen.length && <span className="muted small">Drag details here.</span>}
        </div>
      </div>
    </div>
  );
}
const BLANK = { templateName: '', orientation: 'Portrait', primaryColor: '#1D4ED8', accentColor: '#F59E0B', titleText: 'STUDENT IDENTITY CARD', fields: 'className,section,rollCode,dob,fatherName,fatherMobile,address', validityText: 'Valid for 2026-2027', signatureLabel: 'Principal', printBack: true, backText: '', isDefault: false, isActive: true };
const PRESETS = [['#1D4ED8', '#F59E0B'], ['#047857', '#FBBF24'], ['#7C3AED', '#F472B6'], ['#B91C1C', '#1F2937'], ['#0F766E', '#F97316'], ['#111827', '#EAB308']];

/** Crops a photo to the card's photo shape (46:54) and returns JPEG bytes. */
async function cropPhoto(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const ratio = 46 / 54; let sw = img.width; let sh = img.height;
    if (sw / sh > ratio) sw = sh * ratio; else sh = sw / ratio;
    const c = document.createElement('canvas'); c.width = 276; c.height = 324;
    c.getContext('2d').drawImage(img, (img.width - sw) / 2, (img.height - sh) / 3, sw, sh, 0, 0, c.width, c.height);
    const out = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.88));
    return { bytes: new Uint8Array(await out.arrayBuffer()), type: 'image/jpeg' };
  } finally { URL.revokeObjectURL(url); }
}

/** HTML preview of one card (front or back), matching the PDF layout. */
export function CardPreview({ t, s, school, side = 'front' }) {
  const fields = String(t.fields ?? '').split(',').filter(Boolean);
  const style = { '--p': t.primaryColor, '--a': t.accentColor };
  const cls = `idc ${t.orientation === 'Landscape' ? 'land' : 'port'}`;
  if (side === 'back') {
    return (
      <div className={`${cls} back`} style={style}>
        <div className="idc-bar" />
        <div className="idc-back">
          <span className="muted">If found, please return to:</span>
          <b className="idc-sch">{school.schoolName}</b>
          {school.address && <span>{school.address}</span>}
          {school.phone && <span>Phone: {school.phone}</span>}
          {String(t.backText ?? '').split(/\r?\n/).filter((l) => l.trim()).map((l, i) => <span key={i} className="idc-note">{l.replace(/^\s*[-*•]\s*/, '• ')}</span>)}
          <b className="idc-em">{[s.fatherName && `Parent: ${s.fatherName}`, s.mobileNo && `Mobile: ${s.mobileNo}`].filter(Boolean).join('   ')}</b>
        </div>
        <div className="idc-bar" />
      </div>
    );
  }
  return (
    <div className={cls} style={style}>
      <div className="idc-head">
        <SchoolLogo profile={school} name={school.schoolName} size={t.orientation === 'Landscape' ? 26 : 30} />
        <div><b>{String(school.schoolName ?? '').toUpperCase()}</b>{school.address && <small>{school.address}</small>}</div>
      </div>
      <div className="idc-body">
        <span className="idc-title">{t.titleText}</span>
        <div className="idc-photo">{s.studentId ? <AuthImg url={photoUrl('student', s.studentId, s.photoPath)} alt="" fallback={<span>{s.studentName?.[0]}</span>} /> : <span>{s.studentName?.[0]}</span>}</div>
        <div className="idc-info">
          <b className="idc-name">{s.studentName}</b>{fields.includes('studentType') && <span className={`idc-type ${s.studentType === 'Hosteller' ? 'h' : 'd'}`}>{s.studentType === 'Hosteller' ? 'HOSTELLER' : 'DAY SCHOLAR'}</span>}
          {rowFields(fields).map((k) => { const v = fieldValue(s, k); return v ? <div key={k} className="idc-row"><span>{FIELD_LABEL[k] ?? k}</span><b>{v}</b></div> : null; })}
        </div>
      </div>
      <div className="idc-foot"><span>{t.validityText}</span><b>{t.signatureLabel}</b></div>
    </div>
  );
}

/**
 * Student ID Cards: design templates (colours, layout, which details to print, back side) with a live preview, then
 * generate the cards of a whole class (or chosen students) as one print-ready PDF.
 */
export default function IdCards({ rights }) {
  const { session } = useAuth();
  const profile = useSchoolProfile();
  const school = { schoolName: session.school?.schoolName, ...(profile ?? {}) };
  const sections = useLookups(['class-sections'])['class-sections'] ?? [];
  const [templates, setTemplates] = useState(null);
  const [tid, setTid] = useState('');
  const [form, setForm] = useState(null);
  const [csa, setCsa] = useState('');
  const [students, setStudents] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');

  const loadT = useCallback(() => api.get('/data/ID_CARD').then((r) => {
    setTemplates(r.data);
    setTid((cur) => cur || String((r.data.find((x) => x.isDefault && x.isActive) ?? r.data[0])?.idCardTemplateId ?? ''));
  }).catch((e) => setError(errorText(e))), []);
  useEffect(() => { loadT(); }, [loadT]);
  useEffect(() => { if (!csa && sections.length) setCsa(String(sections[0].id)); }, [sections, csa]);
  useEffect(() => {
    if (!csa) return;
    setStudents(null);
    api.get(`/id-cards/${csa}`).then((r) => { setStudents(r.data); setPicked(new Set(r.data.map((s) => s.studentId))); }).catch((e) => setError(errorText(e)));
  }, [csa]);

  const t = (templates ?? []).find((x) => String(x.idCardTemplateId) === tid);
  const [rollPattern] = useRollPattern();
  const withCode = (s) => ({ ...s, rollCode: formatRollCode(rollPattern, s) });
  const sample = withCode(students?.[0] ?? SAMPLE);
  const list = (students ?? []).map(withCode);
  const canDesign = rights.canAdd || rights.canEdit;

  async function saveTemplate(e) {
    e.preventDefault();
    if ((form.templateName ?? '').trim().length < 2) { warn('Enter the template name.', 'Please check'); return; }
    if (!form.fields) { warn('Tick at least one detail to print.', 'Please check'); return; }
    try {
      const { data } = await api.post('/data/ID_CARD', { ...form, idCardTemplateId: form.idCardTemplateId ?? 0 });
      toast(data.message); setForm(null); await loadT();
    } catch (err) { warn(errorText(err), 'Could not save'); }
  }

  async function generate() {
    const chosen = list.filter((s) => picked.has(s.studentId));
    if (!t) { warn('Create or choose a template first.', 'No template'); return; }
    if (!chosen.length) { warn('Tick the students to print.', 'Nothing chosen'); return; }
    setError('');
    try {
      const photos = new Map();
      let n = 0;
      for (const s of chosen) {
        n += 1; setProgress(`Loading photos ${n} / ${chosen.length}…`);
        const url = photoUrl('student', s.studentId, s.photoPath);
        if (!url) continue;
        try { const r = await api.get(url, { responseType: 'blob' }); photos.set(s.studentId, await cropPhoto(r.data)); } catch { /* no photo: initials are printed */ }
      }
      setProgress('Creating the PDF…');
      const bytes = await buildIdCardsPdf({ template: t, students: chosen, photos, school });
      const name = sections.find((x) => String(x.id) === csa)?.name ?? 'class';
      downloadBytes(bytes, `ID-Cards-${name.replace(/\W+/g, '-')}.pdf`);
      toast(`${chosen.length} ID card${chosen.length > 1 ? 's' : ''} ready — ${photos.size} with photo.`);
    } catch (e) { warn(errorText(e), 'Could not create the PDF'); } finally { setProgress(''); }
  }

  const toggle = (id) => { const n = new Set(picked); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); };
  const noPhoto = list.filter((s) => !s.photoPath).length;
  const setF = (k, v) => setForm({ ...form, [k]: v });

  return (
    <div className="idp">
      <div className="page-head">
        <h2>Student ID Cards</h2>
        <div className="spacer" />
        {canDesign && <button type="button" className="btn" onClick={() => setForm({ ...BLANK })}>+ New template</button>}
      </div>
      <p className="muted small">Design the card once (colours, layout, which details to print, back side), then print a whole class at a time. Cards are standard CR80 size (85.6 × 54 mm), with cut marks on A4.</p>
      <Flash error={error} />

      <div className="idp-layout">
        <section className="card">
          <div className="lp-sec">Template</div>
          <div className="idp-tpls">
            {(templates ?? []).map((x) => (
              <button key={x.idCardTemplateId} type="button" className={`idp-tpl ${String(x.idCardTemplateId) === tid ? 'on' : ''} ${x.isActive ? '' : 'off'}`} onClick={() => setTid(String(x.idCardTemplateId))}>
                <span className="idp-sw" style={{ background: `linear-gradient(135deg, ${x.primaryColor} 60%, ${x.accentColor} 60%)` }} />
                <span><b>{x.templateName}</b><span className="muted small">{x.orientation}{x.printBack ? ' · front + back' : ''}{x.isDefault ? ' · default' : ''}</span></span>
              </button>
            ))}
            {templates?.length === 0 && <div className="muted small">No templates yet.</div>}
          </div>
          {t && canDesign && <button type="button" className="btn small" onClick={() => setForm({ ...t, validityText: t.validityText ?? '', signatureLabel: t.signatureLabel ?? '', backText: t.backText ?? '' })}>Edit “{t.templateName}”</button>}
          {t && (
            <div className="idp-preview">
              <div><span className="muted small">Front</span><CardPreview t={t} s={sample} school={school} /></div>
              {t.printBack && <div><span className="muted small">Back</span><CardPreview t={t} s={sample} school={school} side="back" /></div>}
            </div>
          )}
        </section>

        <section className="card">
          <div className="lp-sec">Generate cards</div>
          <div className="rn-gen-row">
            <label>Class-section<select value={csa} onChange={(e) => setCsa(e.target.value)}>{sections.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
            <div className="spacer" />
            <button type="button" className="btn primary" disabled={!!progress || !t || !picked.size} onClick={generate}>{progress || `Generate PDF (${picked.size})`}</button>
          </div>
          <div className="idp-sum small">
            <span><b>{list.length}</b> students</span><span><b>{picked.size}</b> chosen</span>
            <span className={noPhoto ? 'bad' : ''}><b>{noPhoto}</b> without photo</span>
            <button type="button" className="btn small link" onClick={() => setPicked(new Set(picked.size === list.length ? [] : list.map((s) => s.studentId)))}>{picked.size === list.length ? 'Clear all' : 'Select all'}</button>
          </div>
          <div className="idp-students">
            {list.map((s) => (
              <label key={s.studentId} className={`idp-stu ${picked.has(s.studentId) ? 'on' : ''}`}>
                <input type="checkbox" checked={picked.has(s.studentId)} onChange={() => toggle(s.studentId)} />
                <AuthImg url={photoUrl('student', s.studentId, s.photoPath)} alt="" className="idp-av" fallback={<span className="idp-av none">{s.studentName?.[0]}</span>} />
                <span><b>{s.studentName}</b><span className="muted small">{s.studentType ?? 'Day Scholar'} · Roll {s.rollNo ?? '—'} · {s.admissionNo}{!s.photoPath ? ' · no photo' : ''}</span></span>
              </label>
            ))}
            {students && list.length === 0 && <div className="muted">No students in this class-section.</div>}
            {!students && <div className="muted">Loading…</div>}
          </div>
          <p className="muted small">Print at 100% (actual size). For two-sided cards print double-sided, flip on long edge. Upload missing photos in Student Records.</p>
        </section>
      </div>

      {form && (
        <Drawer wide kicker="Student ID Cards" title={form.idCardTemplateId ? 'Edit template' : 'New ID card template'} onClose={() => setForm(null)} onSubmit={saveTemplate}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button><button className="btn primary">Save template</button></>}>
          <div className="idp-design">
            <div>
              <div className="form-grid drawer-grid">
                <label className="wide">Template name <span className="req">*</span><input maxLength={100} value={form.templateName} onChange={(e) => setF('templateName', e.target.value)} placeholder="e.g. Classic blue" /></label>
                <label>Layout<select value={form.orientation} onChange={(e) => setF('orientation', e.target.value)}><option>Portrait</option><option>Landscape</option></select></label>
                <label>Card title<input maxLength={60} value={form.titleText} onChange={(e) => setF('titleText', e.target.value)} /></label>
                <label>Main colour<input type="color" value={form.primaryColor} onChange={(e) => setF('primaryColor', e.target.value.toUpperCase())} /></label>
                <label>Accent colour<input type="color" value={form.accentColor} onChange={(e) => setF('accentColor', e.target.value.toUpperCase())} /></label>
              </div>
              <div className="idp-presets">{PRESETS.map(([p, a]) => <button key={p} type="button" className="idp-sw btn-sw" style={{ background: `linear-gradient(135deg, ${p} 60%, ${a} 60%)` }} aria-label={`Colours ${p} and ${a}`} onClick={() => setForm({ ...form, primaryColor: p, accentColor: a })} />)}</div>
              <div className="lp-sec">Details to print</div>
              <FieldArranger value={form.fields} onChange={(v) => setF('fields', v)} />
              <div className="form-grid drawer-grid">
                <label>Validity text<input maxLength={60} value={form.validityText} onChange={(e) => setF('validityText', e.target.value)} placeholder="Valid for 2026-2027" /></label>
                <label>Signature label<input maxLength={60} value={form.signatureLabel} onChange={(e) => setF('signatureLabel', e.target.value)} placeholder="Principal" /></label>
                <label className="ab-check wide"><input type="checkbox" checked={!!form.printBack} onChange={(e) => setF('printBack', e.target.checked)} /> Print a back side</label>
                {form.printBack && <label className="wide">Back side text (one line each)<textarea rows={4} maxLength={500} value={form.backText} onChange={(e) => setF('backText', e.target.value)} placeholder={'- This card must be carried every day.\n- Report loss to the school office.'} /></label>}
                <label className="ab-check"><input type="checkbox" checked={!!form.isDefault} onChange={(e) => setF('isDefault', e.target.checked)} /> Default template</label>
                <label className="ab-check"><input type="checkbox" checked={!!form.isActive} onChange={(e) => setF('isActive', e.target.checked)} /> Active</label>
              </div>
            </div>
            <div className="idp-live">
              <span className="muted small">Live preview</span>
              <CardPreview t={form} s={sample} school={school} />
              {form.printBack && <CardPreview t={form} s={sample} school={school} side="back" />}
            </div>
          </div>
        </Drawer>
      )}
    </div>
  );
}
