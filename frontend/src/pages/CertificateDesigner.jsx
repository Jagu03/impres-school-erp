import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, ask, saved, warn } from '../components/alerts.jsx';
import { DateInput } from '../components/inputs.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { EditBtn } from '../components/ui.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { downloadBytes } from '../components/letterPdf.js';
import { BLOCKS, DEFAULT_DESIGN, PAGE, buildDesignedCertificatePdf, fillText, isScript, withDefaults } from '../components/designCertPdf.js';
import { FONTS, PAPERS, fontCss, paperLabel } from '../components/pdfFonts.js';
import { fmtDate, isoDate } from '../format.js';

/*
 * Certificate Designer (backend: Controllers/CertificateDesignerControllers.cs, database/School/30_CertificateDesigner.sql).
 * Formats: the school designs its own certificates for students or staff. Drag fields such as [Student Name] or [Class]
 * into the title and text (or tap to insert), arrange the blocks, and choose the page, border, colours, font, sizes and
 * signatures; the page preview updates as you type. Issue: pick a format and a person; the fields are filled from their
 * record and the certificate gets a number. Register: every certificate issued, reprinted as it was or cancelled.
 * The built-in Bonafide / Conduct / Study certificates stay on the Certificates screen.
 */

const STARTERS = [
  { key: 'bonafide', icon: '📃', templateName: 'Bonafide certificate', appliesTo: 'Student', noPrefix: 'BC', title: 'Bonafide Certificate',
    body: 'This is to certify that {{StudentName}}, {{SonDaughter}} of {{ParentName}}, bearing Admission No. {{AdmissionNo}}, is a bonafide student of {{SchoolName}}, studying in {{ClassSection}} during the academic year {{AcademicYear}}.\n\n{{HisHer}} date of birth as per our records is {{Dob}} ({{DobInWords}}).\n\nThis certificate is issued on request for the purpose of {{Purpose}}.',
    design: {} },
  { key: 'study', icon: '📖', templateName: 'Study certificate', appliesTo: 'Student', noPrefix: 'STC', title: 'Study Certificate',
    body: 'This is to certify that {{StudentName}} (Admission No. {{AdmissionNo}}, Roll No. {{RollNo}}) is studying in {{ClassName}}, Section {{Section}} of this school during the academic year {{AcademicYear}}.\n\nThis certificate is issued for the purpose of {{Purpose}}.',
    design: { border: 'single', titleStyle: 'plain', font: 'sans', accent: '#0d9488' } },
  { key: 'merit', icon: '🏅', templateName: 'Certificate of merit', appliesTo: 'Student', noPrefix: 'MC', title: 'Certificate of Merit',
    body: 'This certificate is proudly presented to {{StudentName}} of {{ClassSection}} for outstanding performance in {{Purpose}} during the academic year {{AcademicYear}}.\n\nWe congratulate {{himHer}} and wish {{himHer}} continued success.',
    design: { orientation: 'landscape', border: 'classic', titleStyle: 'ribbon', accent: '#b45309', align: 'center', titleSize: 28, bodySize: 15, numberDateHidden: true, subtitle: '', signatures: ['Class Teacher', 'Principal'], seal: false, hidden: ['numberDate', 'subtitle'] } },
  { key: 'experience', icon: '💼', templateName: 'Experience certificate', appliesTo: 'Staff', noPrefix: 'EXP', title: 'Experience Certificate',
    body: 'This is to certify that {{MrMs}} {{StaffName}} (Staff Code {{StaffCode}}) worked in {{SchoolName}} as {{Designation}} in the {{Department}} department from {{DateOfJoining}} to {{RelievingDate}}, a period of {{ServicePeriod}}.\n\nDuring this period {{hisHer}} work and conduct were good. We wish {{himHer}} success in all {{hisHer}} future endeavours.',
    design: { accent: '#7c3aed' } },
  { key: 'service', icon: '🗂️', templateName: 'Service certificate', appliesTo: 'Staff', noPrefix: 'SRV', title: 'Service Certificate',
    body: 'This is to certify that {{MrMs}} {{StaffName}} (Staff Code {{StaffCode}}) is working in {{SchoolName}} as {{Designation}} since {{DateOfJoining}} ({{ServicePeriod}}).\n\nThis certificate is issued on request for the purpose of {{Purpose}}.',
    design: { border: 'single', accent: '#2563eb', font: 'sans' } },
  { key: 'blank', icon: '✨', templateName: '', appliesTo: 'Student', noPrefix: '', title: 'Certificate', body: 'This is to certify that {{StudentName}} ', design: {} },
];
const BORDERS = [['none', 'None'], ['single', 'Single'], ['double', 'Double'], ['classic', 'Classic']];
const TITLES = [['plain', 'Plain'], ['underline', 'Underlined'], ['ribbon', 'Ribbon']];
const SWATCHES = ['#1d4ed8', '#0d9488', '#7c3aed', '#b45309', '#be123c', '#15803d', '#0f172a'];
const TOKEN = /\{\{\s*(\w+)\s*\}\}/g;
const parseDesign = (s) => { try { return withDefaults(typeof s === 'string' ? JSON.parse(s) : s); } catch { return withDefaults(null); } };

/** Text with **bold**, highlighted values (\u0001…\u0002) and {{unfilled}} tokens, as React nodes. */
function Rich({ text }) {
  const out = []; let bold = false; let hi = false; let k = 0;
  String(text).split(/(\*\*|\u0001|\u0002|\{\{\s*\w+\s*\}\})/).forEach((p) => {
    if (p === '**') { bold = !bold; return; }
    if (p === '\u0001') { hi = true; return; }
    if (p === '\u0002') { hi = false; return; }
    if (!p) return;
    if (/^\{\{/.test(p)) { out.push(<span key={k++} className="cd-tok">{p.replace(/[{}\s]/g, '')}</span>); return; }
    let n = p; if (bold) n = <b>{n}</b>; if (hi) n = <span className="cd-val">{n}</span>;
    out.push(<span key={k++}>{n}</span>);
  });
  return out;
}

/** The certificate page in HTML, laid out like the PDF and scaled to the width available. */
export function CertPreview({ cert, design, letterhead, values, highlight = true }) {
  const d = withDefaults(design);
  const [W, H] = PAGE[d.orientation] ?? PAGE.portrait;
  const box = useRef(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = box.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setScale(Math.min(1.2, el.clientWidth / W)));
    ro.observe(el); return () => ro.disconnect();
  }, [W]);
  const fill = (t) => (values ? fillText(t, values, { mark: (v, key) => (highlight ? `\u0001${d.boldValues && !/^(he|his|him)/i.test(key) ? `**${v}**` : v}\u0002` : d.boldValues ? `**${v}**` : v) }) : t);
  const on = (b) => !d.hidden.includes(b);
  const slots = [...(d.seal ? ['__seal'] : []), ...d.signatures];
  return (
    <div className="cd-scale" ref={box} style={{ height: H * scale }}>
      <div className={`cd-page b-${d.border} f-${d.font}`} style={{ width: W, height: H, transform: `scale(${scale})`, '--acc': d.accent, fontFamily: fontCss(d.font) }}>
        <span className="cd-paper">{paperLabel(d.paper)}</span>
        {d.border === 'classic' && <><i className="cd-c tl" /><i className="cd-c tr" /><i className="cd-c bl" /><i className="cd-c br" /></>}
        {d.watermark && letterhead?.schoolName && <div className="cd-wm" style={{ transform: `translate(-50%,-50%) rotate(${-(Math.atan2(H, W) * 180) / Math.PI}deg)` }}>{String(letterhead.schoolName).toUpperCase()}</div>}
        <div className="cd-flow">
          {d.blocks.filter(on).map((b) => {
            if (b === 'letterhead') return (
              <div key={b} className="cd-lh">
                {letterhead?.logoData && <img src={letterhead.logoData} alt="" />}
                <b style={{ fontFamily: fontCss(d.font) }}>{String(letterhead?.schoolName ?? 'School name').toUpperCase()}</b>
                {letterhead?.address && <span>{letterhead.address}</span>}
                {(letterhead?.phone || letterhead?.email) && <span>{[letterhead.phone, letterhead.email].filter(Boolean).join('  |  ')}</span>}
              </div>);
            if (b === 'numberDate') return <div key={b} className="cd-nd"><span>No: {cert.certificateNo ?? '—'}</span><span>Date: {fmtDate(cert.issueDate)}</span></div>;
            if (b === 'title') {
              const tk = d.titleFont || d.font; const script = isScript(tk);
              return <div key={b} className={`cd-title t-${d.titleStyle} ${script ? 'script' : ''}`} style={{ fontSize: d.titleSize * (script ? 1.35 : 1), fontFamily: fontCss(tk) }}><span><Rich text={fill(script ? String(cert.title ?? '') : String(cert.title ?? '').toUpperCase())} /></span></div>;
            }
            if (b === 'subtitle') return d.subtitle?.trim() ? <div key={b} className="cd-sub">{d.subtitle}</div> : null;
            if (b === 'body') return (
              <div key={b} className="cd-body" style={{ fontSize: d.bodySize, lineHeight: d.lineGap, textAlign: d.align }}>
                {String(cert.body ?? '').split(/\r?\n/).map((p, i) => (p.trim() ? <p key={i}><Rich text={fill(p.trim())} /></p> : <p key={i} className="cd-gap" />))}
              </div>);
            return null;
          })}
        </div>
        {on('signatures') && slots.length > 0 && (
          <div className="cd-sigs" style={{ bottom: on('footer') && d.footer?.trim() ? 68 : 50 }}>
            {slots.map((s, i) => <div key={i} className="cd-sig">{s === '__seal' ? <><i className="cd-seal" /><span className="muted">School seal</span></> : <><i className="cd-line" /><b>{s}</b></>}</div>)}
          </div>
        )}
        {on('footer') && d.footer?.trim() && <div className="cd-foot">{d.footer}</div>}
      </div>
    </div>
  );
}

/** Field chips: drag into the title or text, or tap to insert where the cursor is. */
function FieldPalette({ fields, onInsert }) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const m = new Map();
    fields.filter((f) => !q || `${f.label} ${f.key}`.toLowerCase().includes(q.toLowerCase())).forEach((f) => { if (!m.has(f.group)) m.set(f.group, []); m.get(f.group).push(f); });
    return [...m.entries()];
  }, [fields, q]);
  return (
    <aside className="card cd-palette">
      <h4>🧩 Fields</h4>
      <p className="muted small">Drag a field into the title or text, or tap it to insert at the cursor.</p>
      <input className="search" placeholder="Find a field…" value={q} onChange={(e) => setQ(e.target.value)}
        onDragOver={(e) => { e.dataTransfer.dropEffect = 'none'; e.preventDefault(); }} onDrop={(e) => e.preventDefault()} />
      {groups.map(([g, list]) => (
        <div key={g} className="cd-group">
          <span className="cd-gname">{g}</span>
          <div className="cd-chips">
            {list.map((f) => (
              <button key={f.key} type="button" className="cd-chip" draggable title={`{{${f.key}}} — e.g. ${f.sample || '(blank)'}`}
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', `{{${f.key}}}`); e.dataTransfer.effectAllowed = 'copy'; }}
                onClick={() => onInsert(`{{${f.key}}}`)}>{f.label}</button>
            ))}
          </div>
        </div>
      ))}
    </aside>
  );
}

/** Block order: drag to reorder, eye to show or hide. */
function BlockOrder({ design, set }) {
  const [drag, setDrag] = useState(null);
  const move = (from, to) => { if (to < 0 || to >= design.blocks.length || from === to) return; const b = [...design.blocks]; const [x] = b.splice(from, 1); b.splice(to, 0, x); set({ blocks: b }); };
  return (
    <ol className="cd-blocks">
      {design.blocks.map((b, i) => {
        const hidden = design.hidden.includes(b);
        return (
          <li key={b} draggable className={`${hidden ? 'off' : ''} ${drag === i ? 'drag' : ''}`}
            onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag != null) move(drag, i); setDrag(null); }} onDragEnd={() => setDrag(null)}>
            <span className="cd-grip" aria-hidden="true">⋮⋮</span><span className="cd-bname">{BLOCKS[b]}</span>
            <button type="button" className="icon-btn" title="Up" onClick={() => move(i, i - 1)} disabled={i === 0}>↑</button>
            <button type="button" className="icon-btn" title="Down" onClick={() => move(i, i + 1)} disabled={i === design.blocks.length - 1}>↓</button>
            <button type="button" className="icon-btn" title={hidden ? 'Show' : 'Hide'} aria-pressed={!hidden}
              onClick={() => set({ hidden: hidden ? design.hidden.filter((x) => x !== b) : [...design.hidden, b] })}>{hidden ? '🚫' : '👁️'}</button>
          </li>
        );
      })}
    </ol>
  );
}

/** Person search for students or staff. */
function PersonPick({ appliesTo, value, onPick }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setRows([]); return undefined; }
    let live = true;
    const t = setTimeout(() => api.get('/certificate-designer/people', { params: { appliesTo, q } }).then((r) => live && setRows(r.data)).catch(() => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, appliesTo]);
  if (value) return <div className="cf-picked"><b>{value.personName}</b><span className="muted small">{value.personInfo}</span><button type="button" className="btn small" onClick={() => onPick(null)}>Change</button></div>;
  return (
    <div><input value={q} placeholder={appliesTo === 'Staff' ? 'Staff name, code or designation…' : 'Student name, admission number or class…'} aria-label="Find the person" onChange={(e) => setQ(e.target.value)} />
      <div className="cf-list">{rows.map((s) => <button key={s.personId} type="button" onClick={() => { onPick(s); setQ(''); }}><b>{s.personName}</b><span className="muted small">{s.personInfo}</span></button>)}
        {q.trim().length >= 2 && rows.length === 0 && <span className="muted small">No one found.</span>}</div></div>
  );
}

const sampleValues = (fields) => Object.fromEntries(fields.map((f) => [f.key, f.sample]));

function Editor({ tpl, catalog, letterhead, canSave, onBack, onSaved }) {
  const [f, setF] = useState(() => ({ ...tpl, design: parseDesign(tpl.designJson ?? tpl.design) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [person, setPerson] = useState(null);
  const [real, setReal] = useState(null);
  const refs = { title: useRef(null), body: useRef(null) };
  const last = useRef('body');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const setD = (p) => setF((x) => ({ ...x, design: { ...x.design, ...p } }));
  const fields = useMemo(() => [...(f.appliesTo === 'Staff' ? catalog.staff : catalog.student), ...catalog.common], [catalog, f.appliesTo]);
  const known = useMemo(() => new Set(fields.map((x) => x.key.toLowerCase())), [fields]);
  const unknown = useMemo(() => [...new Set([...`${f.title} ${f.body}`.matchAll(TOKEN)].map((m) => m[1]).filter((k) => !known.has(k.toLowerCase())))], [f.title, f.body, known]);
  const locked = (tpl.issuedCount ?? 0) > 0;
  useEffect(() => { setPerson(null); setReal(null); }, [f.appliesTo]);
  useEffect(() => {
    if (!person) { setReal(null); return; }
    api.get('/certificate-designer/values', { params: { appliesTo: f.appliesTo, personId: person.personId } }).then((r) => setReal({ ...r.data, Purpose: r.data.Purpose || 'the stated purpose', CertificateNo: `${f.noPrefix || 'XX'}/${new Date().getFullYear()}/0001` })).catch((e) => setError(errorText(e)));
  }, [person, f.appliesTo, f.noPrefix]);
  const values = real ?? { ...sampleValues(fields), CertificateNo: `${f.noPrefix || 'XX'}/${new Date().getFullYear()}/0001` };

  function insert(token, at = null) {
    const key = last.current; const el = refs[key].current;
    const v = f[key] ?? ''; const s = at ?? el?.selectionStart ?? v.length; const e = at ?? el?.selectionEnd ?? v.length;
    put({ [key]: v.slice(0, s) + token + v.slice(e) });
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(s + token.length, s + token.length); } });
  }
  async function save() {
    const errs = [];
    if (f.templateName.trim().length < 3) errs.push('Give the format a name.');
    if (f.title.trim().length < 3) errs.push('Write the title.');
    if (f.body.trim().length < 20) errs.push('Write the certificate text (at least 20 letters).');
    if (!/^[A-Za-z][A-Za-z0-9-]{0,7}$/.test(f.noPrefix.trim())) errs.push('The number prefix: 1-8 letters or digits starting with a letter, e.g. BC.');
    if (unknown.length) errs.push(`Remove fields that are not available: ${unknown.map((k) => `{{${k}}}`).join(', ')}.`);
    if (errs.length) { setError(errs.join(' ')); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/certificate-designer/templates', { templateId: f.templateId ?? 0, templateName: f.templateName, appliesTo: f.appliesTo, title: f.title, body: f.body, design: f.design, noPrefix: f.noPrefix, isActive: f.isActive !== false });
      saved(data.message); onSaved(data.templateId);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  async function samplePdf() {
    try {
      const v = values;
      const bytes = await buildDesignedCertificatePdf({ cert: { title: fillText(f.title, v), body: fillText(f.body, v, { bold: f.design.boldValues }), design: f.design, certificateNo: v.CertificateNo, issueDate: isoDate(), personName: 'sample' }, letterhead });
      downloadBytes(bytes, `${(f.templateName || 'certificate').replace(/\W+/g, '-')}-sample.pdf`);
    } catch (e) { warn(errorText(e), 'Could not create the PDF'); }
  }
  // a dropped field goes where it is dropped (or at the cursor when the browser cannot tell)
  const dropProps = (key) => ({
    onFocus: () => { last.current = key; },
    onDragOver: (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; e.currentTarget.classList.add('cd-over'); },
    onDragLeave: (e) => e.currentTarget.classList.remove('cd-over'),
    onDrop: (e) => {
      e.currentTarget.classList.remove('cd-over');
      const t = e.dataTransfer.getData('text/plain');
      if (!/^\{\{\w+\}\}$/.test(t)) return;
      e.preventDefault();
      last.current = key;
      const cp = document.caretPositionFromPoint?.(e.clientX, e.clientY);
      insert(t, cp && cp.offsetNode === e.currentTarget ? cp.offset : null);
    },
  });
  const d = f.design;

  return (
    <div className="cd-editor">
      <div className="page-head">
        <button type="button" className="btn" onClick={onBack}>← Formats</button>
        <h3 style={{ margin: 0 }}>{f.templateId ? `Edit: ${tpl.templateName}` : 'New certificate format'}</h3>
        <div className="spacer" />
        <button type="button" className="btn" onClick={samplePdf}>⬇ Sample PDF</button>
        {canSave && <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : '💾 Save format'}</button>}
      </div>
      <Flash error={error} />
      <div className="cd-grid">
        <FieldPalette fields={fields} onInsert={insert} />
        <section className="cd-center">
          <div className="card cd-content">
            <div className="form-grid">
              <label>Format name *<input maxLength={80} value={f.templateName} onChange={(e) => put({ templateName: e.target.value })} placeholder="e.g. Bonafide certificate" /></label>
              <label>For
                <div className="segmented">
                  {['Student', 'Staff'].map((a) => <button key={a} type="button" disabled={locked} className={f.appliesTo === a ? 'on' : ''} onClick={() => put({ appliesTo: a })}>{a === 'Student' ? '🎓 Students' : '👩‍🏫 Staff'}</button>)}
                </div>
              </label>
              <label>Number prefix *<input maxLength={8} disabled={locked} value={f.noPrefix} onChange={(e) => put({ noPrefix: e.target.value.toUpperCase() })} placeholder="BC" />
                <small className="muted">Numbers: {(f.noPrefix || 'BC')}/{new Date().getFullYear()}/0001{locked ? ' · fixed: certificates were issued' : ''}</small></label>
              <label className="check"><input type="checkbox" checked={f.isActive !== false} onChange={(e) => put({ isActive: e.target.checked })} /> Active (can be issued)</label>
            </div>
            <label className="cd-field">Title *<input ref={refs.title} maxLength={120} value={f.title} onChange={(e) => put({ title: e.target.value })} {...dropProps('title')} /></label>
            <label className="cd-field">Certificate text * <small className="muted">— drop fields here; **word** prints in bold; a blank line starts a new paragraph</small>
              <textarea ref={refs.body} rows={7} maxLength={4000} value={f.body} onChange={(e) => put({ body: e.target.value })} {...dropProps('body')} />
            </label>
            {unknown.length > 0 && <div className="alert error">Not available for {f.appliesTo.toLowerCase()} certificates: {unknown.map((k) => `{{${k}}}`).join(', ')}</div>}
          </div>
          <div className="card cd-prevcard">
            <div className="cd-prevhead">
              <b>Live preview</b>
              <span className="muted small">{real ? `with ${person.personName}'s details` : 'with sample details'}</span>
              <div className="spacer" />
              <div className="cd-prevwho"><PersonPick appliesTo={f.appliesTo} value={person} onPick={setPerson} /></div>
            </div>
            <CertPreview cert={{ title: f.title, body: f.body, certificateNo: values.CertificateNo, issueDate: isoDate() }} design={d} letterhead={letterhead} values={values} />
            <p className="muted small">Highlighted words come from the record. Grey chips are fields with no value.</p>
          </div>
        </section>
        <aside className="card cd-design">
          <h4>🎨 Design</h4>
          <div className="cd-opt"><span>Page</span><div className="segmented">{[['portrait', '▯ Portrait'], ['landscape', '▭ Landscape']].map(([k, l]) => <button key={k} type="button" className={d.orientation === k ? 'on' : ''} onClick={() => setD({ orientation: k })}>{l}</button>)}</div></div>
          <div className="cd-opt"><span>Border</span><div className="cd-pills">{BORDERS.map(([k, l]) => <button key={k} type="button" className={`cd-pill bd-${k} ${d.border === k ? 'on' : ''}`} onClick={() => setD({ border: k })}><i />{l}</button>)}</div></div>
          <div className="cd-opt"><span>Colour</span><div className="cd-sw">{SWATCHES.map((c) => <button key={c} type="button" aria-label={c} className={d.accent === c ? 'on' : ''} style={{ background: c }} onClick={() => setD({ accent: c })} />)}<input type="color" value={d.accent} onChange={(e) => setD({ accent: e.target.value })} aria-label="Other colour" /></div></div>
          <div className="cd-opt"><span>Paper size</span><div className="segmented">{PAPERS.map(([k, l, mm]) => <button key={k} type="button" title={mm} className={(d.paper || 'A4') === k ? 'on' : ''} onClick={() => setD({ paper: k })}>{l}</button>)}</div><small className="muted">{paperLabel(d.paper)}</small></div>
          <label className="cd-field">Font name
            <select value={d.font} onChange={(e) => setD({ font: e.target.value })} style={{ fontFamily: fontCss(d.font) }}>
              {FONTS.filter((x) => !x.script).map((x) => <option key={x.key} value={x.key} style={{ fontFamily: x.css }}>{x.name}</option>)}
            </select></label>
          <label className="cd-field">Title font
            <select value={d.titleFont || ''} onChange={(e) => setD({ titleFont: e.target.value })} style={{ fontFamily: fontCss(d.titleFont || d.font) }}>
              <option value="">Same as the text</option>
              {FONTS.map((x) => <option key={x.key} value={x.key} style={{ fontFamily: x.css }}>{x.name}</option>)}
            </select></label>
          <div className="cd-opt"><span>Title style</span><div className="segmented">{TITLES.map(([k, l]) => <button key={k} type="button" className={d.titleStyle === k ? 'on' : ''} onClick={() => setD({ titleStyle: k })}>{l}</button>)}</div></div>
          <label className="cd-range">Title size <b>{d.titleSize}</b><input type="range" min={16} max={34} value={d.titleSize} onChange={(e) => setD({ titleSize: Number(e.target.value) })} /></label>
          <label className="cd-range">Text size <b>{d.bodySize}</b><input type="range" min={10} max={17} step={0.5} value={d.bodySize} onChange={(e) => setD({ bodySize: Number(e.target.value) })} /></label>
          <label className="cd-range">Line spacing <b>{d.lineGap}</b><input type="range" min={1.3} max={2.4} step={0.1} value={d.lineGap} onChange={(e) => setD({ lineGap: Number(e.target.value) })} /></label>
          <div className="cd-opt"><span>Text alignment</span><div className="segmented">{[['left', 'Left'], ['justify', 'Justify'], ['center', 'Centre']].map(([k, l]) => <button key={k} type="button" className={d.align === k ? 'on' : ''} onClick={() => setD({ align: k })}>{l}</button>)}</div></div>
          <label className="check"><input type="checkbox" checked={d.boldValues} onChange={(e) => setD({ boldValues: e.target.checked })} /> Filled details in bold</label>
          <label className="check"><input type="checkbox" checked={d.watermark} onChange={(e) => setD({ watermark: e.target.checked })} /> School name watermark</label>
          <label className="check"><input type="checkbox" checked={d.seal} onChange={(e) => setD({ seal: e.target.checked })} /> Place for the school seal</label>
          <label className="cd-field">Subtitle<input maxLength={80} value={d.subtitle} onChange={(e) => setD({ subtitle: e.target.value })} placeholder="TO WHOMSOEVER IT MAY CONCERN" /></label>
          <div className="cd-field">Signatures <small className="muted">(up to 3)</small>
            {d.signatures.map((s, i) => (
              <div key={i} className="cd-sigrow">
                <input maxLength={40} value={s} onChange={(e) => setD({ signatures: d.signatures.map((x, j) => (j === i ? e.target.value : x)) })} aria-label={`Signature ${i + 1}`} />
                <button type="button" className="icon-btn" title="Remove" onClick={() => setD({ signatures: d.signatures.filter((_, j) => j !== i) })}>✕</button>
              </div>
            ))}
            {d.signatures.length < 3 && <button type="button" className="btn small" onClick={() => setD({ signatures: [...d.signatures, d.signatures.length ? 'Class Teacher' : 'Principal'] })}>+ Signature</button>}
          </div>
          <label className="cd-field">Footer note<input maxLength={140} value={d.footer} onChange={(e) => setD({ footer: e.target.value })} placeholder="e.g. Valid only with the school seal" /></label>
          <h4>🧱 Layout <small className="muted">drag to reorder</small></h4>
          <BlockOrder design={d} set={setD} />
          <button type="button" className="btn small" onClick={() => setD({ ...DEFAULT_DESIGN })}>Reset design</button>
        </aside>
      </div>
    </div>
  );
}

function IssuePanel({ templates, letterhead, canAdd, onIssued, startWith }) {
  const active = templates.filter((t) => t.isActive);
  const [tid, setTid] = useState(startWith ?? active[0]?.templateId ?? '');
  const tpl = active.find((t) => t.templateId === Number(tid));
  const [person, setPerson] = useState(null);
  const [purpose, setPurpose] = useState('');
  const [date, setDate] = useState(isoDate());
  const [values, setValues] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setPerson(null); }, [tpl?.appliesTo]);
  useEffect(() => {
    if (!person || !tpl) { setValues(null); return undefined; }
    const t = setTimeout(() => api.get('/certificate-designer/values', { params: { appliesTo: tpl.appliesTo, personId: person.personId, purpose } })
      .then((r) => setValues({ ...r.data, IssueDate: fmtDate(date), CertificateNo: `${tpl.noPrefix}/${date.slice(0, 4)}/····` })).catch((e) => setError(errorText(e))), 250);
    return () => clearTimeout(t);
  }, [person, tpl, purpose, date]);
  const needsPurpose = tpl && /\{\{\s*purpose\s*\}\}/i.test(`${tpl.title} ${tpl.body}`);
  async function issue() {
    if (!tpl || !person) { setError('Choose the format and the person.'); return; }
    if (needsPurpose && purpose.trim().length < 3) { setError('Give the purpose: the certificate text prints it.'); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/certificate-designer/issue', { templateId: tpl.templateId, personId: person.personId, purpose, issueDate: date });
      saved(data.message); setPerson(null); setPurpose('');
      onIssued(data.issueId);
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  if (!active.length) return <div className="card muted center">No active certificate format yet. Make one in Formats.</div>;
  return (
    <div className="cd-issue">
      <div className="card">
        <section className="vis-sec">
          <h4><span>1</span> Which certificate?</h4>
          <div className="cd-tpick">{active.map((t) => <button key={t.templateId} type="button" className={`chip ${t.templateId === Number(tid) ? 'on' : ''}`} onClick={() => setTid(t.templateId)}>{t.appliesTo === 'Staff' ? '👩‍🏫' : '🎓'} {t.templateName}</button>)}</div>
        </section>
        <section className="vis-sec">
          <h4><span>2</span> For whom?</h4>
          {tpl && <PersonPick appliesTo={tpl.appliesTo} value={person} onPick={setPerson} />}
        </section>
        <section className="vis-sec">
          <h4><span>3</span> Details</h4>
          <div className="form-grid">
            <label>Purpose {needsPurpose && <span className="req">*</span>}<input maxLength={200} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. bank account opening" /></label>
            <label>Issue date<DateInput value={date} max={isoDate()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
          </div>
        </section>
        <Flash error={error} />
        {values && tpl && [...`${tpl.title} ${tpl.body}`.matchAll(TOKEN)].some((m) => !/^(purpose|certificateno)$/i.test(m[1]) && values[Object.keys(values).find((k) => k.toLowerCase() === m[1].toLowerCase())] === '') && (
          <div className="alert error">Some details in the text are empty in {person.personName}'s record (grey in the preview). Fill them in the record first.</div>
        )}
        {canAdd && <button type="button" className="btn primary" disabled={busy || !person} onClick={issue}>{busy ? 'Issuing…' : '🖨️ Issue and download PDF'}</button>}
      </div>
      <div className="card cd-prevcard">
        <b>Preview</b>
        {tpl && person && values ? <CertPreview cert={{ title: tpl.title, body: tpl.body, certificateNo: values.CertificateNo, issueDate: date }} design={parseDesign(tpl.designJson)} letterhead={letterhead} values={values} />
          : <div className="muted center tf-empty">Choose the person to see their certificate.</div>}
      </div>
    </div>
  );
}

export default function CertificateDesigner({ rights }) {
  const { session } = useAuth();
  const profile = useSchoolProfile();
  const letterhead = useMemo(() => ({ schoolName: session.school.schoolName, ...(profile ?? {}) }), [session, profile]);
  const [tab, setTab] = useState('formats');
  const [catalog, setCatalog] = useState(null);
  const [templates, setTemplates] = useState(null);
  const [issued, setIssued] = useState(null);
  const [editing, setEditing] = useState(null);
  const [starter, setStarter] = useState(false);
  const [issueWith, setIssueWith] = useState(null);
  const [only, setOnly] = useState('');
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const loadT = useCallback(() => api.get('/certificate-designer/templates').then((r) => setTemplates(r.data)).catch((e) => setError(errorText(e))), []);
  const loadI = useCallback(() => api.get('/certificate-designer/issued').then((r) => { setIssued(r.data); return r.data; }).catch((e) => setError(errorText(e))), []);
  useEffect(() => { api.get('/certificate-designer/fields').then((r) => setCatalog(r.data)).catch((e) => setError(errorText(e))); loadT(); loadI(); }, [loadT, loadI]);

  async function pdf(r) {
    try { downloadBytes(await buildDesignedCertificatePdf({ cert: { ...r, design: parseDesign(r.designJson) }, letterhead }), `${r.certificateNo.replace(/\W+/g, '-')}-${r.personName.replace(/\W+/g, '-')}.pdf`); }
    catch (e) { warn(errorText(e), 'Could not create the PDF'); }
  }
  async function cancel(r) {
    const reason = await ask({ title: `Cancel ${r.certificateNo}?`, text: `${r.personName} · ${r.templateName}. It stays in the register as cancelled.`, placeholder: 'Reason', confirmText: 'Cancel certificate', danger: true });
    if (!reason) return;
    try { const { data } = await api.post(`/certificate-designer/issued/${r.issueId}/cancel`, { reason }); saved(data.message); loadI(); } catch (e) { warn(errorText(e), 'Could not cancel'); }
  }
  async function toggle(t) {
    try { const { data } = await api.post('/certificate-designer/templates', { ...t, design: parseDesign(t.designJson), isActive: !t.isActive }); saved(data.message); loadT(); }
    catch (e) { warn(errorText(e), 'Could not change'); }
  }
  const start = (s) => { setStarter(false); setEditing({ templateId: 0, templateName: s.templateName, appliesTo: s.appliesTo, noPrefix: s.noPrefix, title: s.title, body: s.body, design: { ...DEFAULT_DESIGN, ...s.design }, isActive: true, issuedCount: 0 }); };

  if (editing && catalog) {
    return <div className="hostel-page"><Editor tpl={editing} catalog={catalog} letterhead={letterhead} canSave={editing.templateId ? rights?.canEdit : rights?.canAdd}
      onBack={() => setEditing(null)} onSaved={() => { setEditing(null); loadT(); }} /></div>;
  }
  const all = issued ?? [];
  const TILES = [['', 'All issued', '#2457c5', (r) => r.isActive], ['Student', '🎓 Students', '#7c3aed', (r) => r.isActive && r.appliesTo === 'Student'], ['Staff', '👩‍🏫 Staff', '#0d9488', (r) => r.isActive && r.appliesTo === 'Staff'], ['x', 'Cancelled', '#64748b', (r) => !r.isActive]];
  const test = TILES.find(([k]) => k === only)?.[3] ?? (() => true);
  const list = all.filter(test).filter((r) => !q.trim() || `${r.personName} ${r.certificateNo} ${r.templateName} ${r.personInfo ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="hostel-page">
      <HostelBanner tone="violet" title="Certificate Designer"
        text="Design your own certificates for students and staff: drag fields like Student Name, Class or Designation into the text, arrange the layout and choose the look. Issue them with a number and keep the register."
        art={<span className="tc-pump" aria-hidden="true">🎖️</span>}>
        <div className="hb-stats"><span><b>{(templates ?? []).filter((t) => t.isActive).length}</b> formats</span><span><b>{all.filter((r) => r.isActive).length}</b> issued</span></div>
        {rights?.canAdd && tab === 'formats' && <button type="button" className="btn primary" onClick={() => setStarter(true)}>+ New format</button>}
      </HostelBanner>
      <div className="segmented tf-tabs">
        {[['formats', '📐 Formats'], ['issue', '🖨️ Issue'], ['register', `📒 Register (${all.length})`]].map(([k, l]) => <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <Flash error={error} />

      {tab === 'formats' && (
        <>
          {starter && (
            <div className="card cd-starters">
              <div className="page-head"><b>Start from</b><div className="spacer" /><button type="button" className="btn small" onClick={() => setStarter(false)}>Close</button></div>
              <div className="cd-starter-grid">
                {STARTERS.map((s) => <button key={s.key} type="button" className="cd-starter" onClick={() => start(s)}><span aria-hidden="true">{s.icon}</span><b>{s.key === 'blank' ? 'Blank format' : s.templateName}</b><small className="muted">{s.appliesTo === 'Staff' ? 'For staff' : 'For students'}</small></button>)}
              </div>
            </div>
          )}
          {!templates || !catalog ? <div className="card muted center">Loading…</div> : !templates.length ? (
            <div className="card mp-empty"><div className="mp-empty-ico">🎖️</div><b>No certificate formats yet</b><span className="muted">Press + New format and start from a ready-made one.</span></div>
          ) : (
            <div className="cd-cards">
              {templates.map((t) => (
                <article key={t.templateId} className={`card cd-card ${t.isActive ? '' : 'off'}`}>
                  <div className="cd-thumb"><CertPreview cert={{ title: t.title, body: t.body, certificateNo: `${t.noPrefix}/${new Date().getFullYear()}/0001`, issueDate: isoDate() }}
                    design={parseDesign(t.designJson)} letterhead={letterhead} values={sampleValues([...(t.appliesTo === 'Staff' ? catalog.staff : catalog.student), ...catalog.common])} highlight={false} /></div>
                  <header><b>{t.templateName}</b><span className={`cd-for ${t.appliesTo}`}>{t.appliesTo === 'Staff' ? '👩‍🏫 Staff' : '🎓 Student'}</span></header>
                  <div className="muted small">{t.noPrefix}/… · {t.issuedCount} issued{t.isActive ? '' : ' · inactive'}</div>
                  <div className="cd-acts">
                    {rights?.canEdit && <EditBtn onClick={() => setEditing(t)} />}
                    {rights?.canAdd && <button type="button" className="btn small" onClick={() => setEditing({ ...t, templateId: 0, templateName: `${t.templateName} (copy)`.slice(0, 80), noPrefix: '', issuedCount: 0 })}>⧉ Copy</button>}
                    {t.isActive && rights?.canAdd && <button type="button" className="btn small primary" onClick={() => { setIssueWith(t.templateId); setTab('issue'); }}>🖨️ Issue</button>}
                    {rights?.canEdit && <button type="button" className="btn small" onClick={() => toggle(t)}>{t.isActive ? 'Make inactive' : 'Make active'}</button>}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {tab === 'issue' && templates && <IssuePanel key={issueWith ?? 'x'} templates={templates} letterhead={letterhead} canAdd={!!rights?.canAdd} startWith={issueWith}
        onIssued={async (id) => { const fresh = await loadI(); loadT(); const r = fresh?.find((x) => x.issueId === id); if (r) pdf(r); }} />}

      {tab === 'register' && (
        <>
          <div className="hw-tiles">{TILES.map(([k, l, c, fn]) => <button key={l} type="button" className={`hw-tile ${only === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setOnly(k)}><b>{all.filter(fn).length}</b><span>{l}</span></button>)}</div>
          <div className="page-head"><input className="search" placeholder="Name, number, format…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="ad-list">
            {list.map((r) => (
              <article key={r.issueId} className={`ad-row ${r.isActive ? '' : 'off'}`}>
                <span className="se-av" aria-hidden="true">{r.appliesTo === 'Staff' ? '👩‍🏫' : '🎓'}</span>
                <div className="ad-who"><b>{r.personName}</b><span className="muted small">{r.certificateNo} · {r.personInfo}</span></div>
                <div className="ad-info small"><span>{r.templateName}{r.purpose ? ` · ${r.purpose}` : ''}</span><span className="muted">{fmtDate(r.issueDate)} · {r.issuedByName}</span>{!r.isActive && <span className="bad">Cancelled: {r.cancelReason}</span>}</div>
                <div className="ad-acts">{r.isActive && <><button type="button" className="btn small" onClick={() => pdf(r)}>PDF</button>{rights?.canDelete && <button type="button" className="btn small danger" onClick={() => cancel(r)}>Cancel</button>}</>}</div>
              </article>
            ))}
            {issued && list.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">📒</div><b>No certificates here</b></div>}
          </div>
        </>
      )}
    </div>
  );
}
