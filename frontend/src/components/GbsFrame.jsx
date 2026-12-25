import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTheme } from '../theme.jsx';
import { BRAND, DESIGNER, INSTITUTION } from '../portal.jsx';

/*
 * GBS Educational Institutions / EduSchool look for the start page and every sign-in page:
 * a white header card (logo, crest, institution name, badge, book shelf), the page card (blue panel + form),
 * and the "Designed By" footer. Logo files: public/brand/edulibrary-logo.png and gbs-mark.png.
 */
export const LOGO = '/brand/edulibrary-logo.png';
export const MARK = '/brand/gbs-mark.png';

/** EduSchool logo: the GBS mark with the EduSchool name and tag line under it (the old image had the EduLibrary name built in). */
export function BrandLogo({ className = '' }) {
  return (
    <span className={`gbs-logo ${className}`} role="img" aria-label={BRAND}>
      <img src={MARK} alt="" />
      <b><i>Edu</i>School</b>
      <small>Smart Education. Better Future.</small>
    </span>
  );
}

const moon = 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z';
const sun = 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z';
const icon = (d, size = 18) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

export function ThemeButton({ className = '' }) {
  const { resolved, update } = useTheme();
  return (
    <button type="button" className={`icon-btn gbs-theme ${className}`} aria-label="Toggle dark mode" onClick={() => update({ mode: resolved === 'dark' ? 'light' : 'dark' })}>
      {icon(resolved === 'dark' ? sun : moon)}
    </button>
  );
}

/** Round crest with the GBS mark and the institution name around it. */
function Crest() {
  return (
    <svg className="gbs-crest" viewBox="0 0 120 120" aria-hidden="true">
      <defs><path id="gbs-ring" d="M60 60m-44 0a44 44 0 1 1 88 0a44 44 0 1 1-88 0" /></defs>
      <circle cx="60" cy="60" r="57" fill="#fff" stroke="#123a8c" strokeWidth="3" />
      <circle cx="60" cy="60" r="35" fill="#eef4ff" stroke="#123a8c" strokeWidth="1.5" />
      <text fontSize="9.2" fontWeight="700" fill="#123a8c" letterSpacing="1.3"><textPath href="#gbs-ring">GBS EDUCATIONAL INSTITUTIONS ★ SMART EDUCATION ★</textPath></text>
      <image href={MARK} x="33" y="38" width="54" height="40" />
      <path d="M44 84q16 8 32 0" fill="none" stroke="#123a8c" strokeWidth="1.5" />
    </svg>
  );
}

/** Gold "Excellence in Education" seal. */
function Seal() {
  const rays = Array.from({ length: 28 }, (_, i) => i * (360 / 28));
  return (
    <svg className="gbs-seal" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <radialGradient id="gbs-gold" cx=".4" cy=".35" r=".75"><stop offset="0" stopColor="#ffe9a8" /><stop offset=".55" stopColor="#e3ad2f" /><stop offset="1" stopColor="#a8720f" /></radialGradient>
        <path id="gbs-seal-top" d="M22 60a38 38 0 0 1 76 0" /><path id="gbs-seal-bot" d="M26 64a34 34 0 0 0 68 0" />
      </defs>
      {rays.map((r) => <path key={r} d="M60 3l4 10h-8z" fill="#c8901c" transform={`rotate(${r} 60 60)`} />)}
      <circle cx="60" cy="60" r="49" fill="url(#gbs-gold)" stroke="#8a5d0b" strokeWidth="1.5" />
      <circle cx="60" cy="60" r="41" fill="none" stroke="#fff3c4" strokeWidth="1" strokeDasharray="2 2.5" />
      <text fontSize="10.5" fontWeight="800" fill="#5b3a05" letterSpacing="1.2"><textPath href="#gbs-seal-top" startOffset="50%" textAnchor="middle">EXCELLENCE</textPath></text>
      <text fontSize="9.5" fontWeight="800" fill="#5b3a05" letterSpacing="1"><textPath href="#gbs-seal-bot" startOffset="50%" textAnchor="middle">IN EDUCATION</textPath></text>
      <path d="M46 52h12v16H46zM62 52h12v16H62z" fill="#5b3a05" opacity=".85" /><path d="M60 50v20" stroke="#fff3c4" strokeWidth="1.4" />
      <text x="60" y="80" fontSize="8" textAnchor="middle" fill="#5b3a05">★ ★ ★</text>
    </svg>
  );
}

const BOOKS = [
  ['#1e3a8a', 12, 78], ['#b91c1c', 14, 88], ['#0f766e', 11, 70], ['#7c3aed', 13, 84], ['#ea580c', 10, 74], ['#15803d', 14, 90],
  ['#be185d', 12, 80], ['#0e7490', 11, 72], ['#ca8a04', 13, 86], ['#1d4ed8', 12, 76], ['#dc2626', 10, 82], ['#4d7c0f', 14, 88],
  ['#9333ea', 11, 74], ['#0369a1', 13, 84], ['#c2410c', 12, 78], ['#047857', 11, 86],
];
/** Book shelf drawn with SVG (one row of coloured spines, the last one leaning). */
function Shelf() {
  let x = 6;
  return (
    <svg className="gbs-shelf" viewBox="0 0 230 104" aria-hidden="true">
      {BOOKS.map(([c, w, h], i) => {
        const el = (
          <g key={i} transform={i === BOOKS.length - 1 ? `rotate(14 ${x} 96)` : undefined}>
            <rect x={x} y={96 - h} width={w} height={h} rx="1.5" fill={c} />
            <rect x={x} y={96 - h + 8} width={w} height="3" fill="#fff" opacity=".35" />
            <rect x={x} y={92 - 10} width={w} height="2" fill="#000" opacity=".18" />
          </g>
        );
        x += w + 1.2;
        return el;
      })}
      <rect x="0" y="96" width="230" height="7" rx="1.5" fill="#a1683a" /><rect x="0" y="96" width="230" height="2" fill="#c98e5a" />
    </svg>
  );
}

/** Banner in the middle of the app's top bar: crest (or the school's own logo), school name, "School Management System", seal. */
export function TopBanner({ name, logo }) {
  if (!name) return null;
  return (
    <div className="tb-banner" aria-label={name}>
      {logo ? <img className="tb-banner-logo" src={logo} alt="" /> : <Crest />}
      <div className="tb-banner-name">
        <b title={name}>{name}</b>
        <span><i aria-hidden="true" />School Management System<i aria-hidden="true" /></span>
      </div>
      <Seal />
    </div>
  );
}

/** White header card: logo, crest, institution name with tag lines, seal and shelf. */
export function BrandHeader() {
  return (
    <header className="gbs-head">
      <BrandLogo className="gbs-head-logo" />
      <span className="gbs-head-rule" aria-hidden="true"><svg width="20" height="16" viewBox="0 0 24 18"><path d="M12 17C7 13 2 12 1 6c4 0 8 2 11 7 3-5 7-7 11-7-1 6-6 7-11 11z" fill="#1aa3d9" /></svg></span>
      <Crest />
      <div className="gbs-head-name">
        <h1>{INSTITUTION}</h1>
        <p>Committed to Knowledge <span aria-hidden="true">|</span> Empowering Future</p>
        <div className="gbs-head-tag"><i aria-hidden="true" />Learn <b aria-hidden="true">•</b> Discover <b aria-hidden="true">•</b> Grow<i aria-hidden="true" /></div>
      </div>
      <Seal />
      <Shelf />
    </header>
  );
}

export function BrandFoot() {
  return <footer className="gbs-foot">Designed By: {DESIGNER} © {new Date().getFullYear()} All Rights Reserved.</footer>;
}

/** Page frame: dark library backdrop, header card, children, footer. No theme switch here: the sign-in pages stay simple (ThemeButton is kept for later). */
export function BrandPage({ children, className = '' }) {
  return (
    <div className={`gbs-page ${className}`}>
      <div className="gbs-wrap">
        <BrandHeader />
        {children}
      </div>
      <BrandFoot />
    </div>
  );
}

/** Desk with books, a plant and an open book (the picture in the blue panel). */
function DeskArt() {
  return (
    <svg className="gbs-desk" viewBox="0 0 320 240" aria-hidden="true">
      <defs>
        <linearGradient id="gbs-desk-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f5efe6" /><stop offset="1" stopColor="#dccfbd" /></linearGradient>
        <linearGradient id="gbs-shelf-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c8b79f" /><stop offset="1" stopColor="#8d7a62" /></linearGradient>
      </defs>
      <rect x="40" y="10" width="280" height="150" rx="10" fill="url(#gbs-shelf-bg)" opacity=".55" />
      {[0, 1, 2].map((r) => <g key={r}>{Array.from({ length: 18 }, (_, i) => <rect key={i} x={52 + i * 14.5} y={22 + r * 44} width="11" height={34 - (i * 7 + r * 3) % 9} fill={['#3b5ba5', '#a33', '#386', '#c84', '#557', '#933', '#48a'][(i + r * 2) % 7]} opacity=".6" />)}<rect x="44" y={58 + r * 44} width="272" height="4" fill="#6b5640" opacity=".6" /></g>)}
      <path d="M0 170q160-26 320 0v70H0z" fill="url(#gbs-desk-top)" />
      <rect x="150" y="150" width="120" height="16" rx="2" fill="#1d4ed8" /><rect x="150" y="150" width="120" height="3" fill="#fff" opacity=".5" />
      <rect x="158" y="134" width="108" height="16" rx="2" fill="#ea580c" /><rect x="158" y="134" width="108" height="3" fill="#fff" opacity=".5" />
      <rect x="152" y="118" width="114" height="16" rx="2" fill="#2563eb" /><rect x="152" y="118" width="114" height="3" fill="#fff" opacity=".5" />
      <path d="M196 118c-6-28 4-44 14-50M210 118c0-26 14-40 26-42M204 118c-14-18-30-22-40-20" stroke="#2f7d32" strokeWidth="3" fill="none" />
      {[[206, 72, -30], [234, 78, 20], [168, 98, -60], [214, 88, 10], [190, 84, -40], [226, 96, 40], [200, 100, -10]].map(([x, y, r], i) => <ellipse key={i} cx={x} cy={y} rx="13" ry="6" fill={i % 2 ? '#3aa04a' : '#2f8a3c'} transform={`rotate(${r} ${x} ${y})`} />)}
      <path d="M190 104h40l-6 16h-28z" fill="#f5f5f4" stroke="#d6d3d1" />
      <path d="M40 200q40-16 80-4q40-12 80 4v8q-40-14-80-4q-40-10-80 4z" fill="#fff" stroke="#d6d3d1" />
      <path d="M120 196v10" stroke="#cbd5e1" />
      {[0, 1, 2, 3].map((i) => <path key={i} d={`M${54 + i * 2} ${198 - i * 2}q26-8 56-2M${132 + i * 2} ${194 + i * 0}q26-6 56 4`} stroke="#cbd5e1" strokeWidth="1" fill="none" />)}
    </svg>
  );
}

/** One child: feet at (0,0), about 125 units tall. Drawn flat so it stays sharp at any size. */
function Kid({ x, y = 0, s = 1, skin, hair, shirt, pants, bag, girl = false, wave = false, book = null }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="0" cy="0" rx="20" ry="4" fill="#000" opacity=".12" />
      <rect x="-21" y="-80" width="11" height="32" rx="4" fill={bag} />
      <rect x="-10" y="-42" width="7" height="38" rx="3" fill={girl ? skin : pants} />
      <rect x="3" y="-42" width="7" height="38" rx="3" fill={girl ? skin : pants} />
      {girl && <><rect x="-10" y="-18" width="7" height="14" rx="2" fill="#fff" /><rect x="3" y="-18" width="7" height="14" rx="2" fill="#fff" /></>}
      <ellipse cx="-7" cy="-3" rx="8" ry="4" fill="#1f2937" /><ellipse cx="7" cy="-3" rx="8" ry="4" fill="#1f2937" />
      {girl && <path d="M-17 -50h34l6 16h-46z" fill={pants} />}
      <rect x="-16" y="-84" width="32" height={girl ? 38 : 46} rx="10" fill={shirt} />
      <path d="M-6 -84l6 8 6-8" fill="#fff" opacity=".9" />
      <path d="M-12 -82l2 26M12 -82l-2 26" stroke={bag} strokeWidth="3.5" strokeLinecap="round" />
      <path d="M-15 -76L-24 -52" stroke={shirt} strokeWidth="8" strokeLinecap="round" /><circle cx="-25" cy="-49" r="4.5" fill={skin} />
      {wave
        ? <><path d="M15 -76L27 -98" stroke={shirt} strokeWidth="8" strokeLinecap="round" /><circle cx="28" cy="-102" r="4.5" fill={skin} /></>
        : <><path d="M15 -76L23 -54" stroke={shirt} strokeWidth="8" strokeLinecap="round" /><circle cx="24" cy="-50" r="4.5" fill={skin} /></>}
      {book && <><rect x="16" y="-62" width="18" height="22" rx="2" fill={book} transform="rotate(-12 25 -51)" /><rect x="18" y="-60" width="3" height="18" fill="#fff" opacity=".6" transform="rotate(-12 25 -51)" /></>}
      <rect x="-4" y="-92" width="8" height="9" fill={skin} />
      {girl && <><circle cx="-18" cy="-100" r="7" fill={hair} /><circle cx="18" cy="-100" r="7" fill={hair} /><circle cx="-14" cy="-107" r="3" fill="#ec4899" /><circle cx="14" cy="-107" r="3" fill="#ec4899" /></>}
      <circle cx="0" cy="-105" r="17" fill={skin} />
      <path d={girl ? 'M-18 -104a18 18 0 0 1 36 0q-10-10-18-6q-8-4-18 6z' : 'M-17 -106a17 17 0 0 1 34 0q-6-5-14-3q-6-6-20 3z'} fill={hair} />
      <circle cx="-6" cy="-103" r="2.2" fill="#1f2937" /><circle cx="6" cy="-103" r="2.2" fill="#1f2937" />
      <circle cx="-10" cy="-97" r="3" fill="#fb7185" opacity=".35" /><circle cx="10" cy="-97" r="3" fill="#fb7185" opacity=".35" />
      <path d="M-6 -96q6 6 12 0" stroke="#7c2d12" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </g>
  );
}

/** Happy school children in front of the school (the picture in the blue panel). */
function KidsArt() {
  return (
    <svg className="gbs-kids" viewBox="0 0 340 250" aria-hidden="true">
      <defs>
        <radialGradient id="gbs-kids-bg" cx=".5" cy=".55" r=".6"><stop offset="0" stopColor="#ffffff" stopOpacity=".35" /><stop offset="1" stopColor="#ffffff" stopOpacity="0" /></radialGradient>
        <linearGradient id="gbs-kids-grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4ade80" /><stop offset="1" stopColor="#16a34a" /></linearGradient>
      </defs>
      <circle cx="175" cy="130" r="125" fill="url(#gbs-kids-bg)" />
      <circle cx="290" cy="40" r="20" fill="#fcd34d" /><circle cx="290" cy="40" r="28" fill="#fcd34d" opacity=".25" />
      <path d="M40 58a14 14 0 0 1 26-6a11 11 0 0 1 18 9h-50a8 8 0 0 1 6-3z" fill="#fff" opacity=".85" />
      <path d="M230 90a12 12 0 0 1 22-5a9 9 0 0 1 15 8h-42a7 7 0 0 1 5-3z" fill="#fff" opacity=".7" />
      {/* the school */}
      <g opacity=".95">
        <rect x="110" y="88" width="130" height="100" rx="4" fill="#fde7c7" />
        <path d="M100 92l75-40 75 40z" fill="#dc2626" />
        <rect x="160" y="66" width="30" height="24" fill="#fff7ed" /><circle cx="175" cy="78" r="8" fill="#fff" stroke="#9a3412" strokeWidth="1.5" /><path d="M175 73v5l3 2" stroke="#9a3412" strokeWidth="1.5" fill="none" />
        <path d="M175 52V30" stroke="#78350f" strokeWidth="2" /><path d="M175 30h18l-4 5 4 5h-18z" fill="#f59e0b" />
        {[124, 146, 194, 216].map((x) => <rect key={x} x={x} y="104" width="14" height="16" rx="2" fill="#60a5fa" stroke="#fff" strokeWidth="2" />)}
        {[124, 216].map((x) => <rect key={x} x={x} y="136" width="14" height="16" rx="2" fill="#60a5fa" stroke="#fff" strokeWidth="2" />)}
        <rect x="162" y="140" width="26" height="48" rx="12" fill="#92400e" /><circle cx="182" cy="166" r="2" fill="#fcd34d" />
      </g>
      <path d="M0 210q170-40 340 0v40H0z" fill="url(#gbs-kids-grass)" />
      {[[30, 214], [316, 214], [96, 204], [260, 204]].map(([x, yy]) => <g key={x}><circle cx={x} cy={yy - 18} r="14" fill="#22c55e" /><circle cx={x + 9} cy={yy - 24} r="10" fill="#16a34a" /><rect x={x - 2} y={yy - 8} width="4" height="12" fill="#78350f" /></g>)}
      <Kid x={78} y={236} s={0.9} skin="#c68a5e" hair="#1f2937" shirt="#f97316" pants="#1e3a8a" bag="#0ea5e9" wave />
      <Kid x={140} y={240} s={1.02} skin="#e0ac7e" hair="#3b2416" shirt="#ffffff" pants="#7c3aed" bag="#ef4444" girl book="#2563eb" />
      <Kid x={205} y={240} s={1.05} skin="#a86b45" hair="#111827" shirt="#22c55e" pants="#334155" bag="#f59e0b" wave />
      <Kid x={268} y={236} s={0.92} skin="#f1c39a" hair="#7c2d12" shirt="#facc15" pants="#db2777" bag="#6366f1" girl wave />
    </svg>
  );
}

/**
 * Sign-in page in the GBS look. `info` = { kicker, smart, features: [[title, sub, iconPath]] } for the blue panel.
 */
/**
 * On laptops and desktops the form never scrolls: when it is taller than the space beside the blue panel
 * (field errors, the Staff / Student switch, a short window) it is scaled down just enough to fit, and centred.
 */
function useFitForm() {
  const side = useRef(null);
  const wrap = useRef(null);
  useLayoutEffect(() => {
    const s = side.current; const w = wrap.current;
    if (!s || !w || typeof ResizeObserver !== 'function') return undefined;
    const wide = matchMedia('(min-width: 901px)');
    const fit = () => {
      w.style.transform = ''; w.style.marginTop = ''; w.style.marginBottom = '';
      if (!wide.matches) return;
      const cs = getComputedStyle(s);
      const room = s.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const need = w.offsetHeight;
      if (need <= room || room <= 0) return;
      const k = Math.max(0.6, room / need);
      w.style.transformOrigin = 'top center';
      w.style.transform = `scale(${k})`;
      w.style.marginBottom = `${-(need - need * k)}px`;   // give back the space the scaled form no longer uses
    };
    const ro = new ResizeObserver(fit);
    ro.observe(s); ro.observe(w);
    wide.addEventListener?.('change', fit);
    fit();
    return () => { ro.disconnect(); wide.removeEventListener?.('change', fit); };
  }, []);
  return [side, wrap];
}

export function GbsShell({ info, children, wide = false }) {
  const [sideRef, wrapRef] = useFitForm();
  return (
    <BrandPage>
      <main className="gbs-card">
        <section className="gbs-side">
          <span className="gbs-dots" aria-hidden="true" />
          <div className="gbs-side-brand"><img src={MARK} alt="" /><span><b>Edu</b>School</span></div>
          <p className="gbs-kicker">{info.kicker}</p>
          <h2 className="gbs-headline">Smart {info.smart} for <br />Modern <em>Institutions</em></h2>
          <ul className="gbs-feats">
            {info.features.map(([t, s, d]) => <li key={t}><span className="gbs-feat-ico">{icon(d, 19)}</span><span><b>{t}</b><small>{s}</small></span></li>)}
          </ul>
          <KidsArt />
          <svg className="gbs-wave" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden="true"><path d="M0 60C120 10 240 90 380 50S560 20 600 40V90H0z" fill="rgba(255,255,255,.14)" /><path d="M0 74C150 34 260 96 400 66S560 50 600 60V90H0z" fill="rgba(120,200,255,.25)" /></svg>
        </section>
        <section className="gbs-form-side" ref={sideRef}>
          <div className={`gbs-form-wrap ${wide ? 'wide' : ''}`} ref={wrapRef}>{children}</div>
        </section>
      </main>
    </BrandPage>
  );
}

/** Top of a sign-in card: small logo, "Welcome Back" and the line under it. */
export function GbsCardHead({ title = 'Welcome Back', text }) {
  return (
    <div className="gbs-card-head">
      <BrandLogo className="gbs-card-logo" />
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  );
}

/** "or" line and the Back to Home button under a sign-in form. */
export function BackHome() {
  return (
    <>
      <div className="gbs-or"><span>or</span></div>
      <Link to="/" className="gbs-home">{icon('M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', 17)} Back to Home</Link>
    </>
  );
}

export const ARROW = icon('M5 12h14M13 6l6 6-6 6', 18);
