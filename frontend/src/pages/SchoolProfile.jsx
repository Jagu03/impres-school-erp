import { useEffect, useRef, useState } from 'react';
import { DeleteBtn } from '../components/ui.jsx';
import { api, errorText } from '../api.js';
import { Flash, confirm, saved } from '../components/alerts.jsx';
import { SchoolLogo, refreshSchoolProfile, useSchoolProfile } from '../components/schoolProfile.jsx';

const FIELDS = [
  ['address', 'Address', 'textarea', 500, 'e.g. 12, Gandhi Road, Coimbatore - 641001'],
  ['phone', 'Phone', 'text', 50, 'e.g. 0422 2345678'],
  ['email', 'Email', 'email', 150, 'e.g. office@school.in'],
  ['website', 'Website', 'text', 150, 'e.g. www.school.in'],
  ['affiliation', 'Affiliation / board', 'text', 200, 'e.g. Affiliated to CBSE, No. 1930123'],
  ['principalName', 'Principal', 'text', 100, 'Printed under the Principal signature'],
  ['motto', 'Motto', 'text', 200, 'e.g. Learn · Lead · Serve'],
];
const MAX_SIDE = 512;          // logos are scaled down to this many pixels on the longer side
const MAX_BYTES = 480 * 1024;

/** Reads an image file as a data URL; large images are scaled down (SVG is kept as it is). */
function readLogo(file) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|webp|svg\+xml|gif)$/.test(file.type)) { reject(new Error('Choose a PNG, JPG, WEBP or SVG image.')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.onload = () => {
      const url = String(reader.result);
      if (file.type === 'image/svg+xml') {
        if (url.length > MAX_BYTES * 1.37) reject(new Error('The SVG is too large (max 480 KB).')); else resolve(url);
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('This file is not a valid image.'));
      img.onload = () => {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        let out = canvas.toDataURL('image/png');
        if (out.length > MAX_BYTES * 1.37) out = canvas.toDataURL('image/jpeg', 0.85);
        if (out.length > MAX_BYTES * 1.37) reject(new Error('The image is too large even after resizing. Use a simpler logo.'));
        else resolve(out);
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  });
}

/** School Profile & Logo: the letterhead printed on grade cards and reports. */
export default function SchoolProfile({ rights }) {
  const profile = useSchoolProfile();
  const [form, setForm] = useState(null);
  const [logo, setLogo] = useState(undefined);     // undefined = unchanged, null = remove, string = new data URL
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef(null);
  const canEdit = !!rights?.canEdit;

  useEffect(() => {
    if (profile && !form) setForm(Object.fromEntries(FIELDS.map(([k]) => [k, profile[k] ?? ''])));
  }, [profile, form]);

  if (!profile || !form) return <div className="muted">Loading…</div>;
  const shownLogo = logo === undefined ? profile.logoData : logo;
  const preview = { ...profile, ...form, logoData: shownLogo };

  async function pickFile(file) {
    if (!file) return;
    setError('');
    try { setLogo(await readLogo(file)); } catch (e) { setError(e.message); }
  }

  async function save(e) {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      const { data } = await api.put('/school-profile', {
        ...form,
        logoData: typeof logo === 'string' ? logo : null,
        removeLogo: logo === null,
      });
      await refreshSchoolProfile();
      setLogo(undefined);
      saved(data.message);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  async function removeLogo() {
    if (await confirm({ title: 'Remove the logo?', text: 'Grade cards will show the school initials until you upload a new logo.', confirmText: 'Remove', danger: true })) setLogo(null);
  }

  return (
    <div>
      <div className="page-head">
        <h2>School Profile &amp; Logo</h2>
        <div className="spacer" />
        <span className="muted small">{profile.schoolName} · {profile.schoolCode}</span>
      </div>
      <p className="muted small">The logo, address and contacts are printed on grade cards and reports. The school name and code come from registration.</p>
      <Flash error={error} />

      <div className="sp-grid">
        <form className="card form" onSubmit={save}>
          <h3>Logo</h3>
          <div className={`logo-drop ${drag ? 'drag' : ''}`}
            onDragOver={(e) => { e.preventDefault(); if (canEdit) setDrag(true); }} onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); if (canEdit) pickFile(e.dataTransfer.files?.[0]); }}>
            <SchoolLogo profile={{ ...profile, logoData: shownLogo }} size={96} />
            <div className="logo-drop-text">
              <b>{shownLogo ? 'School logo' : 'No logo yet'}</b>
              <span className="muted small">PNG, JPG, WEBP or SVG. A square image with a transparent background looks best. Large images are resized to {MAX_SIDE} px.</span>
              {canEdit && (
                <div className="tw:flex tw:gap-2 tw:flex-wrap">
                  <button type="button" className="btn" onClick={() => fileRef.current?.click()}>{shownLogo ? 'Change logo' : 'Upload logo'}</button>
                  {shownLogo && <DeleteBtn big showLabel label="Remove logo" onClick={removeLogo} />}
                  {logo !== undefined && <span className="tag">not saved yet</span>}
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden
                onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          </div>

          <h3 style={{ marginTop: 22 }}>Address &amp; contacts</h3>
          <div className="form-grid">
            {FIELDS.map(([k, label, type, max, hint]) => (
              <label key={k} className={type === 'textarea' ? 'wide' : ''}>{label}
                {type === 'textarea'
                  ? <textarea rows={2} maxLength={max} value={form[k]} placeholder={hint} disabled={!canEdit} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                  : <input type={type} maxLength={max} value={form[k]} placeholder={hint} disabled={!canEdit} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />}
              </label>
            ))}
          </div>
          {canEdit && <div className="actions"><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>}
        </form>

        <div>
          <div className="muted small" style={{ marginBottom: 6 }}>Preview: grade card letterhead</div>
          <Letterhead profile={preview} title="GRADE CARD" subtitle="Quarterly Exam · 2026-27" />
        </div>
      </div>
    </div>
  );
}

/** The school letterhead used by the grade card (and its preview here). */
export function Letterhead({ profile, title, subtitle }) {
  const contact = [profile.phone && `☎ ${profile.phone}`, profile.email, profile.website].filter(Boolean).join('  ·  ');
  return (
    <div className="letterhead">
      <SchoolLogo profile={profile} size={78} />
      <div className="lh-text">
        <div className="lh-name">{profile.schoolName}</div>
        {profile.affiliation && <div className="lh-aff">{profile.affiliation}</div>}
        {profile.address && <div className="lh-addr">{profile.address}</div>}
        {contact && <div className="lh-contact">{contact}</div>}
        {profile.motto && <div className="lh-motto">“{profile.motto}”</div>}
      </div>
      {title && <div className="lh-title"><b>{title}</b>{subtitle && <span>{subtitle}</span>}</div>}
    </div>
  );
}
