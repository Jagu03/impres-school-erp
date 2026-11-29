import { useCallback, useEffect, useState } from 'react';
import { api, errorText } from '../api.js';
import { Flash } from '../components/alerts.jsx';
import { fmtDate } from '../format.js';

const STATUS_CLASS = { Pending: '', Submitted: 's-info', Late: 's-warn', Checked: 's-ok', NotSubmitted: 's-bad' };
export const statusLabel = (s) => (s === 'NotSubmitted' ? 'Not submitted' : s);

/** A student's own homework: list, and hand in an answer or a link (SchoolAcad.MergeHomeworkSubmission). */
export default function StudentHomework({ canSubmit }) {
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(null);     // homework being answered
  const [form, setForm] = useState({ studentRemarks: '', submissionFilePath: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    api.get('/homework-submissions/my').then((r) => setRows(r.data)).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);

  async function submit(e) {
    e.preventDefault();
    setError(''); setNotice('');
    try {
      const { data } = await api.post(`/homework-submissions/my/${open.homeworkId}`, form);
      setNotice(`${open.title}: ${data.message}`);
      setOpen(null);
      load();
    } catch (err) { setError(errorText(err)); }
  }

  const pending = rows.filter((r) => r.submissionStatus === 'Pending').length;

  return (
    <div>
      <div className="page-head">
        <h2>My Homework</h2>
        <div className="spacer" />
        <span className="muted">{pending} to do</span>
      </div>
      <Flash error={error} notice={notice} />

      {open && (
        <form className="card form" onSubmit={submit}>
          <h3>{open.subjectName}: {open.title}</h3>
          {open.description && <p>{open.description}</p>}
          {open.attachmentPath && <p className="small">Material: <a href={open.attachmentPath} target="_blank" rel="noreferrer">{open.attachmentPath}</a></p>}
          <p className="muted small">Due {fmtDate(open.dueDate)}{open.maxMarks ? ` · ${open.maxMarks} marks` : ''}. Work handed in after the due date is marked Late.</p>
          <div className="form-grid">
            <label className="wide">Your answer<textarea rows={5} maxLength={1000} value={form.studentRemarks} onChange={(e) => setForm({ ...form, studentRemarks: e.target.value })} /></label>
            <label className="wide">Link to your work (optional)<input maxLength={500} value={form.submissionFilePath} onChange={(e) => setForm({ ...form, submissionFilePath: e.target.value })} placeholder="e.g. a shared drive link" /></label>
          </div>
          <div className="actions">
            <button className="btn primary">Submit</button>
            <button type="button" className="btn" onClick={() => setOpen(null)}>Cancel</button>
          </div>
        </form>
      )}

      <div className="card table-wrap">
        <table>
          <thead><tr><th>Subject</th><th>Homework</th><th>Teacher</th><th>Due</th><th>Status</th><th>Marks</th><th>Teacher's remarks</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.homeworkId}>
                <td>{r.subjectName}</td>
                <td><b>{r.title}</b>{r.description && <div className="muted small">{r.description}</div>}</td>
                <td>{r.staffName}</td>
                <td className="nowrap">{fmtDate(r.dueDate)}{r.isOverdue && <span className="tag bad">overdue</span>}</td>
                <td><span className={`status ${STATUS_CLASS[r.submissionStatus]}`}>{statusLabel(r.submissionStatus)}</span></td>
                <td>{r.marksObtained != null ? `${r.marksObtained}${r.maxMarks ? ` / ${r.maxMarks}` : ''}` : ''}</td>
                <td>{r.teacherRemarks}</td>
                <td className="right">
                  {canSubmit && ['Pending', 'Submitted', 'Late'].includes(r.submissionStatus) && (
                    <button className="btn small primary" onClick={() => {
                      setError(''); setNotice('');
                      setOpen(r);
                      setForm({ studentRemarks: r.studentRemarks ?? '', submissionFilePath: r.submissionFilePath ?? '' });
                    }}>{r.submissionStatus === 'Pending' ? 'Submit' : 'Update'}</button>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="muted center">No homework yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
