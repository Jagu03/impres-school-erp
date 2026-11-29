import { useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { fmtDate } from '../format.js';
import { DocumentChecklist } from '../components/documents.jsx';

const age = (iso) => {
  if (!iso) return null;
  const d = new Date(`${iso}T00:00:00`); const n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--;
  return a;
};

/** label / value rows; empty values show a dash so the layout stays even */
function Info({ items }) {
  return (
    <dl className="pf-info">
      {items.map(([label, value, wide]) => (
        <div key={label} className={wide ? 'wide' : ''}>
          <dt>{label}</dt>
          <dd>{value || value === 0 ? value : <span className="muted">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

const tel = (n) => (n ? <a href={`tel:${n}`}>{n}</a> : null);
const mail = (m) => (m ? <a href={`mailto:${m}`}>{m}</a> : null);

/** My Profile: a student's (or parent's) own details, read-only. Changes go through the school office. */
export default function MyProfile() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/my/profile').then((r) => setData(r.data)).catch((e) => setError(errorText(e))); }, []);

  if (error) return <Flash error={error} />;
  if (!data) return <div className="muted">Loading your profile…</div>;
  const s = data.student;
  const initials = s.studentName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const years = age(s.dob);

  return (
    <div className="pf">
      <section className="pf-hero">
        <AuthImg url={photoUrl('student', s.studentId, s.photoPath)} alt={s.studentName} className="pf-photo"
          fallback={<span className={`pf-photo none ${s.gender === 'Female' ? 'f' : ''}`}>{initials}</span>} />
        <div className="pf-hero-text">
          <h2 style={{ margin: 0 }}>{s.studentName}</h2>
          <div className="pf-chips">
            <span className="pf-chip">{s.classSectionName ?? 'No class'}</span>
            {s.rollNo != null && <span className="pf-chip">Roll {s.rollNo}</span>}
            <span className="pf-chip">Adm {s.admissionNo}</span>
            <span className={`pf-chip ${s.studentStatus === 'Active' ? 'ok' : 'warn'}`}>{s.studentStatus}</span>
          </div>
          <div className="pf-hero-sub">{s.gender}{years != null ? ` · ${years} years` : ''}{s.bloodGroup ? ` · Blood group ${s.bloodGroup}` : ''}</div>
        </div>
      </section>

      <div className="pf-grid">
        <section className="card pf-card">
          <h3><span className="pf-ico">👤</span>Personal details</h3>
          <Info items={[
            ['Full name', s.studentName, true],
            ['Date of birth', s.dob ? `${fmtDate(s.dob)}${years != null ? ` (${years} years)` : ''}` : null],
            ['Gender', s.gender],
            ['Blood group', s.bloodGroup],
            ['Nationality', s.nationality],
            ['Religion', data.religionName],
            ['Community', data.communityName],
            ['Mother tongue', s.motherTongue],
            ['Aadhaar (last 4)', s.studentAadhaarLast4 ? `XXXX XXXX ${s.studentAadhaarLast4}` : null],
          ]} />
        </section>

        <section className="card pf-card">
          <h3><span className="pf-ico">🏫</span>School details</h3>
          <Info items={[
            ['Admission no', s.admissionNo],
            ['Admission date', fmtDate(s.admissionDate)],
            ['Class', s.classSectionName],
            ['Roll no', s.rollNo],
            ['Status', s.studentStatus],
            ['Previous school', data.previousSchool, true],
          ]} />
        </section>

        <section className="card pf-card">
          <h3><span className="pf-ico">👨‍👩‍👧</span>Parents</h3>
          <div className="pf-people">
            <div className="pf-person">
              <div className="pf-person-head"><span className="pf-avatar m">{(s.fatherName ?? 'F')[0]}</span><div><b>{s.fatherName ?? '—'}</b><div className="muted small">Father</div></div></div>
              <Info items={[['Mobile', tel(s.fatherMobileNo)], ['Email', mail(s.fatherEmail)], ['Occupation', s.fatherOccupation]]} />
            </div>
            <div className="pf-person">
              <div className="pf-person-head"><span className="pf-avatar f">{(s.motherName ?? 'M')[0]}</span><div><b>{s.motherName ?? '—'}</b><div className="muted small">Mother</div></div></div>
              <Info items={[['Mobile', tel(s.motherMobileNo)], ['Email', mail(s.motherEmail)], ['Occupation', s.motherOccupation]]} />
            </div>
          </div>
        </section>

        <section className="card pf-card">
          <h3><span className="pf-ico">🛡️</span>Guardian &amp; contact</h3>
          <Info items={[
            ['Guardian', s.guardianName],
            ['Relation', s.guardianRelation],
            ['Guardian mobile', tel(s.guardianMobileNo)],
            ['Student mobile', tel(s.mobileNo)],
            ['Email', mail(s.email), true],
            ['Address', s.communicationAddress, true],
          ]} />
        </section>
      </div>
      <section className="card pf-card pf-docs">
        <h3><span className="pf-ico">📄</span>My documents</h3>
        <DocumentChecklist mine />
      </section>
      <p className="muted small pf-note">Something wrong or out of date? Please inform the school office; they update the records and the photo.</p>
    </div>
  );
}
