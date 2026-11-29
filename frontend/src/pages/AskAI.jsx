import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { fmtDateTime, isoDate } from '../format.js';

/*
 * Ask AI: questions about the school's data in plain words ("Show today's timetable for Suresh", "How many students
 * are present in Class 1 today?"). The server answers with Claude from read-only lookups run with the user's own
 * Screen Rights (backend Services/Assistant). Used as a screen (ASK_AI) and as a side panel from the top bar.
 * The chat lives only in memory: it is gone after a reload or sign-out, nothing is saved in the browser.
 */

const SUGGESTIONS = [
  "Show today's timetable for Suresh",
  'How many students are present in Class 1 today?',
  'Which students are absent in 5 A today?',
  'Which staff are on leave today?',
  'What tests are scheduled this week?',
  'Any events or holidays this month?',
  'Whose birthday is today?',
  'Homework due tomorrow',
];

const TOOL_LABEL = {
  find_staff: 'Staff list', find_class_section: 'Class-sections', staff_timetable: 'Staff timetable', class_timetable: 'Class timetable',
  class_attendance: 'Attendance', absent_students: 'Attendance', school_attendance: 'Attendance', school_strength: 'Class strength',
  staff_on_leave: 'Staff leave', staff_attendance: 'Staff attendance', homework: 'Homework', events: 'Calendar', test_schedule: 'Test schedule', birthdays: 'Birthdays',
};

// ---- one chat shared by the screen and the side panel (memory only) ----
let chat = [];
const listeners = new Set();
const setChat = (fn) => { chat = typeof fn === 'function' ? fn(chat) : fn; listeners.forEach((l) => l()); };
const useChat = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => chat);
/** Forget the conversation (sign-out calls it too). */
export const clearAskAi = () => setChat([]);

// ---- a small, safe Markdown view: tables, bullet / numbered lists, **bold**; no HTML from the answer is ever rendered ----
function inline(text, key) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') && part.length > 4
    ? <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong> : <span key={`${key}-${i}`}>{part}</span>));
}
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function Answer({ text }) {
  const lines = (text ?? '').replace(/\r/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r)).map(cells);
      const [head, ...rest] = body;
      out.push(
        <div className="table-wrap ai-table" key={`t${i}`}><table className="table">
          {head && <thead><tr>{head.map((c, j) => <th key={j}>{inline(c, `h${i}${j}`)}</th>)}</tr></thead>}
          <tbody>{rest.map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c, `c${i}${k}${j}`)}</td>)}</tr>)}</tbody>
        </table></div>);
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      const L = ordered ? 'ol' : 'ul';
      out.push(<L key={`l${i}`}>{items.map((t, j) => <li key={j}>{inline(t, `li${i}${j}`)}</li>)}</L>);
      continue;
    }
    if (line.trim() === '') { i++; continue; }
    const para = [];
    while (i < lines.length && lines[i].trim() !== '' && !/^\s*\|/.test(lines[i]) && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i])) para.push(lines[i++].replace(/^#+\s*/, ''));
    out.push(<p key={`p${i}`}>{inline(para.join(' '), `p${i}`)}</p>);
  }
  return <div className="ai-answer">{out}</div>;
}

function useStatus() {
  const [status, setStatus] = useState(null);
  const load = () => api.get('/assistant/status').then((r) => setStatus(r.data))
    .catch((e) => setStatus({ enabled: false, failed: true, code: e.response?.status ?? 0 }));
  useEffect(() => { load(); }, []);
  return [status, load];
}

/** The chat: messages, suggestions and the question box. */
export function AskAiChat({ compact = false }) {
  const messages = useChat();
  const [status, reload] = useStatus();
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef(null);
  const box = useRef(null);

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  async function ask(text) {
    const question = (text ?? q).trim();
    if (question.length < 3 || busy) return;
    setQ('');
    const history = chat.filter((m) => m.answer && !m.error).slice(-6).map((m) => ({ question: m.question, answer: m.answer }));
    const id = `${Date.now()}`;
    setChat((c) => [...c, { id, question }]);
    setBusy(true);
    try {
      const { data } = await api.post('/assistant/ask', { question, history }, { timeout: 150000 });
      setChat((c) => c.map((m) => (m.id === id ? { ...m, answer: data.answer, tools: data.tools, seconds: data.seconds } : m)));
    } catch (e) {
      setChat((c) => c.map((m) => (m.id === id ? { ...m, error: errorText(e) } : m)));
    } finally {
      setBusy(false); reload(); box.current?.focus();
    }
  }

  const off = status && (!status.enabled || !status.configured);
  return (
    <div className={`ai-chat ${compact ? 'compact' : ''}`}>
      <div className="ai-messages" aria-live="polite">
        {messages.length === 0 && (
          <div className="ai-welcome">
            <div className="ai-badge" aria-hidden="true">✦</div>
            <h3>Ask about your school</h3>
            <p className="muted">Timetables, attendance, staff leave, homework, tests, events and birthdays, in plain words. Ask AI only reads: it cannot change anything.</p>
            <div className="ai-chips">
              {SUGGESTIONS.slice(0, compact ? 5 : 8).map((s) => <button key={s} type="button" className="ai-chip" disabled={busy || off} onClick={() => ask(s)}>{s}</button>)}
            </div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className="ai-turn">
            <div className="ai-q"><span>{m.question}</span></div>
            {m.answer && (
              <div className="ai-a">
                <Answer text={m.answer} />
                <div className="ai-meta">
                  {m.tools?.length > 0 && <>Looked at: {[...new Set(m.tools.map((t) => TOOL_LABEL[t] ?? t))].join(', ')} · </>}
                  {m.seconds != null && <>{m.seconds}s · </>}
                  <button type="button" className="link-btn" onClick={() => navigator.clipboard?.writeText(m.answer)}>Copy</button>
                </div>
              </div>
            )}
            {m.error && <div className="ai-a ai-err" role="alert">{m.error}</div>}
            {!m.answer && !m.error && <div className="ai-a ai-thinking"><span className="ai-dots" aria-hidden="true"><i /><i /><i /></span> Looking it up…</div>}
          </div>
        ))}
        <div ref={end} />
      </div>
      {off && (
        <div className="ai-off">
          {status.failed
            ? status.code === 404 ? 'The API running now is an older version without Ask AI. Restart the API (Visual Studio: stop, then F5; server: restart the SchoolERP service) and reload this page.'
              : status.code === 403 ? 'Your role does not have rights to use Ask AI. Ask the administrator (Screen Rights → Ask AI → View).'
              : 'Ask AI could not be reached. Check that the API is running, then reload this page.'
            : !status.enabled ? 'Ask AI is switched off on this server.'
            : 'Ask AI is not set up yet. The administrator adds the Claude API key to the server settings (README, section "Ask AI").'}
        </div>
      )}
      <form className="ai-input" onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <textarea ref={box} rows={compact ? 2 : 2} maxLength={500} placeholder="Ask a question, e.g. Who teaches 8 B in the 3rd period today?" value={q}
          disabled={off} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }} aria-label="Your question" />
        <button className="btn primary" disabled={busy || off || q.trim().length < 3} aria-label="Ask">{busy ? '…' : 'Ask'}</button>
      </form>
      <div className="ai-foot muted small">
        {status?.questionsPerHour ? `${status.questionsLastHour ?? 0} of ${status.questionsPerHour} questions this hour · ` : ''}
        AI answers can be wrong: check important details on the screen itself.
        {messages.length > 0 && <> · <button type="button" className="link-btn" onClick={clearAskAi} disabled={busy}>New chat</button></>}
      </div>
    </div>
  );
}

/** Side panel opened from the top bar. */
export function AskAiPanel({ onClose }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="drawer-wrap" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="drawer ai-drawer" role="dialog" aria-label="Ask AI">
        <div className="drawer-head">
          <div><div className="drawer-kicker">Assistant</div><h2 style={{ margin: 0 }}>Ask AI</h2></div>
          <div className="spacer" />
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>✕</button>
        </div>
        <AskAiChat compact />
      </aside>
    </div>
  );
}

const n = (v) => Number(v ?? 0).toLocaleString('en-IN');

/** The ASK_AI screen: the chat, and for the administrator this month's usage and the question log. */
export default function AskAI() {
  const [status] = useStatus();
  const [log, setLog] = useState(null);
  const [error, setError] = useState('');
  const [range, setRange] = useState(() => { const t = new Date(); const f = new Date(); f.setDate(t.getDate() - 7); return { from: isoDate(f), to: isoDate(t) }; });

  const loadLog = async () => {
    setError('');
    try { setLog((await api.get('/assistant/log', { params: range })).data); } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { if (status?.canSeeLog) loadLog(); }, [status?.canSeeLog]); // eslint-disable-line react-hooks/exhaustive-deps

  const used = Number(status?.tokensThisMonth ?? 0); const limit = Number(status?.monthlyLimitTokens ?? 0);
  return (
    <div className="ai-page">
      <div className="card ai-card"><AskAiChat /></div>
      {status?.canSeeLog && (
        <div className="card">
          <div className="row" style={{ alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0 }}>Usage this month</h3>
            <span className="muted small">Model: {status.model}</span>
          </div>
          <div className="ai-usage">
            <div><b>{n(status.questionsThisMonth)}</b><span>questions</span></div>
            <div><b>{n(used)}</b><span>tokens used{limit ? ` of ${n(limit)}` : ''}</span></div>
            {limit > 0 && <div className="ai-meter" aria-label="Share of the monthly limit used"><i style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} /></div>}
          </div>
          <Flash error={error} />
          <div className="row" style={{ gap: 8, alignItems: 'end', flexWrap: 'wrap', margin: '12px 0' }}>
            <label>From<input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
            <label>To<input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
            <button className="btn" type="button" onClick={loadLog}>Show</button>
          </div>
          <p className="muted small">Questions are kept for one year. The answers are not saved.</p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Time</th><th>Asked by</th><th>Question</th><th>Looked at</th><th>Result</th><th>Tokens</th><th>Seconds</th></tr></thead>
              <tbody>
                {(log ?? []).map((r) => (
                  <tr key={r.assistantLogId}>
                    <td className="nowrap">{fmtDateTime(r.askedAt)}</td>
                    <td>{r.displayName}<div className="muted small">{r.userName}</div></td>
                    <td>{r.question}</td>
                    <td className="small">{(r.toolsUsed ?? '').split(', ').filter(Boolean).map((t) => TOOL_LABEL[t] ?? t).filter((v, i, a) => a.indexOf(v) === i).join(', ')}</td>
                    <td><span className={`badge ${r.status === 'Answered' ? 'ok' : r.status === 'Failed' ? 'bad' : ''}`}>{r.status}</span>{r.errorText && <div className="muted small">{r.errorText}</div>}</td>
                    <td className="num">{n(Number(r.inputTokens) + Number(r.outputTokens))}</td>
                    <td className="num">{r.durationMs != null ? (r.durationMs / 1000).toFixed(1) : ''}</td>
                  </tr>
                ))}
                {log && log.length === 0 && <tr><td colSpan={7} className="muted">No questions in these dates.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
