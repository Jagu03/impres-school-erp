import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { fmtDate } from '../format.js';
import { Answer } from '../pages/AskAI.jsx';
import { canListen, canSpeak, listen, speak, stopSpeaking } from './voice.js';

/*
 * A simple help chatbot (no AI). It answers common questions from a fixed list, finds screens by name among the
 * screens this login may open, and answers a few school facts (active academic year, students, staff, today's
 * attendance, school) by reading the same data the Dashboard / Academic Year screens show; only when the login has
 * that screen. The floating button sits at the bottom right.
 *
 * When Ask AI is set up on the server (Claude API key) and the login has the Ask AI screen, the same bubble becomes the
 * AI assistant: questions go to /assistant/ask and are answered from live data with the user's own Screen Rights.
 * Voice: the mic button asks by voice and the speaker button reads answers aloud (browser speech, components/voice.js).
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

const AI_QUICK = ["What is today's total attendance?", 'How many students are absent today?', 'Any homework due today?', "Today's fee collection", 'How many students have pending fees?', 'Which staff are on leave today?'];
const LANGS = { en: { code: 'en-IN', label: 'EN' }, ta: { code: 'ta-IN', label: 'தமிழ்' } };
const SPEAK_KEY = 'erp.bot.speak';
const LANG_KEY = 'erp.bot.lang';

/** Ask AI status for this login: { ready, off, admin } (null while unknown). Not asked for students or without the screen. */
function useAi(session, open) {
  const [ai, setAi] = useState(null);
  const allowed = session.user.role !== 'Student' && has(session.menu, 'ASK_AI');
  useEffect(() => {
    if (!open || !allowed || ai) return;
    api.get('/assistant/status').then((r) => setAi({ ready: !!(r.data.enabled && r.data.configured), off: !r.data.enabled, admin: !!r.data.canSeeLog }))
      .catch(() => setAi({ ready: false, failed: true }));
  }, [open, allowed]); // eslint-disable-line react-hooks/exhaustive-deps
  return allowed ? ai : { ready: false };
}

export default function HelpBot({ session }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [hearing, setHearing] = useState(null);        // { stop } while the mic listens
  const [speaking, setSpeaking] = useState(false);
  const [speakOn, setSpeakOn] = useState(() => localStorage.getItem(SPEAK_KEY) === '1');
  const [lang, setLang] = useState(() => (localStorage.getItem(LANG_KEY) === 'ta' ? 'ta' : 'en'));
  const list = useRef(null);
  const ai = useAi(session, open);
  const aiMode = !!ai?.ready;

  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }); }, [msgs, open]);
  useEffect(() => {
    if (!open) { hearing?.stop(); stopSpeaking(); setSpeaking(false); return undefined; }
    const key = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const greeting = aiMode
    ? `Hi! I'm the AI assistant. Ask me about attendance, fees, homework, timetables, leave, tests or events, by typing or with the mic. I only read the data: I cannot change anything.`
    : "Hi! I'm the help bot. Ask me where to find a screen, how to do something, or quick facts like the active academic year, students, staff or today's attendance.";

  const say = (reply) => {
    if (!canSpeak() || !reply) return;
    setSpeaking(true);
    speak(reply, LANGS[lang].code, () => setSpeaking(false));
  };

  async function askAi(v, voice) {
    const history = msgs.filter((m) => m.ai && m.q).slice(-6).map((m) => ({ question: m.q, answer: m.text }));
    const id = Date.now();
    setMsgs((m) => [...m, { from: 'me', text: v, voice }, { from: 'bot', id, wait: true, text: 'Looking it up…' }]);
    setBusy(true);
    try {
      const { data } = await api.post('/assistant/ask', { question: v, history, voice }, { timeout: 150000 });
      const screens = /^(where|how|open|find|go to|show me the)\b/i.test(v) ? findScreens(session.menu, v).slice(0, 3) : [];
      setMsgs((m) => m.map((x) => (x.id === id ? { from: 'bot', id, ai: true, q: v, text: data.answer, screens } : x)));
      if (voice || speakOn) say(data.answer);
    } catch (e) {
      const t = e.response?.data?.message ?? 'Sorry, I could not answer just now. Please try again.';
      setMsgs((m) => m.map((x) => (x.id === id ? { from: 'bot', id, error: true, text: t } : x)));
      if (voice || speakOn) say(t);
    } finally { setBusy(false); }
  }

  const ask = async (q, voice = false) => {
    const v = q.trim();
    if (!v || busy) return;
    setText('');
    stopSpeaking(); setSpeaking(false);
    if (aiMode && v.toLowerCase() !== 'find a screen') { await askAi(v, voice); return; }
    const t = v.toLowerCase();
    const id = Date.now();
    const done = (reply) => { setMsgs((m) => m.map((x) => (x.id === id ? { from: 'bot', id, ...reply } : x))); if (voice || speakOn) say(reply.text); };
    setMsgs((m) => [...m, { from: 'me', text: v, voice }, { from: 'bot', id, wait: true, text: 'Let me check…' }]);
    if (/\b(school|institution)\b.*\b(name|code)\b|\bwhich school\b|\bschool code\b/.test(t)) {
      done({ text: `You are signed in to ${session.school.schoolName} (school code ${session.school.schoolCode}).` });
      return;
    }
    const fact = FACTS.find((f) => f.test(t));
    if (!fact) { done(answer(session.menu, v)); return; }
    let reply;
    try { reply = (await fact.get(session.menu)) ?? { text: 'Your login cannot see that information. Ask the admin if you need it.' }; }
    catch { reply = { text: 'Sorry, I could not read that just now. Please try again in a moment.' }; }
    done(reply);
  };

  function mic() {
    if (hearing) { hearing.stop(); return; }
    stopSpeaking(); setSpeaking(false);
    const h = listen(LANGS[lang].code, {
      onText: (t) => setText(t),
      onEnd: (t, err) => {
        setHearing(null);
        if (err) { setMsgs((m) => [...m, { from: 'bot', id: Date.now(), error: true, text: err }]); return; }
        if (t.trim()) ask(t, true);
      },
    });
    setHearing(h);
  }

  const toggleSpeak = () => {
    const v = !speakOn; setSpeakOn(v); localStorage.setItem(SPEAK_KEY, v ? '1' : '0');
    if (!v) { stopSpeaking(); setSpeaking(false); }
  };
  const pickLang = () => { const v = lang === 'en' ? 'ta' : 'en'; setLang(v); localStorage.setItem(LANG_KEY, v); };
  const notReady = ai && !ai.ready && session.user.role !== 'Student' && has(session.menu, 'ASK_AI');
  const quick = aiMode ? AI_QUICK : QUICK;
  const voiceOk = canListen() || canSpeak();

  return (
    <>
      {open && (
        <section className={`hbot ${aiMode ? 'ai' : ''}`} role="dialog" aria-label={aiMode ? 'AI assistant' : 'Help chat'}>
          <header className="hbot-head">
            <span className="hbot-face" aria-hidden="true">{aiMode ? '✦' : '💬'}</span>
            <div className="hbot-title"><b>{aiMode ? 'AI Assistant' : 'Help'}</b><small>{aiMode ? 'Live answers from your school data' : 'Quick answers · finds screens for you'}</small></div>
            <div className="spacer" />
            {voiceOk && <button type="button" className="hbot-tool" onClick={pickLang} title="Voice language (mic and spoken answers)" aria-label={`Voice language: ${LANGS[lang].label}`}>{LANGS[lang].label}</button>}
            {canSpeak() && (
              <button type="button" className={`hbot-tool ${speakOn ? 'on' : ''}`} onClick={speaking ? () => { stopSpeaking(); setSpeaking(false); } : toggleSpeak}
                title={speaking ? 'Stop reading' : speakOn ? 'Read answers aloud: on' : 'Read answers aloud: off'} aria-label={speaking ? 'Stop reading' : 'Read answers aloud'} aria-pressed={speakOn}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {speaking ? <path d="M6 6h12v12H6z" /> : <><path d="M11 5 6 9H3v6h3l5 4z" />{speakOn ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /> : <path d="M16 9l5 6M21 9l-5 6" />}</>}
                </svg>
              </button>
            )}
            <button type="button" className="icon-btn" aria-label="Close" onClick={() => setOpen(false)}>✕</button>
          </header>
          <div className="hbot-list" ref={list}>
            <div className="hbot-msg bot"><p>{greeting}</p></div>
            {notReady && ai.admin && <div className="hbot-msg bot"><p className="hbot-note">{ai.off ? 'The AI assistant is switched off on this server.' : 'The AI assistant is not set up yet: the Claude API key must be added to the server settings (Assistant:ApiKey). Until then I give quick answers.'}</p></div>}
            {msgs.map((m, i) => (
              <div key={`${m.id ?? 'm'}-${i}`} className={`hbot-msg ${m.from} ${m.error ? 'err' : ''}`}>
                {m.wait ? <p className="hbot-wait"><span className="ai-dots" aria-hidden="true"><i /><i /><i /></span> {m.text}</p>
                  : m.ai ? <div className="hbot-ai"><Answer text={m.text} /></div>
                  : <p>{m.voice && <span className="hbot-voice" aria-label="asked by voice">🎤 </span>}{m.text}</p>}
                {m.ai && canSpeak() && <button type="button" className="hbot-read" onClick={() => say(m.text)}>🔊 Read aloud</button>}
                {m.screens?.length > 0 && (
                  <div className="hbot-links">
                    {m.screens.map((s) => <button key={s.screenCode} type="button" className="hbot-link" onClick={() => { navigate(`/app/${s.screenCode.toLowerCase()}`); }}>{s.screenName} <span aria-hidden="true">→</span></button>)}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="hbot-quick">{quick.map((q) => <button key={q} type="button" className="chip" disabled={busy} onClick={() => ask(q)}>{q}</button>)}</div>
          <form className="hbot-form" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
            {canListen() && (
              <button type="button" className={`hbot-mic ${hearing ? 'on' : ''}`} onClick={mic} disabled={busy} aria-label={hearing ? 'Stop listening' : 'Ask by voice'}
                title={hearing ? 'Listening… click to stop' : `Ask by voice (${LANGS[lang].label})`}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
              </button>
            )}
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={hearing ? 'Listening… speak now' : aiMode ? 'Ask about attendance, fees, homework…' : 'Type your question…'}
              aria-label="Your question" maxLength={aiMode ? 500 : 200} autoFocus />
            <button type="submit" className="btn primary" disabled={!text.trim() || busy}>{busy ? '…' : 'Send'}</button>
          </form>
          {aiMode && <div className="hbot-foot">AI answers can be wrong: check important figures on the screen.</div>}
        </section>
      )}
      <button type="button" className={`hbot-fab ${open ? 'open' : ''} ${aiMode ? 'ai' : ''}`} onClick={() => setOpen(!open)} aria-label={open ? 'Close the assistant' : 'Open the assistant'} title={aiMode ? 'AI Assistant' : 'Help'}>
        {open ? '✕' : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" /><path d="M9 11h.01M12 11h.01M15 11h.01" /></svg>}
      </button>
    </>
  );
}
