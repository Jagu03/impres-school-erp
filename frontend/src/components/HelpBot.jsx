import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { fmtDate } from '../format.js';

/*
 * A simple help chatbot (no AI). It answers common questions from a fixed list, finds screens by name among the
 * screens this login may open, and answers a few school facts (active academic year, students, staff, today's
 * attendance, school) by reading the same data the Dashboard / Academic Year screens show; only when the login has
 * that screen. The floating button sits at the bottom right. Ask AI is hidden for now (Layout.jsx, ASK_AI_ON).
 */
const has = (menu, code) => (menu ?? []).some((m) => m.screenCode === code);
const link = (menu, code) => (menu ?? []).filter((m) => m.screenCode === code);
const n = (v) => Number(v ?? 0).toLocaleString('en-IN');

/** Questions answered from live data. `test` sees the lower-case question; `get` returns { text, screens } or null. */
const FACTS = [
  { test: (t) => /\b(academic|acad|current|active|present|this)\s+(year|session)\b|\bacademic\s*year\b|\bwhich year\b|\byear name\b/.test(t),
    get: async (menu) => {
      if (has(menu, 'ACADEMIC_YEAR')) {
        const { data } = await api.get('/data/ACADEMIC_YEAR');
        const y = (data ?? []).find((r) => r.isActive);
        const next = (data ?? []).filter((r) => !r.isActive && String(r.fromDate) > String(y?.toDate ?? '')).sort((a, b) => String(a.fromDate).localeCompare(String(b.fromDate)))[0];
        if (!y) return { text: 'No academic year is marked active yet. Open Academic Year, pick the year and tick "Active (current year)".', screens: link(menu, 'ACADEMIC_YEAR') };
        return { text: `The active academic year is ${y.yearName} (${fmtDate(y.fromDate)} to ${fmtDate(y.toDate)}).${next ? ` The next year set up is ${next.yearName}.` : ''}`, screens: link(menu, 'ACADEMIC_YEAR') };
      }
      if (has(menu, 'DASHBOARD')) {
        const { data } = await api.get('/dashboard');
        const name = data?.counts?.currentYearName;
        return { text: name ? `The active academic year is ${name}.` : 'No academic year is marked active yet.' };
      }
      return null;
    } },
  { test: (t) => /\b(how many|number of|total|count of|count)\b.*\bstudents?\b|\bstudents? (count|strength|total)\b|\bstrength\b/.test(t),
    get: async (menu) => {
      if (!has(menu, 'DASHBOARD')) return null;
      const c = (await api.get('/dashboard')).data?.counts ?? {};
      return { text: `${n(c.activeStudents)} students are studying now (${n(c.maleStudents)} boys, ${n(c.femaleStudents)} girls; ${n(c.hostelStudents)} in the hostel, ${n(c.dayScholarStudents)} day scholars). ${n(c.totalStudents)} have been admitted in all.`, screens: link(menu, 'STUDENT_RECORD') };
    } },
  { test: (t) => /\b(how many|number of|total|count of|count)\b.*\b(staff|teachers?|employees?)\b|\b(staff|teachers?) (count|strength|total)\b/.test(t),
    get: async (menu) => {
      if (!has(menu, 'DASHBOARD')) return null;
      const c = (await api.get('/dashboard')).data?.counts ?? {};
      return { text: `There are ${n(c.totalStaff)} staff: ${n(c.teachingStaff)} teaching and ${n(c.nonTeachingStaff)} non-teaching.`, screens: link(menu, 'STAFF') };
    } },
  { test: (t) => /\b(attendance|present|absent)\b.*\b(today|now|percent|%)\b|\btoday'?s attendance\b|\bwho is absent\b/.test(t),
    get: async (menu) => {
      if (!has(menu, 'DASHBOARD')) return null;
      const c = (await api.get('/dashboard')).data?.counts ?? {};
      if (!c.attendanceDate) return { text: 'No student attendance has been marked yet.', screens: link(menu, 'STUDENT_ATTENDANCE') };
      return { text: `Attendance on ${fmtDate(c.attendanceDate)}: ${n(c.presentCount)} present, ${n(c.absentCount)} absent, ${n(c.leaveCount)} on leave (${n(c.sectionsMarked)} of ${n(c.classSections)} sections marked). This year: ${c.yearAttendancePercent ?? 0}% present.`, screens: link(menu, 'STUDENT_ATTENDANCE') };
    } },
];
const FAQ = [
  { keys: ['password', 'change password', 'forgot'], text: 'To change your password, click your initials (top right) and choose "Change password". If you forgot it, use "Forgot password?" on the sign-in page or ask the admin to reset it.' },
  { keys: ['sign out', 'logout', 'log out', 'signout'], text: 'Click your initials (top right) and choose "Sign out".' },
  { keys: ['profile', 'my details', 'my account'], text: 'Click your initials (top right) and choose "Profile details" to see your name, username, role and school.' },
  { keys: ['notification', 'bell', 'alert'], text: 'The bell (top right) shows what is waiting for you: leave requests, complaints, suggestions and transport incidents from the screens you can open. A red number means new items; click one to open its screen.' },
  { keys: ['dark', 'theme', 'colour', 'color', 'night'], text: 'Use the moon / sun button in the top bar for dark or light mode, and the gear button to customize colours.' },
  { keys: ['module', 'switch module', 'change module'], text: 'Use the module list in the top bar to move between School Academics, Transport, Hostel and Billing without signing in again (only modules your login can use are listed).' },
  { keys: ['birthday', 'wish'], text: 'This week\'s birthdays are on the Dashboard. Click a name for details, or "Copy wishes" for a ready greeting.' },
  { keys: ['otp', 'one-time', 'two step', '2fa'], text: 'The shield button in the top bar turns the one-time code (OTP) on or off for your sign-in, when your school allows it.' },
  { keys: ['leave'], text: 'Leave requests and approvals are under the leave screens below. Pending requests also show in the bell.', search: 'leave' },
  { keys: ['fee', 'fees', 'payment', 'receipt'], text: 'Fees are in the Billing module.', search: 'fee' },
  { keys: ['attendance', 'absent', 'present'], text: 'Attendance screens:', search: 'attendance' },
  { keys: ['timetable', 'period'], text: 'Timetable screens:', search: 'timetable' },
  { keys: ['exam', 'mark', 'test', 'result', 'report card'], text: 'Exam and marks screens:', search: 'exam mark test report' },
  { keys: ['admission', 'new student', 'add student'], text: 'Student admission and records:', search: 'admission student' },
  { keys: ['complaint', 'suggestion', 'feedback', 'problem', 'bug'], text: 'Send a suggestion or report a problem from User Suggestions. The admin sees them, and open ones show in the bell.', search: 'suggestion' },
  { keys: ['hello', 'hi', 'hey', 'good morning', 'good evening', 'thanks', 'thank you'], text: 'Hello! Ask me where a screen is (e.g. "attendance", "fees", "leave approval") or how to do something.' },
];
const STOP = new Set(['the', 'and', 'for', 'how', 'can', 'where', 'what', 'is', 'are', 'do', 'does', 'i', 'to', 'a', 'an', 'of', 'in', 'my', 'me', 'find', 'open', 'show', 'screen', 'page', 'want', 'need', 'please', 'with', 'about']);
const QUICK = ['Active academic year', 'How many students?', "Today's attendance", 'Find a screen', 'Change my password', 'Pending leave requests'];

function findScreens(menu, text) {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
  if (!words.length) return [];
  return (menu ?? [])
    .filter((m) => m.isImplemented !== false && m.screenCode !== 'ASK_AI')
    .map((m) => {
      const hay = `${m.screenName} ${m.moduleName}`.toLowerCase();
      const score = words.reduce((s, w) => s + (m.screenName.toLowerCase().includes(w) ? 3 : hay.includes(w) ? 1 : 0), 0);
      return { m, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.m.screenName.localeCompare(b.m.screenName))
    .slice(0, 6)
    .map((x) => x.m);
}

function answer(menu, text) {
  const t = text.trim().toLowerCase();
  if (t === 'find a screen') return { text: 'Type a word from the screen\'s name, for example "attendance", "fee receipt", "timetable" or "bus".' };
  if (t === 'pending leave requests') return { text: 'Pending requests are in the bell (top right). The approval screens you can open:', screens: findScreens(menu, 'leave approval') };
  // whole words only ("hi" must not match "this"); long keys also match their plural ("notifications")
  const words = t.split(/[^a-z0-9-]+/).filter(Boolean);
  const has = (k) => (k.includes(' ') ? ` ${words.join(' ')} `.includes(` ${k} `) : words.some((w) => w === k || (k.length >= 4 && w.startsWith(k))));
  const faq = FAQ.find((f) => f.keys.some(has));
  const screens = findScreens(menu, faq?.search ?? text);
  if (faq) return { text: faq.text, screens: faq.search ? screens : [] };
  if (screens.length) return { text: `I found ${screens.length === 1 ? 'this screen' : 'these screens'}:`, screens };
  return { text: 'Sorry, I could not find that. Try one or two words from a screen\'s name (e.g. "attendance", "fees", "hostel room"), or use "Search menu" on the left.' };
}

export default function HelpBot({ session }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState(() => [{ from: 'bot', text: `Hi! I'm the help bot. Ask me where to find a screen, how to do something, or quick facts like the active academic year, students, staff or today's attendance.` }]);
  const list = useRef(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }); }, [msgs, open]);
  useEffect(() => {
    if (!open) return undefined;
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open]);

  const ask = async (q) => {
    const v = q.trim();
    if (!v) return;
    setText('');
    const t = v.toLowerCase();
    if (/\b(school|institution)\b.*\b(name|code)\b|\bwhich school\b|\bschool code\b/.test(t)) {
      setMsgs((m) => [...m, { from: 'me', text: v }, { from: 'bot', text: `You are signed in to ${session.school.schoolName} (school code ${session.school.schoolCode}).` }]);
      return;
    }
    const fact = FACTS.find((f) => f.test(t));
    if (!fact) { setMsgs((m) => [...m, { from: 'me', text: v }, { from: 'bot', ...answer(session.menu, v) }]); return; }
    const id = Date.now();
    setMsgs((m) => [...m, { from: 'me', text: v }, { from: 'bot', id, text: 'Let me check…', wait: true }]);
    let reply;
    try { reply = (await fact.get(session.menu)) ?? { text: 'Your login cannot see that information. Ask the admin if you need it.' }; }
    catch { reply = { text: 'Sorry, I could not read that just now. Please try again in a moment.' }; }
    setMsgs((m) => m.map((x) => (x.id === id ? { from: 'bot', ...reply } : x)));
  };

  return (
    <>
      {open && (
        <section className="hbot" role="dialog" aria-label="Help chat">
          <header className="hbot-head">
            <span className="hbot-face" aria-hidden="true">💬</span>
            <div><b>Help</b><small>Quick answers · finds screens for you</small></div>
            <div className="spacer" />
            <button type="button" className="icon-btn" aria-label="Close help chat" onClick={() => setOpen(false)}>✕</button>
          </header>
          <div className="hbot-list" ref={list}>
            {msgs.map((m, i) => (
              <div key={i} className={`hbot-msg ${m.from}`}>
                <p>{m.text}</p>
                {m.screens?.length > 0 && (
                  <div className="hbot-links">
                    {m.screens.map((s) => <button key={s.screenCode} type="button" className="hbot-link" onClick={() => { navigate(`/app/${s.screenCode.toLowerCase()}`); }}>{s.screenName} <span aria-hidden="true">→</span></button>)}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="hbot-quick">{QUICK.map((q) => <button key={q} type="button" className="chip" onClick={() => ask(q)}>{q}</button>)}</div>
          <form className="hbot-form" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your question…" aria-label="Your question" maxLength={200} autoFocus />
            <button type="submit" className="btn primary" disabled={!text.trim()}>Send</button>
          </form>
        </section>
      )}
      <button type="button" className={`hbot-fab ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} aria-label={open ? 'Close help chat' : 'Open help chat'} title="Help">
        {open ? '✕' : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" /><path d="M9 11h.01M12 11h.01M15 11h.01" /></svg>}
      </button>
    </>
  );
}
