import { iconFor } from '../icons.js';
import { DeleteDrawer, DeletedLog } from './ClassDelete.jsx';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, errorText } from '../api.js';
import { useAuth } from '../auth.jsx';
import { GridTable, TypeBadge, YesNo, YesNoToggle, toneFor, useGrid, EditBtn, DeleteBtn, SmartCell } from './ui.jsx';
import { Flash, confirm, warn } from './alerts.jsx';
import { focusFirstError, tidy, validate } from './validation.js';
import { DateInput, TimeInput } from './inputs.jsx';
import { fmtDate, fmtTime, isIsoDate } from '../format.js';

/** Loads id/name option lists for select fields from /api/lookups/{name}. */
export function useLookups(names) {
  const key = [...new Set(names)].join(',');
  const [lookups, setLookups] = useState({});
  useEffect(() => {
    if (!key) return;
    Promise.all(key.split(',').map((n) => api.get(`/lookups/${n}`).then((r) => [n, r.data])))
      .then((pairs) => setLookups(Object.fromEntries(pairs)))
      .catch(() => {});
  }, [key]);
  return lookups;
}

export function Field({ field, value, onChange, lookups, error, onBlur }) {
  // native "required" stays off: the validation messages (components/validation.js) explain the problem instead
  const common = { disabled: field.readOnly, 'aria-invalid': error ? 'true' : undefined, 'aria-required': field.required || undefined, onBlur, placeholder: field.placeholder };
  let input;
  switch (field.type) {
    case 'checkbox':
      return (
        <div className="yn-field">
          <span className="yn-label">{field.label}</span>
          <YesNoToggle value={!!value} onChange={onChange} tone={toneFor(field.name)} disabled={field.readOnly} />
        </div>
      );
    case 'select':
      input = (
        <select value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} {...common}>
          <option value="">{field.required ? '— Select —' : '— None —'}</option>
          {(lookups[field.lookup] ?? []).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      );
      break;
    case 'options':
      input = (
        <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...common}>
          <option value="">— Select —</option>
          {field.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
      break;
    case 'textarea':
      input = <textarea rows={field.rows ?? 2} value={value ?? ''} maxLength={field.maxLength} onChange={(e) => onChange(e.target.value)} {...common} />;
      break;
    case 'multiselect': {
      // value: array of ids, or the JSON text "[1,2]" a Fetch procedure returns
      const ids = parseIds(value);
      const toggle = (id) => onChange(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
      input = (
        <div className="check-list">
          {(lookups[field.lookup] ?? []).map((o) => (
            <label key={o.id} className="check">
              <input type="checkbox" checked={ids.includes(o.id)} disabled={field.readOnly} onChange={() => toggle(o.id)} /> {o.name}
            </label>
          ))}
        </div>
      );
      break;
    }
    case 'color':
      input = (
        <span className="color-input">
          <input type="color" value={value || '#2457C5'} onChange={(e) => onChange(e.target.value.toUpperCase())} {...common} />
          <code>{value || '—'}</code>
        </span>
      );
      break;
    case 'time':
      // shown as 12-hour time with AM / PM; the API keeps HH:mm:ss
      input = <TimeInput value={(value ?? '').slice(0, 5)} onChange={(e) => onChange(e.target.value ? `${e.target.value}:00` : null)} {...common} />;
      break;
    case 'date':
      // shown as DD/MM/YYYY; the API keeps yyyy-mm-dd
      input = <DateInput value={(value ?? '').slice(0, 10)} min={field.min} max={field.max} onChange={(e) => onChange(e.target.value || null)} {...common} />;
      break;
    case 'number':
      input = <input type="number" value={value ?? ''} min={field.min} max={field.max} step={field.step}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} {...common} />;
      break;
    default:
      input = <input type={field.type ?? 'text'} value={value ?? ''} maxLength={field.maxLength} onChange={(e) => onChange(e.target.value)} {...common} />;
  }
  return (
    <label className={`${field.wide ? 'wide' : ''} ${error ? 'field-invalid' : ''}`}>
      <span className="field-label">{field.label}{field.required && <b className="req" aria-hidden="true">*</b>}</span>
      {/* optional icon inside the box (e.g. the Alumni contact links) */}
      {field.icon ? <span className="field-ico"><i aria-hidden="true">{field.icon}</i>{input}</span> : input}
      {error ? <span className="field-error" role="alert">{error}</span> : field.hint && <span className="muted small">{field.hint}</span>}
    </label>
  );
}

function parseIds(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.startsWith('[')) {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
}

/** Text shown in the grid. `display` names a column the Fetch procedure already joins in (e.g. className). */
export function displayValue(field, row, lookups) {
  if (field.display) return row[field.display] ?? '';
  const v = row[field.name];
  if (field.type === 'color') return v ?? '';
  if (field.type === 'checkbox') return v ? 'Yes' : 'No';
  if (field.type === 'time') return fmtTime(v);
  if (field.type === 'date' || isIsoDate(v)) return fmtDate(v);
  if (field.type === 'select') {
    const o = (lookups[field.lookup] ?? []).find((x) => x.id === v);
    return o ? o.name : v ?? '';
  }
  return v ?? '';
}

/** A grid cell: Yes/No badge for booleans, coloured pill for type fields, status badge, or plain text. */
export function GridCell({ field, row, lookups }) {
  const text = String(displayValue(field, row, lookups));
  if (field.type === 'checkbox') return <YesNo value={!!row[field.name]} tone={toneFor(field.name)} />;
  if (field.kind === 'type' && (!field.typeWhen || field.typeWhen(row))) {
    return <TypeBadge name={text} color={field.colorFrom ? row[field.colorFrom] : undefined} />;
  }
  if (field.badge) return <span className={`status ${field.badge[row[field.name]] ?? ''}`}>{text}</span>;
  if (field.type === 'color' && row[field.name]) return <><span className="swatch" style={{ background: row[field.name] }} />{text}</>;
  // money, gender, academic year, block / floor, dates … get their icon and colour
  return <SmartCell col={{ key: field.name, label: field.label }} value={text} />;
}

/** Grid columns for useGrid: text for filtering, and a drop-down filter for Yes/No, option and look-up fields. */
export function gridColumns(fields, lookups) {
  return fields.map((f) => ({
    key: f.name, label: f.label,
    text: (r) => (f.type === 'checkbox' ? (r[f.name] ? 'Yes' : 'No') : String(displayValue(f, r, lookups))),
    filter: f.filter ?? (['checkbox', 'options', 'select', 'color'].includes(f.type) || f.kind === 'type' || f.badge ? 'select' : 'text'),
  }));
}

const ACCENTS = ['#2457c5', '#1f8a4c', '#b7791f', '#7b4fc4', '#c4372f', '#0f8b8d', '#c2410c', '#4f46e5', '#be185d'];
const accentFor = (s = '') => ACCENTS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % ACCENTS.length];
const readView = (screen) => { try { return localStorage.getItem(`erp.view.${screen}`); } catch { return null; } };
const saveView = (screen, v) => { try { localStorage.setItem(`erp.view.${screen}`, v); } catch { /* private mode */ } };

/** The name a card's icon is chosen by: room / subject / period / facility name when there is one. */
const cardName = (row, title) => row.roomName ?? row.subjectName ?? row.periodName ?? row.facilityName ?? row.roomTypeName ?? title;

/** A record as a card: the first list field as the title, type / flag badges, then the other fields as facts. */
function RecordCard({ row, fields, lookups, config, canEdit, onEdit, onDelete }) {
  const [titleField, ...rest] = fields;
  const title = String(displayValue(titleField, row, lookups)) || '—';
  const badges = rest.filter((f) => (f.kind === 'type' || f.badge) && row[f.name] != null && row[f.name] !== '');
  const flags = rest.filter((f) => f.type === 'checkbox' && f.name !== 'isActive' && row[f.name]);
  const facts = rest.filter((f) => !badges.includes(f) && f.type !== 'checkbox' && f.type !== 'textarea'
    && String(displayValue(f, row, lookups)) !== '').slice(0, 6);
  const note = rest.find((f) => f.type === 'textarea' && row[f.name]);
  const colorField = fields.find((f) => f.colorFrom);
  const accent = (colorField && row[colorField.colorFrom]) || accentFor(title);
  const off = row.isActive === false;
  return (
    <article className={`mp-card ${off ? 'off' : ''}`} style={{ '--mc': accent }}>
      <div className="mp-card-head">
        {(() => {
          // Icon for the name, else two letters ("Class 1" → CL). Titles that start with a number (an academic year
          // like 2027-28) get no badge: their first two characters ("20") mean nothing.
          const ico = iconFor(cardName(row, title));
          if (ico == null && /^\d/.test(String(title).trim())) return null;
          return <span className="mp-mono" aria-hidden="true">{ico ?? (title.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '•')}</span>;
        })()}
        <div className="mp-card-title">
          <b title={title}>{title}</b>
          <div className="mp-badges">
            {badges.map((f) => <GridCell key={f.name} field={f} row={row} lookups={lookups} />)}
            {flags.map((f) => <span key={f.name} className="mp-flag">✓ {f.label.replace(/\s*\(.*\)$/, '')}</span>)}
            {off && <span className="mp-flag off">Inactive</span>}
          </div>
        </div>
      </div>
      {facts.length > 0 && (
        <dl className="mp-facts">
          {facts.map((f) => <Fragment key={f.name}><dt>{f.label}</dt><dd title={String(displayValue(f, row, lookups))}><GridCell field={f} row={row} lookups={lookups} /></dd></Fragment>)}
        </dl>
      )}
      {note && <p className="mp-note">{row[note.name]}</p>}
      {config.cardExtra && <config.cardExtra row={row} />}
      {(canEdit || onDelete) && (
        <div className="mp-card-foot">
          {canEdit && <EditBtn onClick={() => onEdit(row)} />}
          {onDelete && <DeleteBtn onClick={() => onDelete(row)} />}
          {row.modifiedDateTime || row.createdDateTime
            ? <span className="muted small">Updated {fmtDate(row.modifiedDateTime ?? row.createdDateTime)}</span> : null}
        </div>
      )}
    </article>
  );
}

/**
 * Generic list + add/edit screen for a master table backed by a Fetch / Merge procedure pair
 * (GET and POST /api/data/{screenCode}). Untick Active to hide a record; config.deleteName adds Delete (only what nothing else uses).
 * config: { title, screen, key, fields: [{ name, label, type, lookup, display, required, list, form }], defaults }
 *
 * Layout: summary tiles (total / active / inactive) and status chips, cards or table (remembered per screen),
 * and the add / edit form in a side panel (Esc or Cancel closes it; unsaved changes are confirmed).
 */
export default function MasterPage({ config: base, rights }) {
  const { session } = useAuth();
  // "reader": the wording a student / parent sees; the staff notes and the Active / Inactive tiles are left out
  const reader = session?.user.role === 'Student' ? base.reader : null;
  const config = useMemo(() => (reader ? { ...base, ...reader } : base), [base, reader]);
  const endpoint = `/data/${config.screen}`;
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null);
  const [snapshot, setSnapshot] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [view, setViewState] = useState(() => readView(config.screen) ?? 'cards');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);
  // optional screen extras: config.drawerExtra (e.g. file uploads) collects work for config.afterSave, run once the record is saved
  const pending = useRef([]);
  const canDelete = !!config.deleteName && !!rights.canDelete;
  const lookups = useLookups(config.fields.filter((f) => f.type === 'select' || f.type === 'multiselect').map((f) => f.lookup));
  const setView = (v) => { setViewState(v); saveView(config.screen, v); };

  const [loaded, setLoaded] = useState(false);
  const load = useCallback(() => {
    api.get(endpoint).then((r) => setRows(r.data)).catch((e) => setError(errorText(e))).finally(() => setLoaded(true));
  }, [endpoint]);
  useEffect(load, [load]);

  const hasActive = config.fields.some((f) => f.name === 'isActive');
  const shownRows = useMemo(() => rows.filter((r) => status === 'all' || (status === 'active' ? r.isActive !== false : r.isActive === false)), [rows, status]);
  const listFields = useMemo(() => config.fields.filter((f) => f.list !== false), [config.fields]);
  const columns = useMemo(() => gridColumns(listFields, lookups).map((c, i) => ({
    ...c,
    cell: (r) => <GridCell field={listFields[i]} row={r} lookups={lookups} />,
    className: listFields[i].type === 'textarea' ? 'answer' : '',
  })), [listFields, lookups]);
  const grid = useGrid(shownRows, columns, { search, id: config.screen, title: config.title });

  const isEdit = editing && editing[config.key];
  const [fieldErrors, setFieldErrors] = useState({});
  const formFields = useMemo(() => config.fields.filter((f) => f.form !== false), [config.fields]);
  const mainFields = formFields.filter((f) => f.type !== 'checkbox');
  const toggleFields = formFields.filter((f) => f.type === 'checkbox');
  const dirty = editing != null && JSON.stringify(editing) !== snapshot;

  /** Field rules + "already exists" for fields marked unique (compared with the other records, ignoring case). */
  function check(values) {
    const errs = validate(formFields, values, config.validation);
    for (const f of formFields.filter((x) => x.unique && !errs[x.name] && values[x.name] != null && values[x.name] !== '')) {
      const v = String(values[f.name]).trim().toLowerCase();
      const dup = rows.find((r) => r[config.key] !== values[config.key] && String(r[f.name] ?? '').trim().toLowerCase() === v
        && (!f.uniqueWithin || f.uniqueWithin.every((k) => r[k] === values[k])));
      if (dup) errs[f.name] = `${f.label} "${values[f.name]}" already exists.`;
    }
    // screen-specific rules that compare with the other records (e.g. grade ranges must not overlap)
    if (config.extraCheck) {
      for (const [k, m] of Object.entries(config.extraCheck(values, rows.filter((r) => r[config.key] !== values[config.key])) ?? {})) {
        if (!errs[k]) errs[k] = m;
      }
    }
    return errs;
  }
  const begin = (values) => { pending.current = []; setNotice(''); setError(''); setFieldErrors({}); setEditing(values); setSnapshot(JSON.stringify(values)); };
  const openEdit = (r) => begin({ ...r });
  const change = (name, v) => {
    const next = { ...editing, [name]: v };
    setEditing(next);
    if (fieldErrors[name]) setFieldErrors(check(next));     // re-check while the user fixes a field
  };

  async function save(e) {
    e.preventDefault();
    setError(''); setNotice('');
    const errs = check(editing);
    setFieldErrors(errs);
    if (Object.keys(errs).length) {
      const list = Object.values(errs);
      warn(list.length === 1 ? list[0] : `${list.length} fields need attention:\n• ${list.slice(0, 6).join('\n• ')}`, 'Please check the form');
      focusFirstError(e.target);
      return;
    }
    // switching a record off is the app's "delete": ask first
    const original = isEdit ? rows.find((r) => r[config.key] === editing[config.key]) : null;
    if (original && original.isActive !== false && editing.isActive === false
        && !(await confirm({ title: 'Make this record inactive?', text: 'It will no longer be offered in lists. You can make it active again later.', confirmText: 'Yes, make inactive', danger: true }))) {
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.post(endpoint, { ...tidy(editing), [config.key]: editing[config.key] ?? 0 });
      if (config.afterSave && pending.current.length) {
        // a new record: its id is the one that was not in the list before
        let id = editing[config.key];
        if (!id) {
          const before = new Set(rows.map((r) => r[config.key]));
          const { data: fresh } = await api.get(endpoint);
          id = fresh.map((r) => r[config.key]).filter((k) => !before.has(k)).sort((a, b) => b - a)[0];
        }
        try { await config.afterSave({ id, values: editing, pending: pending.current }); }
        catch (err) { warn(errorText(err), 'Saved, but not everything was done'); }
      }
      pending.current = [];
      setNotice(data.message);
      setEditing(null);
      load();
    } catch (err) {
      setFieldErrors({});
      warn(errorText(err), 'Could not save');
    } finally { setSaving(false); }
  }

  const cancel = useCallback(async () => {
    if (!dirty || await confirm({ title: 'Discard changes?', text: 'What you typed in this form will be lost.', confirmText: 'Discard', icon: 'question' })) setEditing(null);
  }, [dirty]);

  // Esc closes the side panel; the page behind does not scroll while it is open
  useEffect(() => {
    if (!editing) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.swal2-container')) cancel(); };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('drawer-open');
    return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('drawer-open'); };
  }, [editing, cancel]);

  const total = rows.length;
  const active = rows.filter((r) => r.isActive !== false).length;
  const singular = config.singular ?? config.title;

  return (
    <div className="mp">
      <div className="page-head">
        <h2>{config.title}</h2>
        <div className="spacer" />
        <input className="search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label={`Search ${config.title}`} />
        {config.headerExtra && <config.headerExtra rows={rows} lookups={lookups} reload={load} rights={rights} />}
        {canDelete && <DeletedLog screen={config.screen} />}
        {rights.canAdd && (
          <button className="btn primary" onClick={() => begin({ ...(config.defaults ?? {}) })}>+ Add {singular.toLowerCase()}</button>
        )}
      </div>
      {config.note && <p className="muted small">{config.note}</p>}
      <Flash error={error} notice={notice} />

      {deleting && <DeleteDrawer screen={config.screen} id={deleting[config.key]} name={config.deleteName(deleting)} acadYearId={deleting.acadYearId}
        onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); load(); }} />}
      {editing && (
        <div className="drawer-wrap" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }}>
          <form className="drawer" onSubmit={save} noValidate role="dialog" aria-modal="true" aria-labelledby="drawer-title">
            <header className="drawer-head">
              <div>
                <span className="drawer-kicker">{config.title}</span>
                <h3 id="drawer-title">{isEdit ? `Edit ${singular.toLowerCase()}` : `New ${singular.toLowerCase()}`}</h3>
              </div>
              <button type="button" className="drawer-x" onClick={cancel} aria-label="Close">×</button>
            </header>
            <div className="drawer-body">
              {Object.keys(fieldErrors).length > 0 && (
                <div className="alert error small">{Object.keys(fieldErrors).length} field{Object.keys(fieldErrors).length > 1 ? 's need' : ' needs'} attention.</div>
              )}
              {/* fields with `section: { title, icon, color }` start a coloured group; screens without sections show one grid as before */}
              {mainFields.reduce((groups, f) => {
                if (f.section || !groups.length) groups.push({ section: f.section ?? null, fields: [] });
                groups[groups.length - 1].fields.push(f);
                return groups;
              }, []).map((g, gi) => {
                const grid = (
                  <div className="form-grid drawer-grid">
                    {g.fields.map((f) => (
                      <Field key={f.name} field={f} value={editing[f.name]} lookups={lookups} error={fieldErrors[f.name]}
                        onChange={(v) => change(f.name, v)}
                        onBlur={() => { const m = check(editing)[f.name]; setFieldErrors((x) => { const n = { ...x }; if (m) n[f.name] = m; else delete n[f.name]; return n; }); }} />
                    ))}
                  </div>
                );
                return g.section ? (
                  <section key={gi} className="drawer-sec" style={{ '--sec': g.section.color ?? 'var(--primary)' }}>
                    <h4><span aria-hidden="true">{g.section.icon}</span>{g.section.title}</h4>
                    {grid}
                  </section>
                ) : <div key={gi}>{grid}</div>;
              })}
              {toggleFields.length > 0 && (
                <div className="drawer-toggles">
                  <div className="lp-sec">Options</div>
                  {toggleFields.map((f) => (
                    <Field key={f.name} field={f} value={editing[f.name]} lookups={lookups} error={fieldErrors[f.name]} onChange={(v) => change(f.name, v)} />
                  ))}
                </div>
              )}
              {config.drawerExtra && <config.drawerExtra row={editing} isEdit={isEdit} rights={rights} pending={pending} />}
              {isEdit && (editing.createdDateTime || editing.modifiedDateTime) && (
                <p className="muted small drawer-audit">
                  {editing.createdDateTime && <>Created {fmtDate(editing.createdDateTime)}{editing.createdByName ? ` by ${editing.createdByName}` : ''}. </>}
                  {editing.modifiedDateTime && <>Last updated {fmtDate(editing.modifiedDateTime)}{editing.modifiedByName ? ` by ${editing.modifiedByName}` : ''}.</>}
                </p>
              )}
            </div>
            <footer className="drawer-foot">
              <span className="muted small"><b className="req">*</b> required{dirty ? ' · unsaved changes' : ''}</span>
              <div className="spacer" />
              <button type="button" className="btn" onClick={cancel}>Cancel</button>
              <button className="btn primary" disabled={saving}>{saving ? 'Saving…' : isEdit ? 'Save changes' : `Add ${singular.toLowerCase()}`}</button>
            </footer>
          </form>
        </div>
      )}

      {config.renderList ? (
        <config.renderList rows={grid.filtered} allRows={rows} loaded={loaded} rights={rights} onEdit={openEdit} onDelete={canDelete ? setDeleting : null} toolbar={grid.toolbar} />
      ) : (
        <>
          {hasActive && total > 0 && !reader && (
            <div className="hw-tiles mp-tiles">
              <button type="button" className={`hw-tile ${status === 'all' ? 'on' : ''}`} style={{ '--c': '#2457c5' }} onClick={() => setStatus('all')}><b>{total}</b><span>All records</span></button>
              <button type="button" className={`hw-tile ${status === 'active' ? 'on' : ''}`} style={{ '--c': '#1f8a4c' }} onClick={() => setStatus('active')}><b>{active}</b><span>Active</span></button>
              <button type="button" className={`hw-tile ${status === 'inactive' ? 'on' : ''}`} style={{ '--c': '#64748b' }} onClick={() => setStatus('inactive')}><b>{total - active}</b><span>Inactive</span></button>
            </div>
          )}
          <div className="hw-toolbar">
            <span className="muted small">{grid.filtered.length} of {total} shown{search ? ` for “${search}”` : ''}</span>
            <div className="spacer" />
            <div className="segmented" role="group" aria-label="View">
              <button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
              <button type="button" className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>Table</button>
            </div>
          </div>
          {view === 'table' ? (
            <GridTable grid={grid} rowKey={(r) => r[config.key]} rowClass={(r) => (r.isActive === false ? 'row-muted' : '')}
              loading={!loaded} total={rows.length}
              actions={rights.canEdit || canDelete ? (r) => <>{rights.canEdit && <EditBtn onClick={() => openEdit(r)} />} {canDelete && <DeleteBtn onClick={() => setDeleting(r)} />}</> : null}
              actionsLabel="Actions" />
          ) : (
            <div className="mp-grid">
              {!loaded && <div className="card muted">Loading…</div>}
              {grid.filtered.slice(0, 200).map((r) => (
                <RecordCard key={r[config.key]} row={r} fields={listFields} lookups={lookups} config={config} canEdit={rights.canEdit} onEdit={openEdit} onDelete={canDelete ? setDeleting : null} />
              ))}
              {loaded && grid.filtered.length === 0 && (
                <div className="card mp-empty">
                  <div className="mp-empty-ico" aria-hidden="true">🗂️</div>
                  <b>{total ? 'Nothing matches' : `No ${config.title.toLowerCase()} yet`}</b>
                  <span className="muted small">{total ? 'Try another search or status.' : rights.canAdd ? `Press “Add ${singular.toLowerCase()}” to create the first one.` : ''}</span>
                </div>
              )}
              {grid.filtered.length > 200 && <div className="muted small mp-empty">Showing 200 of {grid.filtered.length}. Search, or use the Table view for all.</div>}
            </div>
          )}
        </>
      )}
    </div>
  );
}
