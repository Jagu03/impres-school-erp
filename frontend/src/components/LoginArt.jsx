/*
 * Illustration of the sign-in pages: a school with students in front and three small cards of what the app shows.
 * Drawn in SVG (no image file to download), in white tones over the coloured panel; the cards float gently.
 */
const CARDS = {
  staff: [
    { x: 18, y: 40, w: 150, title: 'Attendance today', value: '96%', tone: '#16a34a', icon: 'M5 12l4 4 10-10' },
    { x: 360, y: 26, w: 142, title: 'Grade cards', value: 'A+ ready', tone: '#7c3aed', icon: 'M7 4h10v16H7zM10 9h4M10 13h4' },
    { x: 352, y: 236, w: 150, title: 'Timetable', value: '8 periods', tone: '#2563eb', icon: 'M4 6h16v13H4zM4 10h16M9 3v4M15 3v4' },
  ],
  student: [
    { x: 18, y: 40, w: 150, title: 'Homework due', value: '2 today', tone: '#ea580c', icon: 'M5 4h11l3 3v13H5zM9 12h6M9 16h4' },
    { x: 360, y: 26, w: 142, title: 'Maths test', value: '92 / 100', tone: '#16a34a', icon: 'M5 12l4 4 10-10' },
    { x: 352, y: 236, w: 150, title: 'Next event', value: 'Sports day', tone: '#db2777', icon: 'M4 6h16v13H4zM4 10h16M9 3v4M15 3v4' },
  ],
};

function Card({ x, y, w, title, value, tone, icon, delay }) {
  return (
    <g className="la-card" style={{ animationDelay: `${delay}s` }}>
      <rect x={x} y={y} width={w} height="58" rx="14" fill="#ffffff" opacity="0.96" />
      <rect x={x + 12} y={y + 13} width="32" height="32" rx="10" fill={tone} opacity="0.14" />
      <path d={icon} transform={`translate(${x + 16} ${y + 17}) scale(1)`} fill="none" stroke={tone} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <text x={x + 54} y={y + 26} fontSize="11" fill="#64748b" fontWeight="500">{title}</text>
      <text x={x + 54} y={y + 44} fontSize="15" fill="#0f172a" fontWeight="700">{value}</text>
    </g>
  );
}

function Child({ x, scale = 1, shirt, bag }) {
  return (
    <g transform={`translate(${x} 0) scale(${scale})`} className="la-child">
      <rect x="-13" y="276" width="26" height="40" rx="10" fill={shirt} />
      <rect x="9" y="281" width="10" height="24" rx="4" fill={bag} />
      <circle cx="0" cy="262" r="12" fill="#fde2c8" />
      <path d="M-12 259a12 12 0 0 1 24 0c-4-4-9-6-12-6s-8 2-12 6z" fill="#3b2f2f" />
      <rect x="-10" y="314" width="7" height="18" rx="3" fill="#1e293b" />
      <rect x="3" y="314" width="7" height="18" rx="3" fill="#1e293b" />
    </g>
  );
}

export default function LoginArt({ student = false }) {
  const cards = student ? CARDS.student : CARDS.staff;
  return (
    <svg className="login-art" viewBox="0 0 520 360" role="img" aria-label="A school building with students and cards showing attendance, grades and timetable">
      <defs>
        <linearGradient id="la-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" stopOpacity="0.34" /><stop offset="1" stopColor="#ffffff" stopOpacity="0.16" /></linearGradient>
        <linearGradient id="la-roof" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" stopOpacity="0.5" /><stop offset="1" stopColor="#ffffff" stopOpacity="0.26" /></linearGradient>
      </defs>
      {/* sun and ground */}
      <circle cx="260" cy="120" r="96" fill="#ffffff" opacity="0.08" />
      <ellipse cx="260" cy="334" rx="250" ry="22" fill="#ffffff" opacity="0.12" />
      {/* trees */}
      <g opacity="0.9">
        <rect x="74" y="262" width="8" height="62" rx="3" fill="#ffffff" opacity="0.35" />
        <circle cx="78" cy="246" r="30" fill="#ffffff" opacity="0.22" /><circle cx="62" cy="262" r="20" fill="#ffffff" opacity="0.18" />
        <rect x="440" y="268" width="8" height="56" rx="3" fill="#ffffff" opacity="0.35" />
        <circle cx="444" cy="252" r="26" fill="#ffffff" opacity="0.22" /><circle cx="462" cy="266" r="17" fill="#ffffff" opacity="0.18" />
      </g>
      {/* school */}
      <g>
        <rect x="148" y="176" width="224" height="148" rx="6" fill="url(#la-wall)" />
        <path d="M134 182 260 112l126 70z" fill="url(#la-roof)" />
        <rect x="226" y="150" width="68" height="174" rx="4" fill="#ffffff" opacity="0.2" />
        <path d="M218 156 260 128l42 28z" fill="#ffffff" opacity="0.42" />
        <circle cx="260" cy="176" r="14" fill="#ffffff" opacity="0.85" />
        <path d="M260 168v8l6 4" stroke="#334155" strokeWidth="2" fill="none" strokeLinecap="round" />
        <rect x="244" y="268" width="32" height="56" rx="16" fill="#ffffff" opacity="0.55" />
        {[164, 196, 310, 342].map((x) => <g key={x}><rect x={x} y="206" width="18" height="22" rx="3" fill="#ffffff" opacity="0.5" /><rect x={x} y="250" width="18" height="22" rx="3" fill="#ffffff" opacity="0.5" /></g>)}
        <rect x="140" y="320" width="240" height="6" rx="3" fill="#ffffff" opacity="0.45" />
        <rect x="259" y="74" width="2.5" height="56" fill="#ffffff" opacity="0.7" />
        <path className="la-flag" d="M261.5 76h30l-7 8 7 8h-30z" fill="#ffffff" opacity="0.85" />
      </g>
      {/* students */}
      <Child x={196} shirt="#f97316" bag="#1d4ed8" />
      <Child x={326} scale={0.9} shirt="#22c55e" bag="#7c3aed" />
      {/* cards */}
      {cards.map((c, i) => <Card key={c.title} {...c} delay={i * 0.8} />)}
    </svg>
  );
}
