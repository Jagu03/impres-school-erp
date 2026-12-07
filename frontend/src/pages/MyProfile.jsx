import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { AuthImg, photoUrl } from '../components/photo.jsx';
import { fmtDate } from '../format.js';
import { DocumentChecklist } from '../components/documents.jsx';
import { useAuth } from '../auth.jsx';
import { SCREEN_EMOJI } from '../icons.js';
import { screenArt } from '../components/HostelArt.jsx';

const age = (iso) => {
  if (!iso) return null;
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`); const n = new Date();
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

/** round Call / E-mail buttons next to a person */
function Reach({ phone, email, who }) {
  if (!phone && !email) return null;
  return (
    <span className="pf-reach">
      {phone && <a href={`tel:${phone}`} className="pf-reach-btn" title={`Call ${who}`} aria-label={`Call ${who}`}>📞</a>}
      {email && <a href={`mailto:${email}`} className="pf-reach-btn" title={`E-mail ${who}`} aria-label={`E-mail ${who}`}>✉️</a>}
    </span>
  );
}

// the student's other screens, shown as quick links when the school gives the right
const QUICK = ['MY_FEES', 'HOMEWORK_SUBMISSION', 'HOMEWORK', 'MY_TRANSPORT', 'MY_ALERTS', 'STUDENT_LEAVE', 'ATTENDANCE', 'TIMETABLE', 'EXAM_RESULT', 'REPORT_CARD'];
const SECTIONS = [['pf-personal', '👤 Personal'], ['pf-school', '🏫 School'], ['pf-parents', '👨‍👩‍👧 Parents'], ['pf-contact', '🛡️ Contact'], ['pf-docs', '📄 Documents']];

/** My Profile: a student's (or parent's) own details, read-only. Changes go through the school office. */
export default function MyProfile() {
  const { session } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/my/profile').then((r) => setData(r.data)).catch((e) => setError(errorText(e))); }, []);

  if (error) return <Flash error={error} />;
  if (!data) return <div className="pf"><div className="card muted center">Loading your profile…</div></div>;
  const s = data.student;
  const initials = s.studentName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const years = age(s.dob);
  const menu = session?.menu ?? [];
  const seen = new Set();
  const hasSubmission = menu.some((m) => m.screenCode === 'HOMEWORK_SUBMISSION');   // both open the same homework list for a student
  const quick = QUICK.filter((c) => !(c === 'HOMEWORK' && hasSubmission)).map((c) => menu.find((m) => m.screenCode === c)).filter((m) => m && !seen.has(m.screenName) && seen.add(m.screenName)).slice(0, 6);
  const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="pf">
      <section className="pf-hero">
        <AuthImg url={photoUrl('student', s.studentId, s.photoPath)} alt={s.studentName} className="pf-photo"
          fallback={<span className={`pf-photo none ${s.gender === 'Female' ? 'f' : ''}`}>{initials}</span>} />
        <div className="pf-hero-text">
          <span className="pf-hello">👋 Hello,</span>
          <h2 style={{ margin: 0 }}>{s.studentName}</h2>
          <div className="pf-chips">
            <span className={`pf-chip ${s.studentStatus === 'Active' ? 'ok' : 'warn'}`}>{s.studentStatus === 'Active' ? '● Studying' : s.studentStatus}</span>
            {s.gender && <span className="pf-chip">{s.gender}</span>}
            {years != null && <span className="pf-chip">{years} years</span>}
            {s.bloodGroup && <span className="pf-chip">🩸 {s.bloodGroup}</span>}
          </div>
        </div>
        <div className="pf-facts">
          <div><small>Class</small><b>{s.classSectionName ?? '—'}</b></div>
          <div><small>Roll no</small><b>{s.rollNo ?? '—'}</b></div>
          <div><small>Admission no</small><b>{s.admissionNo}</b></div>
          <div><small>Joined</small><b>{s.admissionDate ? fmtDate(s.admissionDate) : '—'}</b></div>
        </div>
      </section>

      {quick.length > 0 && (
        <nav className="pf-quick" aria-label="Quick links">
          {quick.map((m) => (
            <Link key={m.screenCode} to={`/app/${m.screenCode.toLowerCase()}`} className="pf-quick-item">
              <i aria-hidden="true">{screenArt(m.screenCode, 26) ?? SCREEN_EMOJI[m.screenCode] ?? '📌'}</i><span>{m.screenName}</span>
            </Link>
          ))}
        </nav>
      )}

      <div className="pf-jump" role="navigation" aria-label="Sections">
        {SECTIONS.map(([id, label]) => <button key={id} type="button" onClick={() => jump(id)}>{label}</button>)}
      </div>

      <div className="pf-grid">
        <section className="card pf-card" id="pf-personal">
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

        <section className="card pf-card" id="pf-school">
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

        <section className="card pf-card" id="pf-parents">
          <h3><span className="pf-ico">👨‍👩‍👧</span>Parents</h3>
          <div className="pf-people">
            <div className="pf-person">
              <div className="pf-person-head"><span className="pf-avatar m">{(s.fatherName ?? 'F')[0]}</span><div><b>{s.fatherName ?? '—'}</b><div className="muted small">Father</div></div>
                <Reach phone={s.fatherMobileNo} email={s.fatherEmail} who="father" /></div>
              <Info items={[['Mobile', tel(s.fatherMobileNo)], ['Email', mail(s.fatherEmail)], ['Occupation', s.fatherOccupation]]} />
            </div>
            <div className="pf-person">
              <div className="pf-person-head"><span className="pf-avatar f">{(s.motherName ?? 'M')[0]}</span><div><b>{s.motherName ?? '—'}</b><div className="muted small">Mother</div></div>
                <Reach phone={s.motherMobileNo} email={s.motherEmail} who="mother" /></div>
              <Info items={[['Mobile', tel(s.motherMobileNo)], ['Email', mail(s.motherEmail)], ['Occupation', s.motherOccupation]]} />
            </div>
          </div>
        </section>

        <section className="card pf-card" id="pf-contact">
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
      <section className="card pf-card pf-docs" id="pf-docs">
        <h3><span className="pf-ico">📄</span>My documents</h3>
        <DocumentChecklist mine />
      </section>
      <p className="pf-note">ℹ️ Something wrong or out of date? Please inform the school office; they update the records and the photo.</p>
    </div>
  );
}
