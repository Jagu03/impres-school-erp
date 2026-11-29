import { useState } from 'react';

const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const SOCIAL = [['linkedInUrl', 'LinkedIn', 'in'], ['instagramUrl', 'Instagram', 'ig'], ['facebookUrl', 'Facebook', 'fb'], ['otherProfileUrl', 'Profile', '🔗']];
const safeUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? u : u ? `https://${u}` : null);

/** Alumni Details as cards: who, when they passed out, higher studies, work, skills, achievements and links. */
export function AlumniBoard({ rows, loaded, rights, onEdit, toolbar }) {
  const [view, setView] = useState('all');
  const list = rows.filter((r) => view === 'all' || (view === 'working' ? r.isEmployed : !r.isEmployed));
  const years = [...new Set(rows.map((r) => r.passedOutYear))].length;
  return (
    <>
      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${view === 'all' ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => setView('all')}><b>{rows.length}</b><span>Alumni</span></button>
        <button type="button" className={`hw-tile ${view === 'working' ? 'on' : ''}`} style={{ '--c': '#1f8a4c' }} onClick={() => setView('working')}><b>{rows.filter((r) => r.isEmployed).length}</b><span>Working</span></button>
        <button type="button" className={`hw-tile ${view === 'study' ? 'on' : ''}`} style={{ '--c': '#7b4fc4' }} onClick={() => setView('study')}><b>{rows.filter((r) => !r.isEmployed).length}</b><span>Studying / other</span></button>
        <div className="hw-tile static" style={{ '--c': '#b7791f' }}><b>{years}</b><span>Batches</span></div>
      </div>
      {toolbar}
      <div className="al-grid">
        {list.map((r) => (
          <article key={r.alumniId} className={`al-card ${r.isActive ? '' : 'off'}`}>
            <header>
              <span className={`se-av ${r.gender === 'Female' ? 'f' : ''}`}>{initials(r.studentName)}</span>
              <div className="al-who">
                <b>{r.studentName}</b>
                <span className="muted small">Batch {r.passedOutYear}{r.lastClass ? ` · ${r.lastClass}` : ''}{r.rollNo ? ` · Roll ${r.rollNo}` : ''}{r.admissionNo ? ` · ${r.admissionNo}` : ''}</span>
              </div>
              {r.isEmployed ? <span className="tag ok">Working</span> : <span className="tag">Studying</span>}
            </header>
            {(r.collegeName || r.course) && <div className="al-row"><span aria-hidden="true">🎓</span><div><b>{r.course || 'Higher studies'}</b><div className="muted small">{r.collegeName}</div>{r.higherEducation && <div className="small">{r.higherEducation}</div>}</div></div>}
            {r.isEmployed && <div className="al-row"><span aria-hidden="true">💼</span><div><b>{r.jobTitle || 'Employed'}</b><div className="muted small">{r.employer}{r.workLocation ? ` · ${r.workLocation}` : ''}</div></div></div>}
            {r.skills && <div className="al-skills">{r.skills.split(',').map((s) => s.trim()).filter(Boolean).map((s) => <span key={s} className="chip">{s}</span>)}</div>}
            {r.achievements && <div className="al-row"><span aria-hidden="true">🏆</span><div className="small">{r.achievements}</div></div>}
            <footer>
              {r.email && <a href={`mailto:${r.email}`} className="al-link" title={r.email}>✉</a>}
              {r.mobileNo && <a href={`tel:${r.mobileNo}`} className="al-link" title={r.mobileNo}>☎</a>}
              {SOCIAL.map(([k, l, ico]) => r[k] && <a key={k} href={safeUrl(r[k])} target="_blank" rel="noopener noreferrer" className="al-link" title={l}>{ico}</a>)}
              <div className="spacer" />
              {rights.canEdit && <button type="button" className="btn small" onClick={() => onEdit(r)}>Edit</button>}
            </footer>
          </article>
        ))}
        {loaded && list.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">🎓</div><b>No alumni here yet</b><span className="muted small">Add former students to keep in touch.</span></div>}
      </div>
    </>
  );
}
