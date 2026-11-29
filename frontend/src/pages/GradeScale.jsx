import { fmtDateTime } from '../format.js';

/*
 * Grade Creation list and the grading-scale table on the grade card. Each grade shows:
 *   Grade (A+)  |  Grade point 10.0 (on a 10-point scale)  |  Mark range 91 - 100 (min 91, max 100)
 *   | Academic details ("Exceptional performance across all assessed subjects")  |  Created by  |  Last updated
 */
const num = (v) => (v == null || v === '' ? '' : Number(v) % 1 === 0 ? String(Number(v)) : String(Number(v)));
const point = (v) => (v == null || v === '' ? '—' : Number(v).toFixed(1));

/** Grade tone for the chip colour: top grades green → lowest red. */
function tone(g, list) {
  const sorted = [...list].sort((a, b) => Number(b.maxPercentage) - Number(a.maxPercentage));
  const i = Math.max(0, sorted.findIndex((x) => x.gradeId === g.gradeId));
  const t = sorted.length > 1 ? i / (sorted.length - 1) : 0;
  if (!g.isPass) return 'fail';
  return t < 0.25 ? 'g1' : t < 0.5 ? 'g2' : t < 0.75 ? 'g3' : 'g4';
}

/** Ranges of active grades must not overlap (used by the Grade Creation form). */
export function gradeRangeCheck(values, others) {
  const errs = {};
  if (values.isActive === false) return errs;
  const min = Number(values.minPercentage); const max = Number(values.maxPercentage);
  if (Number.isNaN(min) || Number.isNaN(max)) return errs;
  const clash = others.find((g) => g.isActive && Number(g.minPercentage) <= max && Number(g.maxPercentage) >= min);
  if (clash) errs.minPercentage = `The range ${num(min)}–${num(max)}% overlaps grade ${clash.gradeName} (${num(clash.minPercentage)}–${num(clash.maxPercentage)}%).`;
  return errs;
}

/** The scale as a table. compact = on the grade card (no audit columns, no actions). */
export function GradeScaleTable({ grades, compact = false, onEdit, canEdit, onDelete }) {
  const list = [...grades].sort((a, b) => Number(b.maxPercentage) - Number(a.maxPercentage));
  return (
    <table className={`gs-table ${compact ? 'compact' : ''}`}>
      <thead>
        <tr>
          <th>Grade</th>
          <th>Grade point</th>
          <th>Mark range</th>
          <th>Academic details</th>
          {!compact && <th>Created by</th>}
          {!compact && <th>Last updated</th>}
          {!compact && (canEdit || onDelete) && <th />}
        </tr>
      </thead>
      <tbody>
        {list.map((g) => (
          <tr key={g.gradeId ?? g.gradeName} className={g.isActive === false ? 'row-muted' : ''}>
            <td><span className={`gs-grade ${tone(g, list)}`}>{g.gradeName}</span></td>
            <td>
              <div className="gs-point">{point(g.gradePoint)}</div>
              <div className="gs-sub">grade at 10 point</div>
            </td>
            <td>
              <div className="gs-range">{num(g.minPercentage)} – {num(g.maxPercentage)}</div>
              <div className="gs-sub">min {num(g.minPercentage)} · max {num(g.maxPercentage)}</div>
            </td>
            <td>
              <div className="gs-desc">{g.description || <span className="muted">—</span>}</div>
              <div className="gs-sub">{g.isPass ? 'Pass grade' : 'Not a pass grade'}{g.isActive === false ? ' · inactive' : ''}</div>
            </td>
            {!compact && <td><div className="gs-user">{g.createdByName ?? '—'}</div><div className="gs-sub">{fmtDateTime(g.createdDateTime)}</div></td>}
            {!compact && (
              <td>
                <div className="gs-user">{fmtDateTime(g.lastUpdated) || '—'}</div>
                <div className="gs-sub">{g.modifiedDateTime ? `by ${g.lastUpdatedBy}` : 'not changed since created'}</div>
              </td>
            )}
            {!compact && (canEdit || onDelete) && <td className="right nowrap">{canEdit && <button className="btn small" onClick={() => onEdit(g)}>Edit</button>} {onDelete && <button type="button" className="btn small danger" onClick={() => onDelete(g)}>Delete</button>}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Grade Creation list: a 0-100 bar of the active ranges, then the table. */
export function GradeScale({ rows, loaded, rights, onEdit, onDelete, toolbar }) {
  const active = rows.filter((g) => g.isActive !== false).sort((a, b) => Number(a.minPercentage) - Number(b.minPercentage));
  // whole percentages 0..100 that no active grade covers
  const gaps = Array.from({ length: 101 }, (_, p) => p)
    .filter((p) => !active.some((g) => Number(g.minPercentage) <= p && p <= Math.ceil(Number(g.maxPercentage))));
  const last = rows.reduce((a, g) => (!a || String(g.lastUpdated) > String(a.lastUpdated) ? g : a), null);
  return (
    <>
      {active.length > 0 && (
        <div className="card gs-bar-card">
          <div className="gs-bar-head">
            <b>Grading scale</b>
            <span className="muted small">{active.length} active grade{active.length === 1 ? '' : 's'}
              {last && <> · last change {fmtDateTime(last.lastUpdated)} by {last.lastUpdatedBy}</>}</span>
          </div>
          <div className="gs-bar" role="img" aria-label="Grade ranges from 0 to 100 percent">
            {active.map((g) => (
              <div key={g.gradeId} className={`gs-seg ${tone(g, active)}`} style={{ flexGrow: Math.max(1, Number(g.maxPercentage) - Number(g.minPercentage) + 1) }}
                title={`${g.gradeName}: ${num(g.minPercentage)}–${num(g.maxPercentage)}%`}>
                <span>{g.gradeName}</span>
              </div>
            ))}
          </div>
          <div className="gs-axis"><span>0%</span><span>50%</span><span>100%</span></div>
          {gaps.length > 0 && <div className="gs-warn">Not covered by any grade: {gaps.length > 6 ? `${gaps.slice(0, 6).join(', ')}… (${gaps.length} values)` : gaps.join(', ')}%. A student in a gap gets no grade.</div>}
        </div>
      )}
      <div className="card table-wrap">
        {toolbar}
        {rows.length ? <GradeScaleTable grades={rows} onEdit={onEdit} onDelete={onDelete} canEdit={rights.canEdit} />
          : <p className="muted center" style={{ padding: 20 }}>{loaded ? 'No grades yet. Add the first one.' : 'Loading…'}</p>}
      </div>
    </>
  );
}
