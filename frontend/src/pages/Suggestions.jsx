import { useCallback, useEffect, useMemo, useState } from 'react';
import { DeleteBtn, EditBtn } from '../components/ui.jsx';
import { api, errorText } from '../api.js';
import { Flash, confirm, toast, warn } from '../components/alerts.jsx';
import Drawer from '../components/Drawer.jsx';
import { fmtDateTime } from '../format.js';

const CATEGORIES = ['Feature', 'Improvement', 'Problem', 'Other'];
const PRIORITIES = ['Low', 'Medium', 'High'];
const STATUSES = ['Open', 'Under Review', 'Planned', 'Done', 'Rejected'];
const STATUS_COLOR = { Open: '#2457c5', 'Under Review': '#b7791f', Planned: '#7b4fc4', Done: '#1f8a4c', Rejected: '#c4372f' };
const PRIORITY_COLOR = { Low: '#64748b', Medium: '#b7791f', High: '#c4372f' };
const ICON = { Feature: '✨', Improvement: '🛠️', Problem: '🐞', Other: '💬' };
const FIELDS = [['title', 'Title'], ['category', 'Category'], ['screenName', 'Screen'], ['description', 'Description'], ['priority', 'Priority'], ['status', 'Status'], ['adminResponse', 'Response']];
const parse = (j) => { try { return j ? JSON.parse(j) : {}; } catch { return {}; } };

/** One audit row: what changed (old -> new). */
function Change({ a }) {
  const o = parse(a.oldValues); const n = parse(a.newValues);
  const map = (x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k.charAt(0).toLowerCase() + k.slice(1), v]));
  const O = map(o); const N = map(n);
  const diffs = a.action === 'Deleted' || a.action === 'Created' ? [] : FIELDS.filter(([k]) => (O[k] ?? '') !== (N[k] ?? ''));
  return (
    <li className={`sg-audit ${a.action.toLowerCase()}`}>
      <div><b>{a.action}</b> by {a.actionByName} · {fmtDateTime(a.actionDateTime)}</div>
      {diffs.map(([k, l]) => (
        <div key={k} className="small sg-diff"><span className="muted">{l}:</span> <del>{O[k] || '—'}</del> → <ins>{N[k] || '—'}</ins></div>
      ))}
    </li>
  );
}

/**
 * User Suggestions: anyone can suggest; the author can update / delete their own while it is Open; an admin can
 * update any (status and response) and delete any. Every update / delete is stamped with who and when, and kept in
 * the change history.
 */
export default function Suggestions({ rights }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [history, setHistory] = useState(null);      // { row, items }
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [view, setView] = useState(() => { try { return localStorage.getItem('erp.sg.view') || 'cards'; } catch { return 'cards'; } });
  useEffect(() => { try { localStorage.setItem('erp.sg.view', view); } catch { /* ignore */ } }, [view]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    api.get('/suggestions', { params: { includeDeleted: showDeleted } }).then((r) => setData(r.data)).catch((e) => setError(errorText(e)));
  }, [showDeleted]);
  useEffect(load, [load]);

  const isAdmin = !!data?.isAdmin;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const list = rows.filter((r) => (!status || r.status === status) && (!q.trim() || `${r.title} ${r.description} ${r.screenName ?? ''} ${r.createdByName}`.toLowerCase().includes(q.trim().toLowerCase())));
  const canChange = (r) => !r.isDeleted && (isAdmin || (r.isMine && r.status === 'Open'));

  async function save(e) {
    e.preventDefault();
    const errs = [];
    if ((form.title ?? '').trim().length < 5) errs.push('Title: at least 5 characters.');
    if ((form.description ?? '').trim().length < 10) errs.push('Description: at least 10 characters.');
    if (errs.length) { warn(errs.join('\n'), 'Please check'); return; }
    setBusy(true);
    try {
      const { data: r } = await api.post('/suggestions', { ...form, suggestionId: form.suggestionId ?? 0 });
      toast(r.message); setForm(null); load();
    } catch (err) { warn(errorText(err), 'Could not save'); } finally { setBusy(false); }
  }

  async function remove(r) {
    if (!(await confirm({ title: 'Delete this suggestion?', text: `"${r.title}" — the deletion is recorded with your name and the time.`, confirmText: 'Delete', danger: true }))) return;
    try { const { data: x } = await api.delete(`/suggestions/${r.suggestionId}`); toast(x.message); load(); } catch (err) { warn(errorText(err), 'Could not delete'); }
  }

  async function showHistory(r) {
    try { const { data: items } = await api.get(`/suggestions/${r.suggestionId}/audit`); setHistory({ row: r, items }); } catch (err) { warn(errorText(err), 'Could not load'); }
  }

  const count = (s) => rows.filter((r) => !r.isDeleted && r.status === s).length;

  return (
    <div className="sg">
      <div className="page-head">
        <h2>User Suggestions</h2>
        <div className="spacer" />
        <input className="search" placeholder="Search suggestions…" value={q} onChange={(e) => setQ(e.target.value)} />
        {rights.canAdd && <button className="btn primary" onClick={() => setForm({ title: '', category: 'Improvement', screenName: '', description: '', priority: 'Medium' })}>+ New suggestion</button>}
      </div>
      <p className="muted small">Tell us what would make the application better. {isAdmin ? 'As admin you can update any suggestion, set its status and reply, or delete it.' : 'You can update or delete your own suggestion while it is Open.'} Every update and deletion is recorded with the user, date and time.</p>
      <Flash error={error} />

      <div className="hw-tiles">
        <button type="button" className={`hw-tile ${status === '' ? 'on' : ''}`} style={{ '--c': '#0f172a' }} onClick={() => setStatus('')}><b>{rows.filter((r) => !r.isDeleted).length}</b><span>{isAdmin ? 'All suggestions' : 'My suggestions'}</span></button>
        {STATUSES.map((s) => <button key={s} type="button" className={`hw-tile ${status === s ? 'on' : ''}`} style={{ '--c': STATUS_COLOR[s] }} onClick={() => setStatus(s)}><b>{count(s)}</b><span>{s}</span></button>)}
      </div>
      <div className="hw-toolbar">
        {isAdmin && <label className="ab-check"><input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} /> Show deleted suggestions</label>}
        <span className="muted small">{list.length} shown</span>
        <div className="spacer" />
        <div className="segmented" role="group" aria-label="View">
          <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
          <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
        </div>
      </div>

      {view === 'table' && (
        <div className="card table-wrap">
          <table className="sg-table">
            <thead><tr><th aria-label="Type" /><th>Suggestion</th><th>Screen</th><th>Priority</th><th>Status</th><th>Suggested by</th><th>Last update</th><th className="right">Actions</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.suggestionId} className={r.isDeleted ? 'deleted' : ''}>
                  <td title={r.category}>{ICON[r.category]}</td>
                  <td className="sg-t"><b>{r.title}</b><span className="sg-desc-cell">{r.description}</span>{r.adminResponse && <span className="small"><b>Response:</b> {r.adminResponse}</span>}</td>
                  <td>{r.screenName || <span className="muted">—</span>}</td>
                  <td><span className="sg-pri" style={{ color: PRIORITY_COLOR[r.priority] }}>● {r.priority}</span></td>
                  <td><span className="ac-status" style={{ '--sc': STATUS_COLOR[r.status] }}>{r.isDeleted ? 'Deleted' : r.status}</span></td>
                  <td>{r.createdByName}<div className="muted small">{r.createdByRole} · {fmtDateTime(r.createdDateTime)}</div></td>
                  <td className="small">{r.isDeleted ? <span className="bad">Deleted by {r.deletedByName}<br />{fmtDateTime(r.deletedDateTime)}</span>
                    : r.modifiedDateTime ? <>{r.modifiedByName}<div className="muted">{fmtDateTime(r.modifiedDateTime)}</div></> : <span className="muted">—</span>}</td>
                  <td className="right"><span className="sg-acts" style={{ justifyContent: 'flex-end' }}>
                    {canChange(r) && rights.canAdd && <EditBtn label="Update" onClick={() => setForm({ ...r, screenName: r.screenName ?? '', adminResponse: r.adminResponse ?? '' })} />}
                    {canChange(r) && <DeleteBtn onClick={() => remove(r)} />}
                    <button type="button" className="btn small link" onClick={() => showHistory(r)}>History ({r.changeCount})</button>
                  </span></td>
                </tr>
              ))}
              {data && list.length === 0 && <tr><td colSpan={8} className="muted center">No suggestions here yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {view === 'cards' && <div className="sg-grid">
        {list.map((r) => (
          <article key={r.suggestionId} className={`sg-card ${r.isDeleted ? 'deleted' : ''}`} style={{ '--sc': STATUS_COLOR[r.status] }}>
            <header>
              <span className="sg-ico" aria-hidden="true">{ICON[r.category]}</span>
              <div className="sg-title"><b>{r.title}</b><span className="muted small">{r.category}{r.screenName ? ` · ${r.screenName}` : ''}</span></div>
              <span className="ac-status" style={{ '--sc': STATUS_COLOR[r.status] }}>{r.isDeleted ? 'Deleted' : r.status}</span>
            </header>
            <p className="sg-desc">{r.description}</p>
            {r.adminResponse && <div className="sg-reply"><b>Response:</b> {r.adminResponse}</div>}
            <div className="sg-meta small">
              <span className="sg-pri" style={{ color: PRIORITY_COLOR[r.priority] }}>● {r.priority} priority</span>
              <span>By {r.createdByName} ({r.createdByRole}) · {fmtDateTime(r.createdDateTime)}</span>
              {r.modifiedDateTime && <span>Updated by {r.modifiedByName} · {fmtDateTime(r.modifiedDateTime)}</span>}
              {r.isDeleted && <span className="bad">Deleted by {r.deletedByName} · {fmtDateTime(r.deletedDateTime)}</span>}
            </div>
            <div className="sg-acts">
              {canChange(r) && rights.canAdd && <EditBtn label="Update" onClick={() => setForm({ ...r, screenName: r.screenName ?? '', adminResponse: r.adminResponse ?? '' })} />}
              {canChange(r) && <DeleteBtn onClick={() => remove(r)} />}
              <button type="button" className="btn small link" onClick={() => showHistory(r)}>History ({r.changeCount})</button>
            </div>
          </article>
        ))}
        {data && list.length === 0 && <div className="card mp-empty"><div className="mp-empty-ico">💡</div><b>No suggestions here yet</b><span className="muted small">Press “New suggestion” to share an idea.</span></div>}
      </div>}

      {form && (
        <Drawer kicker="User Suggestions" title={form.suggestionId ? 'Update suggestion' : 'New suggestion'} onClose={() => setForm(null)} onSubmit={save}
          footer={<><div className="spacer" /><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : form.suggestionId ? 'Save changes' : 'Submit'}</button></>}>
          <div className="form-grid drawer-grid">
            <label className="wide">Title <span className="req">*</span><input maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Export homework list to Excel" /></label>
            <label>Category<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label>Priority<select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{PRIORITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label className="wide">Screen (optional)<input maxLength={100} value={form.screenName} onChange={(e) => setForm({ ...form, screenName: e.target.value })} placeholder="e.g. Homework Management" /></label>
            <label className="wide">Description <span className="req">*</span><textarea rows={5} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
            {isAdmin && form.suggestionId > 0 && <>
              <label>Status<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{STATUSES.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="wide">Response to the user<textarea rows={3} maxLength={1000} value={form.adminResponse} onChange={(e) => setForm({ ...form, adminResponse: e.target.value })} /></label>
            </>}
          </div>
          {form.suggestionId > 0 && <p className="muted small drawer-audit">Saving records your name and the date and time as the last update; the old values are kept in the history.</p>}
        </Drawer>
      )}

      {history && (
        <Drawer kicker="Change history" title={history.row.title} onClose={() => setHistory(null)}
          footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={() => setHistory(null)}>Close</button></>}>
          <ul className="sg-audits">{history.items.map((a) => <Change key={a.auditId} a={a} />)}</ul>
          {history.items.length === 0 && <div className="muted">No changes recorded.</div>}
        </Drawer>
      )}
    </div>
  );
}
