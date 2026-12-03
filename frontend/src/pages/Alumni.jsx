import { useMemo, useState } from 'react';
import { EditBtn } from '../components/ui.jsx';
import { EmailIcon, FacebookIcon, InstagramIcon, LinkedInIcon, PhoneIcon, WebIcon, WhatsAppIcon } from '../components/brandIcons.jsx';

const initials = (n = '') => n.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const safeUrl = (u) => (!u ? null : /^https?:\/\//i.test(u) ? u : `https://${u}`);
// Instagram may be saved as "@name"
const instaUrl = (u) => (!u ? null : /^@/.test(u.trim()) ? `https://instagram.com/${u.trim().slice(1)}` : safeUrl(u));
const digits = (m) => String(m ?? '').replace(/\D/g, '');
const waUrl = (m) => { const d = digits(m); const n = d.length === 10 ? `91${d}` : d.replace(/^0/, '91'); return n.length >= 11 ? `https://wa.me/${n}` : null; };
const HUES = ['#2457c5', '#7c3aed', '#0d9488', '#db2777', '#d97706', '#1f8a4c', '#0891b2'];
const hueFor = (year) => HUES[Math.abs(Number(year) || 0) % HUES.length];

/** One contact button: the coloured icon with a label. */
function Contact({ href, icon, label, title, external }) {
  if (!href) return null;
  return (
    <a href={href} className="al-contact" title={title ?? label} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
      {icon}<span>{label}</span>
    </a>
  );
}

/** Alumni Details as cards: who, when they passed out, higher studies, work, skills, achievements and how to reach them. */
export function AlumniBoard({ rows, loaded, rights, onEdit, toolbar }) {
  const [view, setView] = useState('all');
  const [batch, setBatch] = useState('');
  const [byBatch, setByBatch] = useState(false);
  const canReach = (r) => !!(r.email || r.mobileNo || r.linkedInUrl || r.instagramUrl || r.facebookUrl || r.otherProfileUrl);
  const batches = useMemo(() => [...new Set(rows.map((r) => r.passedOutYear).filter(Boolean))].sort((a, b) => b - a), [rows]);
  const list = rows.filter((r) => (view === 'all' || (view === 'working' ? r.isEmployed : view === 'reach' ? canReach(r) : !r.isEmployed)) && (!batch || String(r.passedOutYear) === batch));
  const reachable = rows.filter(canReach).length;
  // Batches tile: the cards grouped under one heading per batch year (newest first)
  const groups = byBatch ? [...new Set(list.map((r) => r.passedOutYear))].sort((a, b) => b - a).map((y) => [y, list.filter((r) => r.passedOutYear === y)]) : [[null, list]];
  return (
    <>
      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${view === 'all' ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => setView('all')}><b>{rows.length}</b><span>🎓 Alumni</span></button>
        <button type="button" className={`hw-tile ${view === 'working' ? 'on' : ''}`} style={{ '--c': '#1f8a4c' }} onClick={() => setView('working')}><b>{rows.filter((r) => r.isEmployed).length}</b><span>💼 Working</span></button>
        <button type="button" className={`hw-tile ${view === 'study' ? 'on' : ''}`} style={{ '--c': '#7b4fc4' }} onClick={() => setView('study')}><b>{rows.filter((r) => !r.isEmployed).length}</b><span>📚 Studying / other</span></button>
        <button type="button" className={`hw-tile ${view === 'reach' ? 'on' : ''}`} style={{ '--c': '#db2777' }} onClick={() => setView(view === 'reach' ? 'all' : 'reach')} aria-pressed={view === 'reach'}><b>{reachable}</b><span>🤝 Can be reached</span></button>
        <button type="button" className={`hw-tile ${byBatch ? 'on' : ''}`} style={{ '--c': '#b7791f' }} onClick={() => setByBatch((x) => !x)} aria-pressed={byBatch} title="Group the alumni by batch"><b>{batches.length}</b><span>🗓️ Batches{byBatch ? ' · grouped' : ''}</span></button>
      </div>
      {toolbar}
      {batches.length > 1 && (
        <div className="al-batches" role="group" aria-label="Batch">
          <button type="button" className={`chip ${batch === '' ? 'on' : ''}`} onClick={() => setBatch('')}>All batches</button>
          {batches.map((y) => <button key={y} type="button" className={`chip ${batch === String(y) ? 'on' : ''}`} style={{ '--c': hueFor(y) }} onClick={() => setBatch(String(y))}>{y}</button>)}
        </div>
      )}
      {groups.map(([year, items]) => (
      <section key={year ?? 'all'}>
      {year != null && <h3 className="al-group" style={{ '--al': hueFor(year) }}>🗓️ Batch {year}<span>{items.length} alumni</span></h3>}
      <div className="al-grid">
        {items.map((r) => (
          <article key={r.alumniId} className={`al-card al-card2 ${r.isActive ? '' : 'off'}`} style={{ '--al': hueFor(r.passedOutYear) }}>
            <header>
              <span className={`al-av ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.studentName)}</span>
              <div className="al-who">
                <b>{r.studentName}</b>
                <span className="small">Batch {r.passedOutYear}{r.lastClass ? ` · ${r.lastClass}` : ''}</span>
                {(r.rollNo || r.admissionNo) && <span className="muted small">{r.rollNo ? `Roll ${r.rollNo}` : ''}{r.rollNo && r.admissionNo ? ' · ' : ''}{r.admissionNo ?? ''}</span>}
              </div>
              {r.isEmployed ? <span className="tag ok">💼 Working</span> : <span className="tag al-study">📚 Studying</span>}
            </header>
            {(r.collegeName || r.course) && <div className="al-row"><span className="al-ico" style={{ '--i': '#7c3aed' }} aria-hidden="true">🎓</span><div><b>{r.course || 'Higher studies'}</b><div className="muted small">{r.collegeName}</div>{r.higherEducation && <div className="small">{r.higherEducation}</div>}</div></div>}
            {r.isEmployed && <div className="al-row"><span className="al-ico" style={{ '--i': '#1f8a4c' }} aria-hidden="true">💼</span><div><b>{r.jobTitle || 'Employed'}</b><div className="muted small">{r.employer}{r.workLocation ? ` · 📍 ${r.workLocation}` : ''}</div></div></div>}
            {r.skills && <div className="al-skills">{r.skills.split(',').map((s) => s.trim()).filter(Boolean).map((s) => <span key={s} className="chip">{s}</span>)}</div>}
            {r.achievements && <div className="al-row"><span className="al-ico" style={{ '--i': '#d97706' }} aria-hidden="true">🏆</span><div className="small">{r.achievements}</div></div>}
            <div className="al-contacts">
              <Contact href={r.email && `mailto:${r.email}`} icon={<EmailIcon />} label="Email" title={r.email} />
              <Contact href={r.mobileNo && `tel:${digits(r.mobileNo)}`} icon={<PhoneIcon />} label="Call" title={r.mobileNo} />
              <Contact href={waUrl(r.mobileNo)} icon={<WhatsAppIcon />} label="WhatsApp" external />
              <Contact href={safeUrl(r.linkedInUrl)} icon={<LinkedInIcon />} label="LinkedIn" external />
              <Contact href={instaUrl(r.instagramUrl)} icon={<InstagramIcon />} label="Instagram" external />
              <Contact href={safeUrl(r.facebookUrl)} icon={<FacebookIcon />} label="Facebook" external />
              <Contact href={safeUrl(r.otherProfileUrl)} icon={<WebIcon />} label="Website" external />
              {!(r.email || r.mobileNo || r.linkedInUrl || r.instagramUrl || r.facebookUrl || r.otherProfileUrl) && <span className="muted small">No contact details yet</span>}
            </div>
            {rights.canEdit && <footer><div className="spacer" /><EditBtn onClick={() => onEdit(r)} /></footer>}
          </article>
        ))}
      </div>
      </section>
      ))}
      {loaded && list.length === 0 && <div className="al-grid"><div className="card mp-empty"><div className="mp-empty-ico">🎓</div><b>{view === 'reach' ? 'No alumni with contact details here' : 'No alumni here yet'}</b><span className="muted small">Add former students to keep in touch.</span></div></div>}
    </>
  );
}
