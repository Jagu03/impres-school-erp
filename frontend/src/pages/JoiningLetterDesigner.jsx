import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Flash, saved, warn } from '../components/alerts.jsx';
import { HostelBanner } from '../components/HostelArt.jsx';
import { EditBtn } from '../components/ui.jsx';
import { useSchoolProfile } from '../components/schoolProfile.jsx';
import { LETTER_BLOCKS, LETTER_DEFAULT, buildJoiningLetterPdf, downloadBytes, letterDesign, letterValues, valueOf } from '../components/letterPdf.js';
import { FONTS, PAPERS, fontCss, paperLabel } from '../components/pdfFonts.js';
import { fmtDate, isoDate } from '../format.js';

/*
 * Joining Letter Templates (screen LETTER_TEMPLATE, table SchoolAcad.LetterTemplate with DesignJson).
 * A designer like the Certificate Designer: drag staff fields such as {{staff_name}} or {{designation}} into the
 * subject, letter text or terms (or tap to insert at the cursor), choose the paper (A3 / A4 / A5), font names, text
 * size, line spacing, alignment, colour, border and the order of the parts; the page preview updates as you type.
 * Preview or download the letter with sample details or with any staff member's record. Staff Profile → Joining letter
 * prints and saves the letter for one person with the same design.
 */

const FIELDS = [
  ['Staff', 'staff_name', 'Staff name', 'Priya Raman'],
  ['Staff', 'employee_id', 'Employee ID', 'STF0012'],
  ['Staff', 'designation', 'Designation', 'PG Assistant'],
  ['Staff', 'department', 'Department', 'Mathematics'],
  ['Staff', 'joining_date', 'Joining date', '01/06/2026'],
  ['Staff', 'salary', 'Salary (amount)', '45,000'],
  ['Staff', 'address', 'Address', '8, Lake Road, Coimbatore'],
  ['Appointment', 'PayScale', 'Pay scale', 'Level 8'],
  ['Appointment', 'ProbationMonths', 'Probation (months)', '6'],
  ['Appointment', 'ReportingTo', 'Reporting to', 'the Principal'],
  ['School', 'institution_name', 'Institution name', 'Demo Public School'],
  ['School', 'LetterDate', 'Letter date', fmtDate(isoDate())],
].map(([group, key, label, sample]) => ({ group, key, label, sample }));
const TOKEN = /\{\{\s*(\w+)\s*\}\}/g;
const SWATCHES = ['#1c4099', '#0d9488', '#7c3aed', '#b45309', '#be123c', '#15803d', '#0f172a'];
const SAMPLE_VALUES = {
  StaffName: 'Priya Raman', StaffCode: 'STF0012', Designation: 'PG Assistant', Department: 'Mathematics', DateOfJoining: '01/06/2026',
  MonthlySalary: '45,000', Address: '8, Lake Road, Coimbatore', PayScale: 'Level 8', ProbationMonths: '6', ReportingTo: 'the Principal',
  LetterDate: fmtDate(isoDate()),
};
const STARTER = {
  letterTemplateId: 0, templateName: '', letterType: 'JoiningLetter', subject: 'Appointment as {{designation}}',
  body: 'Dear {{staff_name}},\n\nWe are pleased to appoint you as **{{designation}}** in the {{department}} department of **{{institution_name}}** with effect from **{{joining_date}}**. Your employee ID is {{employee_id}}.\n\nYou will receive a monthly salary of **Rs. {{salary}}**. You will be on probation for {{ProbationMonths}} months and will report to {{ReportingTo}}.\n\nPlease sign the copy of this letter as a token of your acceptance.',
  terms: '- Your appointment is subject to the verification of your certificates.\n- You shall follow the rules and regulations of the institution.\n- One month notice is required on either side to end the appointment.',
  signatoryName: '', signatoryTitle: 'Principal', isDefault: false, isActive: true, designJson: null,
};

/** Text with **bold**, filled values highlighted and unknown {{tokens}} as grey chips. */
function Rich({ text, values }) {
  const out = []; let bold = false; let k = 0;
  String(text ?? '').split(/(\*\*|\{\{\s*\w+\s*\}\})/).forEach((p) => {
    if (p === '**') { bold = !bold; return; }
    if (!p) return;
    let n = p;
    const m = /^\{\{\s*(\w+)\s*\}\}$/.exec(p);
    if (m) {
      const v = values ? valueOf(values, m[1]) : undefined;
      n = v === undefined || v === '' ? <span className="cd-tok">{m[1]}</span> : <span className="cd-val">{v}</span>;
    }
    if (bold) n = <b>{n}</b>;
    out.push(<span key={k++}>{n}</span>);
  });
  return out;
}

/** The letter in HTML, laid out like the PDF (first page height marked) and scaled to the width available. */
function LetterPreview({ tpl, design, letterhead, values, refNo }) {
  const d = letterDesign(design);
  const box = useRef(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = box.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setScale(Math.min(1.1, el.clientWidth / 595)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const page = useRef(null);
  const [h, setH] = useState(842);
  useEffect(() => { const el = page.current; if (!el) return undefined; const ro = new ResizeObserver(() => setH(Math.max(842, el.offsetHeight))); ro.observe(el); return () => ro.disconnect(); }, []);
  const on = (b) => !d.hidden.includes(b);
  const para = (text, key, cls = '') => <p key={key} className={cls}><Rich text={text} values={values} /></p>;
  const terms = String(tpl.terms ?? '').split(/\r?\n/).map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean);
  return (
    <div className="cd-scale jl-scale" ref={box} style={{ height: h * scale }}>
      <div ref={page} className={`jl-page bd-${d.border}`} style={{ transform: `scale(${scale})`, '--acc': d.accent, fontFamily: fontCss(d.font), '--fs': `${d.bodySize}px`, '--lh': d.lineGap }}>
        <span className="cd-paper">{paperLabel(d.paper)}</span>
        {h > 842 && <i className="jl-break" style={{ top: 842 }} title="The PDF continues on page 2 here" />}
        {d.blocks.filter(on).map((b) => {
          if (b === 'letterhead') return (
            <div key={b} className={`jl-lh ${d.headAlign === 'center' ? 'c' : ''}`}>
              {letterhead?.logoData && <img src={letterhead.logoData} alt="" />}
              <div><b style={{ fontFamily: fontCss(d.headFont || d.font) }}>{String(letterhead?.schoolName ?? 'School name').toUpperCase()}</b>
                {letterhead?.address && <span>{String(letterhead.address).replace(/\s+/g, ' ')}</span>}
                {(letterhead?.phone || letterhead?.email || letterhead?.website) && <span>{[letterhead.phone, letterhead.email, letterhead.website].filter(Boolean).join('  |  ')}</span>}</div>
            </div>);
          if (b === 'refDate') return <div key={b} className="jl-nd"><span>Ref: {refNo}</span><span>Date: {values.LetterDate}</span></div>;
          if (b === 'to') return (
            <div key={b} className="jl-to"><span>To,</span><b>{values.StaffName}</b><span>{values.Designation}</span>{values.StaffCode && <span>Staff code: {values.StaffCode}</span>}{d.toAddress && values.Address && <span>{values.Address}</span>}</div>);
          if (b === 'subject') return <p key={b} className="jl-subj"><b>Subject: <Rich text={tpl.subject} values={values} /></b></p>;
          if (b === 'body') return <div key={b} className="jl-body" style={{ textAlign: d.align }}>{String(tpl.body ?? '').split(/\r?\n/).map((l, i) => (l.trim() ? para(l.trim(), i) : <p key={i} className="cd-gap" />))}</div>;
          if (b === 'terms') return terms.length ? <div key={b} className="jl-terms"><b>Terms and conditions</b><ol style={{ textAlign: d.align }}>{terms.map((t, i) => <li key={i}><Rich text={t} values={values} /></li>)}</ol></div> : null;
          if (b === 'signature') return <div key={b} className="jl-sign"><span>For <b>{values.SchoolName}</b></span><i /><b>{tpl.signatoryName}</b><span>{tpl.signatoryTitle || 'Principal'}</span></div>;
          if (b === 'acceptance') return <div key={b} className="jl-acc"><p><b>Acceptance:</b> I accept the appointment on the terms and conditions stated above.</p><div><span>Signature of the staff member: ____________________</span><span>Date: ____________</span></div></div>;
          return null;
        })}
        {d.pageNumbers && <div className="jl-pno">Page 1</div>}
      </div>
    </div>
  );
}

/** Field chips: drag into the subject, text or terms, or tap to insert at the cursor. */
function Palette({ onInsert }) {
  const groups = useMemo(() => { const m = new Map(); FIELDS.forEach((f) => { if (!m.has(f.group)) m.set(f.group, []); m.get(f.group).push(f); }); return [...m.entries()]; }, []);
  return (
    <aside className="card cd-palette">
      <h4>🧩 Staff fields</h4>
      <p className="muted small">Drag a field into the subject, letter text or terms, or tap it to insert at the cursor. It is filled from the staff record.</p>
      {groups.map(([g, list]) => (
        <div key={g} className="cd-group">
          <span className="cd-gname">{g}</span>
          <div className="cd-chips">
            {list.map((f) => (
              <button key={f.key} type="button" className="cd-chip" draggable title={`{{${f.key}}} — e.g. ${f.sample}`}
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', `{{${f.key}}}`); e.dataTransfer.effectAllowed = 'copy'; }}
                onClick={() => onInsert(`{{${f.key}}}`)}>{f.label}</button>
            ))}
          </div>
        </div>
      ))}
    </aside>
  );
}

/** Part order: drag to reorder, arrows, eye to show or hide. */
function PartOrder({ design, set }) {
  const [drag, setDrag] = useState(null);
  const move = (from, to) => { if (to < 0 || to >= design.blocks.length || from === to) return; const b = [...design.blocks]; const [x] = b.splice(from, 1); b.splice(to, 0, x); set({ blocks: b }); };
  return (
    <ol className="cd-blocks">
      {design.blocks.map((b, i) => {
        const hidden = design.hidden.includes(b);
        return (
          <li key={b} draggable className={`${hidden ? 'off' : ''} ${drag === i ? 'drag' : ''}`}
            onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag != null) move(drag, i); setDrag(null); }} onDragEnd={() => setDrag(null)}>
            <span className="cd-grip" aria-hidden="true">⋮⋮</span><span className="cd-bname">{LETTER_BLOCKS[b]}</span>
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

/** Staff search for the preview: the letter is filled from the chosen record. */
function StaffPick({ value, onPick }) {
  const [all, setAll] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => { api.get('/lookups/staff').then((r) => setAll(r.data)).catch(() => setAll([])); }, []);
  if (value) return <div className="cf-picked"><b>{value.name}</b><button type="button" className="btn small" onClick={() => onPick(null)}>Use sample details</button></div>;
  const rows = q.trim().length < 2 ? [] : (all ?? []).filter((s) => String(s.name).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  return (
    <div><input value={q} placeholder="Fill with a staff member's record: type a name…" aria-label="Find a staff member" onChange={(e) => setQ(e.target.value)} />
      <div className="cf-list">{rows.map((s) => <button key={s.id} type="button" onClick={() => { onPick(s); setQ(''); }}><b>{s.name}</b></button>)}
        {q.trim().length >= 2 && rows.length === 0 && <span className="muted small">No one found.</span>}</div></div>
  );
}

/** The PDF itself, in a window over the page. */
function PdfWindow({ url, name, onClose }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="jl-modal" role="dialog" aria-modal="true" aria-label="Letter preview" onClick={onClose}>
      <div className="jl-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="page-head"><b>PDF preview</b><div className="spacer" /><a className="btn small" href={url} download={name}>⬇ Download</a><button type="button" className="btn small" onClick={onClose}>Close</button></div>
        <iframe title="Letter PDF" src={url} />
      </div>
    </div>
  );
}

function Editor({ tpl, letterhead, canSave, onBack, onSaved }) {
  const [f, setF] = useState(() => ({ ...STARTER, ...tpl, design: letterDesign(tpl.designJson) }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [who, setWho] = useState(null);
  const [profile, setProfile] = useState(null);
  const [pdf, setPdf] = useState(null);
  const refs = { subject: useRef(null), body: useRef(null), terms: useRef(null) };
  const last = useRef('body');
  const put = (p) => setF((x) => ({ ...x, ...p }));
  const setD = (p) => setF((x) => ({ ...x, design: { ...x.design, ...p } }));
  const d = f.design;
  useEffect(() => {
    if (!who) { setProfile(null); return; }
    api.get(`/staff-profile/${who.id}`).then((r) => setProfile(r.data?.profile ?? null)).catch((e) => { setError(errorText(e)); setWho(null); });
  }, [who]);
  useEffect(() => () => { if (pdf) URL.revokeObjectURL(pdf.url); }, [pdf]);
  const values = useMemo(() => (profile
    ? letterValues(profile, letterhead.schoolName, { letterDate: isoDate() })
    : { ...SAMPLE_VALUES, SchoolName: letterhead.schoolName }), [profile, letterhead]);
  const refNo = `${values.StaffCode || 'STF'}/JL/${new Date().getFullYear()}`;
  const unknown = useMemo(() => [...new Set([...`${f.subject} ${f.body} ${f.terms ?? ''}`.matchAll(TOKEN)].map((m) => m[1]).filter((k) => valueOf({ ...SAMPLE_VALUES, SchoolName: 'x' }, k) === undefined))], [f.subject, f.body, f.terms]);
  const empty = useMemo(() => (profile ? [...new Set([...`${f.subject} ${f.body} ${f.terms ?? ''}`.matchAll(TOKEN)].map((m) => m[1]).filter((k) => valueOf(values, k) === ''))] : []), [profile, values, f.subject, f.body, f.terms]);

  function insert(token, at = null) {
    const key = last.current; const el = refs[key].current;
    const v = f[key] ?? ''; const s = at ?? el?.selectionStart ?? v.length; const e = at ?? el?.selectionEnd ?? v.length;
    put({ [key]: v.slice(0, s) + token + v.slice(e) });
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(s + token.length, s + token.length); } });
  }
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
  async function makePdf() {
    return buildJoiningLetterPdf({ template: { ...f, design: d, designJson: null }, values, letterhead, refNo });
  }
  const fileName = () => `Joining-Letter-${(profile ? (values.StaffCode || values.StaffName) : (f.templateName || 'sample')).replace(/\W+/g, '-')}.pdf`;
  async function preview() {
    try { const bytes = await makePdf(); setPdf({ url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), name: fileName() }); }
    catch (e) { warn(errorText(e), 'Could not create the PDF'); }
  }
  async function download() {
    try { downloadBytes(await makePdf(), fileName()); } catch (e) { warn(errorText(e), 'Could not create the PDF'); }
  }
  async function save() {
    const errs = [];
    if (f.templateName.trim().length < 3) errs.push('Give the template a name.');
    if (f.subject.trim().length < 3) errs.push('Write the subject.');
    if (f.body.trim().length < 20) errs.push('Write the letter text (at least 20 letters).');
    if (unknown.length) errs.push(`Remove fields that are not available: ${unknown.map((k) => `{{${k}}}`).join(', ')}.`);
    if (errs.length) { setError(errs.join(' ')); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post('/data/LETTER_TEMPLATE', {
        letterTemplateId: f.letterTemplateId || 0, templateName: f.templateName.trim(), letterType: f.letterType || 'JoiningLetter', subject: f.subject.trim(), body: f.body,
        terms: f.terms ?? '', signatoryName: f.signatoryName ?? '', signatoryTitle: f.signatoryTitle ?? '', isDefault: !!f.isDefault, isActive: f.isActive !== false,
        designJson: JSON.stringify(d),
      });
      saved(data.message); onSaved();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  return (
    <div className="cd-editor">
      <div className="page-head">
        <button type="button" className="btn" onClick={onBack}>← Templates</button>
        <h3 style={{ margin: 0 }}>{f.letterTemplateId ? `Edit: ${tpl.templateName}` : 'New joining letter template'}</h3>
        <div className="spacer" />
        <button type="button" className="btn" onClick={preview}>👁 Preview PDF</button>
        <button type="button" className="btn" onClick={download}>⬇ Download PDF</button>
        {canSave && <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : '💾 Save template'}</button>}
      </div>
      <Flash error={error} />
      <div className="cd-grid">
        <Palette onInsert={insert} />
        <section className="cd-center">
          <div className="card cd-content">
            <div className="form-grid">
              <label>Template name *<input maxLength={100} value={f.templateName} onChange={(e) => put({ templateName: e.target.value })} placeholder="e.g. Teaching staff appointment" /></label>
              <label>Signed by (name)<input maxLength={100} value={f.signatoryName ?? ''} onChange={(e) => put({ signatoryName: e.target.value })} /></label>
              <label>Signatory title<input maxLength={100} value={f.signatoryTitle ?? ''} onChange={(e) => put({ signatoryTitle: e.target.value })} placeholder="Principal" /></label>
              <label className="check"><input type="checkbox" checked={!!f.isDefault} onChange={(e) => put({ isDefault: e.target.checked })} /> Default template</label>
              <label className="check"><input type="checkbox" checked={f.isActive !== false} onChange={(e) => put({ isActive: e.target.checked })} /> Active</label>
            </div>
            <label className="cd-field">Subject *<input ref={refs.subject} maxLength={200} value={f.subject} onChange={(e) => put({ subject: e.target.value })} {...dropProps('subject')} /></label>
            <label className="cd-field">Letter text * <small className="muted">— drop fields here; **word** prints in bold; a blank line starts a new paragraph</small>
              <textarea ref={refs.body} rows={9} maxLength={8000} value={f.body} onChange={(e) => put({ body: e.target.value })} {...dropProps('body')} />
            </label>
            <label className="cd-field">Terms and conditions <small className="muted">— one per line; they print as a numbered list</small>
              <textarea ref={refs.terms} rows={4} maxLength={8000} value={f.terms ?? ''} onChange={(e) => put({ terms: e.target.value })} {...dropProps('terms')} />
            </label>
            {unknown.length > 0 && <div className="alert error">Not available: {unknown.map((k) => `{{${k}}}`).join(', ')}</div>}
          </div>
          <div className="card cd-prevcard">
            <div className="cd-prevhead">
              <b>Live preview</b>
              <span className="muted small">{profile ? `with ${values.StaffName}'s record` : 'with sample details'}</span>
              <div className="spacer" />
              <div className="cd-prevwho"><StaffPick value={who} onPick={setWho} /></div>
            </div>
            {empty.length > 0 && <div className="alert error">Empty in {values.StaffName}'s record: {empty.map((k) => `{{${k}}}`).join(', ')}. Fill them in Staff Details first.</div>}
            <LetterPreview tpl={f} design={d} letterhead={letterhead} values={values} refNo={refNo} />
            <p className="muted small">Highlighted words come from the record. Grey chips are fields with no value. Long letters continue on a second page in the PDF.</p>
          </div>
        </section>
        <aside className="card cd-design">
          <h4>🎨 Design</h4>
          <div className="cd-opt"><span>Paper size</span><div className="segmented">{PAPERS.map(([k, l, mm]) => <button key={k} type="button" title={mm} className={d.paper === k ? 'on' : ''} onClick={() => setD({ paper: k })}>{l}</button>)}</div><small className="muted">{paperLabel(d.paper)}</small></div>
          <label className="cd-field">Font name
            <select value={d.font} onChange={(e) => setD({ font: e.target.value })} style={{ fontFamily: fontCss(d.font) }}>
              {FONTS.filter((x) => !x.script).map((x) => <option key={x.key} value={x.key} style={{ fontFamily: x.css }}>{x.name}</option>)}
            </select></label>
          <label className="cd-field">School name font
            <select value={d.headFont || ''} onChange={(e) => setD({ headFont: e.target.value })} style={{ fontFamily: fontCss(d.headFont || d.font) }}>
              <option value="">Same as the text</option>
              {FONTS.filter((x) => !x.script).map((x) => <option key={x.key} value={x.key} style={{ fontFamily: x.css }}>{x.name}</option>)}
            </select></label>
          <label className="cd-range">Text size <b>{d.bodySize}</b><input type="range" min={9} max={14} step={0.5} value={d.bodySize} onChange={(e) => setD({ bodySize: Number(e.target.value) })} /></label>
          <label className="cd-range">Line spacing <b>{d.lineGap}</b><input type="range" min={1.2} max={2.2} step={0.02} value={d.lineGap} onChange={(e) => setD({ lineGap: Number(e.target.value) })} /></label>
          <div className="cd-opt"><span>Text alignment</span><div className="segmented">{[['left', 'Left'], ['justify', 'Justify'], ['center', 'Centre'], ['right', 'Right']].map(([k, l]) => <button key={k} type="button" className={d.align === k ? 'on' : ''} onClick={() => setD({ align: k })}>{l}</button>)}</div></div>
          <div className="cd-opt"><span>Letterhead</span><div className="segmented">{[['left', 'Logo left'], ['center', 'Centred']].map(([k, l]) => <button key={k} type="button" className={d.headAlign === k ? 'on' : ''} onClick={() => setD({ headAlign: k })}>{l}</button>)}</div></div>
          <div className="cd-opt"><span>Border</span><div className="segmented">{[['none', 'None'], ['single', 'Single'], ['double', 'Double']].map(([k, l]) => <button key={k} type="button" className={d.border === k ? 'on' : ''} onClick={() => setD({ border: k })}>{l}</button>)}</div></div>
          <div className="cd-opt"><span>Colour</span><div className="cd-sw">{SWATCHES.map((c) => <button key={c} type="button" aria-label={c} className={d.accent === c ? 'on' : ''} style={{ background: c }} onClick={() => setD({ accent: c })} />)}<input type="color" value={d.accent} onChange={(e) => setD({ accent: e.target.value })} aria-label="Other colour" /></div></div>
          <label className="check"><input type="checkbox" checked={d.toAddress} onChange={(e) => setD({ toAddress: e.target.checked })} /> Staff address under "To"</label>
          <label className="check"><input type="checkbox" checked={d.pageNumbers} onChange={(e) => setD({ pageNumbers: e.target.checked })} /> Page numbers</label>
          <h4>🧱 Layout <small className="muted">drag to reorder</small></h4>
          <PartOrder design={d} set={setD} />
          <button type="button" className="btn small" onClick={() => setD({ ...LETTER_DEFAULT })}>Reset design</button>
        </aside>
      </div>
      {pdf && <PdfWindow url={pdf.url} name={pdf.name} onClose={() => setPdf(null)} />}
    </div>
  );
}

export default function JoiningLetterDesigner({ rights }) {
  const { session } = useAuth();
  const profile = useSchoolProfile();
  const letterhead = useMemo(() => ({ schoolName: session.school.schoolName, ...(profile ?? {}) }), [session, profile]);
  const [list, setList] = useState(null);
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api.get('/data/LETTER_TEMPLATE').then((r) => setList(r.data)).catch((e) => setError(errorText(e))), []);
  useEffect(() => { load(); }, [load]);
  const sample = useMemo(() => ({ ...SAMPLE_VALUES, SchoolName: letterhead.schoolName }), [letterhead]);

  async function toggle(t) {
    try {
      const { data } = await api.post('/data/LETTER_TEMPLATE', { ...t, terms: t.terms ?? '', signatoryName: t.signatoryName ?? '', signatoryTitle: t.signatoryTitle ?? '', designJson: null, isActive: !t.isActive });
      saved(data.message); load();
    } catch (e) { warn(errorText(e), 'Could not change'); }
  }
  async function quickPdf(t) {
    try { downloadBytes(await buildJoiningLetterPdf({ template: t, values: sample, letterhead, refNo: `STF/JL/${new Date().getFullYear()}` }), `${t.templateName.replace(/\W+/g, '-')}-sample.pdf`); }
    catch (e) { warn(errorText(e), 'Could not create the PDF'); }
  }

  if (editing) {
    return <div className="hostel-page"><Editor tpl={editing} letterhead={letterhead} canSave={editing.letterTemplateId ? rights?.canEdit : rights?.canAdd}
      onBack={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} /></div>;
  }
  return (
    <div className="hostel-page">
      <HostelBanner tone="blue" title="Joining Letter Templates"
        text="Design the appointment letter once: drag staff fields like Staff name, Designation or Salary into the text, choose the paper, fonts and layout. Each letter is filled from the staff record. Print it from Staff Profile → Joining letter."
        art={<span className="tc-pump" aria-hidden="true">✉️</span>}>
        <div className="hb-stats"><span><b>{(list ?? []).filter((t) => t.isActive).length}</b> active</span><span><b>{(list ?? []).length}</b> templates</span></div>
        {rights?.canAdd && <button type="button" className="btn primary" onClick={() => setEditing({ ...STARTER })}>+ New template</button>}
      </HostelBanner>
      <Flash error={error} />
      {!list ? <div className="card muted center">Loading…</div> : !list.length ? (
        <div className="card mp-empty"><div className="mp-empty-ico">✉️</div><b>No joining letter template yet</b><span className="muted">Press + New template: it starts with a ready-made letter.</span></div>
      ) : (
        <div className="cd-cards">
          {list.map((t) => {
            const d = letterDesign(t.designJson);
            return (
              <article key={t.letterTemplateId} className={`card cd-card ${t.isActive ? '' : 'off'}`}>
                <div className="cd-thumb"><LetterPreview tpl={t} design={d} letterhead={letterhead} values={sample} refNo="STF/JL/…" /></div>
                <header><b>{t.templateName}</b>{t.isDefault && <span className="cd-for Staff">★ Default</span>}</header>
                <div className="muted small">{d.paper} · {FONTS.find((x) => x.key === d.font)?.name ?? ''}{t.designJson ? '' : ' · standard look'}{t.isActive ? '' : ' · inactive'}</div>
                <div className="cd-acts">
                  {rights?.canEdit && <EditBtn onClick={() => setEditing(t)} />}
                  {rights?.canAdd && <button type="button" className="btn small" onClick={() => setEditing({ ...t, letterTemplateId: 0, templateName: `${t.templateName} (copy)`.slice(0, 100), isDefault: false })}>⧉ Copy</button>}
                  <button type="button" className="btn small" onClick={() => quickPdf(t)}>⬇ Sample PDF</button>
                  {rights?.canEdit && <button type="button" className="btn small" onClick={() => toggle(t)}>{t.isActive ? 'Make inactive' : 'Make active'}</button>}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
