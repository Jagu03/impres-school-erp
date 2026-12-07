import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import { CustomizePanel, useTheme } from '../theme.jsx';
import { MODULE_EMOJI, MODULE_GROUPS, buildMenu, groupOf } from '../menuTree.jsx';
import { FOLDER_EMOJI, SCREEN_EMOJI } from '../icons.js';
import { confirm } from '../components/alerts.jsx';
import { SchoolLogo, useSchoolProfile } from '../components/schoolProfile.jsx';
import { useUsageTracker } from '../components/usage.js';
import ScreenGuide from '../components/ScreenGuide.jsx';
import { ChangePasswordDrawer } from '../components/ChangePassword.jsx';
import { OtpDrawer } from '../components/Otp.jsx';
import { AmcBanner } from '../components/Amc.jsx';
import { AskAiPanel, clearAskAi } from './AskAI.jsx';
import { folderArt, screenArt } from '../components/HostelArt.jsx';
import { AlertBell } from './HostelParentAlerts.jsx';

const OPEN_KEY = 'erp.menu.open';
const readOpen = () => { try { return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || '[]')); } catch { return new Set(); } };

export default function Layout() {
  const { session, logout } = useAuth();
  const { resolved, update } = useTheme();
  const location = useLocation();
  useUsageTracker();     // application usage time (see components/usage.js)
  const [mobileOpen, setMobileOpen] = useState(false);
  // desktop: sidebar hidden (remembered on this browser); the content then takes the full width
  const [hidden, setHiddenState] = useState(() => { try { return localStorage.getItem('erp.sidebar.hidden') === '1'; } catch { return false; } });
  const setHidden = (v) => { setHiddenState(v); try { localStorage.setItem('erp.sidebar.hidden', v ? '1' : '0'); } catch { /* ignore */ } };
  const [customize, setCustomize] = useState(false);
  const [pass, setPass] = useState(false);
  const [otp, setOtp] = useState(false);
  const [askAi, setAskAi] = useState(false);
  const canAskAi = session.user.role !== 'Student' && (session.menu ?? []).some((m) => m.screenCode === 'ASK_AI');
  // hostel notices for parents: a bell in the top bar of student logins
  const hasAlerts = session.user.role === 'Student' && (session.menu ?? []).some((m) => m.screenCode === 'MY_ALERTS');
  const navigate = useNavigate();
  const myOtp = session.user.otp;
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(readOpen);

  const tree = useMemo(() => buildMenu(session.menu, session.user.role), [session.menu, session.user.role]);
  const profile = useSchoolProfile();
  const activeCode = location.pathname.split('/')[2]?.toUpperCase();

  // where the current screen sits, for the folder auto-open and the breadcrumb
  const where = useMemo(() => {
    for (const g of tree) for (const e of g.entries) {
      const item = e.items.find((i) => i.screenCode === activeCode);
      if (item) return { group: groupOf(g.module), module: g.module, folder: e.items.length > 1 ? e.name : null, key: e.key, item };
    }
    return null;
  }, [tree, activeCode]);

  // open the folder (and the module inside a section such as Operations) of the current screen
  useEffect(() => {
    const keys = [where?.key, where?.group ? `module/${where.module}` : null].filter(Boolean);
    if (keys.some((k) => !open.has(k))) setOpen((o) => { const n = new Set(o); keys.forEach((k) => n.add(k)); return n; });
  }, [where]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem(OPEN_KEY, JSON.stringify([...open])); } catch { /* ignore */ } }, [open]);

  const toggleFolder = (key) => setOpen((o) => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const q = filter.trim().toLowerCase();
  const matches = q ? tree.flatMap((g) => g.entries.flatMap((e) => e.items
    .filter((i) => i.screenName.toLowerCase().includes(q) || (e.name ?? '').toLowerCase().includes(q))
    .map((i) => ({ ...i, crumb: [groupOf(g.module), g.module, e.items.length > 1 ? e.name : null].filter(Boolean).join(' › ') })))) : [];

  // sections in menu order: a module on its own, or a group (e.g. Operations) placed where its first module is
  const sections = [];
  for (const g of tree) {
    const grp = groupOf(g.module);
    if (!grp) { sections.push({ title: g.module, modules: [g] }); continue; }
    const s = sections.find((x) => x.group === grp);
    if (s) s.modules.push(g); else sections.push({ title: grp, group: grp, modules: [g] });
  }

  const entriesOf = (g) => g.entries.map((e) => {
    if (e.items.length === 1) return link(e.items[0], 'single');
    const isOpen = open.has(e.key);
    const hasActive = e.items.some((i) => i.screenCode === activeCode);
    return (
      <div key={e.key} className={`menu-folder ${isOpen ? 'open' : ''} ${hasActive ? 'has-active' : ''}`}>
        <button type="button" className="folder-btn" onClick={() => toggleFolder(e.key)} aria-expanded={isOpen}>
          <span className="mi-ico" aria-hidden="true">{folderArt(e.name) ?? FOLDER_EMOJI[e.name] ?? '📁'}</span>
          <span>{e.name}</span>
          <span className="folder-count">{e.items.length}</span>
          <svg className="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        </button>
        {isOpen && <div className="folder-items">{e.items.map((i) => link(i))}</div>}
      </div>
    );
  });

  const link = (m, cls = '', crumb) => (
    <NavLink key={m.screenCode} to={`/app/${m.screenCode.toLowerCase()}`} onClick={() => setMobileOpen(false)}
      className={({ isActive }) => `menu-item ${cls} ${isActive ? 'active' : ''} ${m.isImplemented ? '' : 'pending'}`}>
      <span className="mi-ico" aria-hidden="true">{screenArt(m.screenCode) ?? SCREEN_EMOJI[m.screenCode] ?? '▫️'}</span>
      <span>{m.screenName}{crumb && <span className="menu-crumb">{crumb}</span>}</span>
      {!m.isImplemented && <span className="tag">soon</span>}
    </NavLink>
  );

  async function signOut() {
    if (await confirm({ title: 'Sign out?', text: 'You will need your School Code, username and password to sign in again.', confirmText: 'Sign out', icon: 'question' })) { clearAskAi(); logout(); }
  }

  const initials = session.user.displayName.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

  return (
    <div className={`shell ${mobileOpen ? 'menu-open' : ''} ${hidden ? 'sidebar-hidden' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-head">
          <SchoolLogo profile={profile} name={session.school.schoolName} size={42} className="sb-logo" />
          <div className="sb-head-text">
            <div className="brand">School ERP</div>
            <div className="school-name" title={session.school.schoolName}>{session.school.schoolName}</div>
            <div className="muted small">{session.school.schoolCode}</div>
          </div>
        </div>
        <input className="menu-search" placeholder="Search menu…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <nav>
          {q ? (
            <div className="menu-group">
              <div className="menu-title">{matches.length} result{matches.length === 1 ? '' : 's'}</div>
              {matches.map((m) => link(m, 'single', m.crumb))}
            </div>
          ) : sections.map((s) => (
            <div key={s.title} className={`menu-group ${s.group ? 'menu-section' : ''}`}>
              <div className="menu-title">{s.group && <span aria-hidden="true">{MODULE_GROUPS[s.group].icon} </span>}{s.title}</div>
              {!s.group ? entriesOf(s.modules[0]) : s.modules.map((g) => {
                const key = `module/${g.module}`;
                const isOpen = open.has(key);
                const hasActive = g.entries.some((e) => e.items.some((i) => i.screenCode === activeCode));
                return (
                  <div key={key} className={`menu-module ${isOpen ? 'open' : ''} ${hasActive ? 'has-active' : ''}`}>
                    <button type="button" className="folder-btn module-btn" onClick={() => toggleFolder(key)} aria-expanded={isOpen}>
                      <span className="mi-ico" aria-hidden="true">{MODULE_EMOJI[g.module] ?? '📦'}</span>
                      <span>{g.module}</span>
                      <svg className="chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
                    </button>
                    {isOpen && <div className="module-items">{entriesOf(g)}</div>}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn" aria-label="Show or hide the menu" title={hidden ? 'Show the menu' : 'Hide the menu (full-width screen)'} aria-expanded={!hidden}
            onClick={() => (window.matchMedia('(max-width: 860px)').matches ? setMobileOpen(!mobileOpen) : setHidden(!hidden))}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          <div className="crumb">
            {where ? <><span className="muted">{where.group ? `${where.group} › ` : ''}{where.module}{where.folder ? ` › ${where.folder}` : ''} › </span>{where.item.screenName}</> : null}
          </div>
          {where && <ScreenGuide key={activeCode} code={activeCode} name={where.item.screenName} />}
          <div className="spacer" />
          {canAskAi && activeCode !== 'ASK_AI' && <button className="btn ai-top-btn" title="Ask AI about the school's data" aria-label="Ask AI" onClick={() => setAskAi(true)}>
            <span aria-hidden="true">✨</span><span className="ai-top-text">Ask AI</span>
          </button>}
          {hasAlerts && <AlertBell onOpen={() => navigate('/app/my_alerts')} />}
          <button className="icon-btn" title={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label="Toggle dark mode" onClick={() => update({ mode: resolved === 'dark' ? 'light' : 'dark' })}>
            {resolved === 'dark'
              ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z" /></svg>
              : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>}
          </button>
          <button className="icon-btn" title="Customize" aria-label="Customize" onClick={() => setCustomize(true)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
          {session.user.role !== 'Student' && <button className="icon-btn" title="Change password" aria-label="Change password" onClick={() => setPass(true)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4M12 15v2" /></svg>
          </button>}
          {session.user.role !== 'Student' && myOtp && (myOtp.enabled || myOtp.mode !== 'Off') && <button className={`icon-btn ${myOtp.enabled ? 'otp-on' : 'otp-off'}`} title={myOtp.enabled ? 'One-time code (OTP): on' : 'One-time code (OTP): off'} aria-label="One-time code (OTP)" onClick={() => setOtp(true)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4" /></svg>
          </button>}
          <div className="user-chip">
            <span>{session.user.displayName}</span>
            <span className="role">{session.user.role}</span>
          </div>
          <span className="avatar-chip" aria-hidden="true">{initials}</span>
          <button className="btn ghost" onClick={signOut}>Sign out</button>
        </header>
        <main className="content" style={{ '--pg-ico': `"${SCREEN_EMOJI[activeCode] ?? ''}"` }}><AmcBanner /><Outlet /></main>
      </div>
      {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} />}
      {pass && <ChangePasswordDrawer onClose={() => setPass(false)} />}
      {otp && <OtpDrawer onClose={() => setOtp(false)} />}
      {customize && <CustomizePanel onClose={() => setCustomize(false)} />}
      {askAi && <AskAiPanel onClose={() => setAskAi(false)} />}
    </div>
  );
}
