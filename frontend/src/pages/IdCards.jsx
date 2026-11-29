import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, toast, warn } from '../components/alerts.jsx';
import { useLookups } from '../components/MasterPage.jsx';
import Drawer from '../components/Drawer.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { SchoolLogo, useSchoolProfile } from '../components/schoolProfile.jsx';
import { CARD_FIELDS, FIELD_LABEL, buildIdCardsPdf, fieldValue } from '../components/idCardPdf.js';
import { downloadBytes } from '../components/letterPdf.js';

const SAMPLE = { studentId: 0, studentType: 'Hosteller', studentName: 'Adhira R', className: 'I', sectionName: 'A', rollNo: 1, admissionNo: 'ADM2026-0001', dob: '2020-02-17', bloodGroup: 'B+', fatherName: 'Ramesh K', motherName: 'Priya R', mobileNo: '98xxxxxx10', address: '12, Gandhi Street, Coimbatore', yearName: '2026-2027' };
const BLANK = { templateName: '', orientation: 'Portrait', primaryColor: '#1D4ED8', accentColor: '#F59E0B', titleText: 'STUDENT IDENTITY CARD', fields: 'class,rollNo,admissionNo,dob,bloodGroup,fatherName,mobile', validityText: 'Valid for 2026-2027', signatureLabel: 'Principal', printBack: true, backText: '', isDefault: false, isActive: true };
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
          <b className="idc-name">{s.studentName}</b><span className={`idc-type ${s.studentType === 'Hosteller' ? 'h' : 'd'}`}>{s.studentType === 'Hosteller' ? 'HOSTELLER' : 'DAY SCHOLAR'}</span>
          {fields.map((k) => { const v = fieldValue(s, k); return v ? <div key={k} className="idc-row"><span>{FIELD_LABEL[k] ?? k}</span><b>{v}</b></div> : null; })}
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
  const sample = students?.[0] ?? SAMPLE;
  const list = students ?? [];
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
  const fieldSet = new Set(String(form?.fields ?? '').split(',').filter(Boolean));
  const toggleField = (k) => { const n = new Set(fieldSet); if (n.has(k)) n.delete(k); else n.add(k); setF('fields', CARD_FIELDS.map(([x]) => x).filter((x) => n.has(x)).join(',')); };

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
              <div className="hw-quick">{CARD_FIELDS.map(([k, l]) => <button key={k} type="button" className={`chip ${fieldSet.has(k) ? 'on' : ''}`} onClick={() => toggleField(k)}>{fieldSet.has(k) ? '✓ ' : ''}{l}</button>)}</div>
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
