/*
 * Small picture banners for the student screens (pure SVG, no image files): each picture shows what its screen is for.
 *   ExamHallArt      : My Exam Seat  - an exam hall with the board, desks and the student's chair marked.
 *   StudentLeaveArt  : Student Leave - a student with a school bag going home, a calendar with the days off ticked.
 *   LeaveRequestArt  : Leave Request - a leave letter with a calendar, sent for approval.
 */

export function ExamHallArt({ size = 150 }) {
  return (
    <svg className="sa-art" width={size} height={size * 0.75} viewBox="0 0 160 120" role="img" aria-label="Exam hall with desks; your seat is marked">
      <rect x="4" y="6" width="152" height="108" rx="12" fill="#eef6ff" />
      <rect x="30" y="14" width="100" height="22" rx="3" fill="#1f5f3f" />
      <text x="80" y="29" textAnchor="middle" fontSize="9" fill="#d9f99d" fontFamily="sans-serif">EXAM · SILENCE</text>
      {[0, 1].map((r) => [0, 1, 2].map((c) => {
        const x = 18 + c * 46; const y = 48 + r * 32; const mine = r === 1 && c === 1;
        return (
          <g key={`${r}-${c}`}>
            <rect x={x} y={y} width="36" height="10" rx="2" fill="#c08a4e" />
            <rect x={x + 3} y={y + 13} width="12" height="8" rx="2" fill={mine ? '#2563eb' : '#94a3b8'} />
            <rect x={x + 21} y={y + 13} width="12" height="8" rx="2" fill="#94a3b8" />
            {mine && <><circle cx={x + 9} cy={y - 6} r="6" fill="#f59e0b" /><path d={`M${x + 6} ${y - 6} l2 2 l4 -4`} stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" /></>}
          </g>
        );
      }))}
      <rect x="128" y="96" width="18" height="14" rx="2" fill="#8b5e34" /><circle cx="142" cy="103" r="1.3" fill="#fde68a" />
    </svg>
  );
}

export function StudentLeaveArt({ size = 150 }) {
  return (
    <svg className="sa-art" width={size} height={size * 0.75} viewBox="0 0 160 120" role="img" aria-label="A student going home on leave, with a calendar">
      <rect x="4" y="6" width="152" height="108" rx="12" fill="#fff7ed" />
      {/* house */}
      <path d="M96 58 L122 38 L148 58 Z" fill="#ea580c" /><rect x="101" y="57" width="42" height="34" fill="#fed7aa" />
      <rect x="117" y="70" width="10" height="21" fill="#9a3412" /><rect x="105" y="63" width="8" height="8" fill="#fff" /><rect x="131" y="63" width="8" height="8" fill="#fff" />
      {/* calendar */}
      <rect x="14" y="22" width="56" height="50" rx="6" fill="#fff" stroke="#fdba74" strokeWidth="2" />
      <rect x="14" y="22" width="56" height="13" rx="6" fill="#f97316" /><rect x="14" y="29" width="56" height="6" fill="#f97316" />
      <rect x="24" y="17" width="4" height="10" rx="2" fill="#9a3412" /><rect x="56" y="17" width="4" height="10" rx="2" fill="#9a3412" />
      {[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => <rect key={`${c}${r}`} x={20 + c * 12} y={40 + r * 10} width="8" height="7" rx="1.5" fill={r === 1 && c > 0 && c < 3 ? '#22c55e' : '#e2e8f0'} />))}
      {/* student with bag */}
      <circle cx="78" cy="70" r="7" fill="#f2c094" /><path d="M71 66 q7 -9 14 0" fill="#1e293b" />
      <rect x="71" y="78" width="14" height="20" rx="4" fill="#2563eb" /><rect x="66" y="80" width="7" height="12" rx="2" fill="#16a34a" />
      <rect x="72" y="98" width="5" height="12" rx="2" fill="#334155" /><rect x="79" y="98" width="5" height="12" rx="2" fill="#334155" />
      <path d="M90 92 l8 0 m-3 -3 l3 3 l-3 3" stroke="#ea580c" strokeWidth="2" fill="none" strokeLinecap="round" />
      {/* medical cross */}
      <circle cx="40" cy="96" r="11" fill="#fee2e2" /><rect x="37.5" y="89" width="5" height="14" rx="1" fill="#dc2626" /><rect x="33" y="93.5" width="14" height="5" rx="1" fill="#dc2626" />
    </svg>
  );
}

export function LeaveRequestArt({ size = 150 }) {
  return (
    <svg className="sa-art" width={size} height={size * 0.75} viewBox="0 0 160 120" role="img" aria-label="A leave letter with a calendar, sent for approval">
      <rect x="4" y="6" width="152" height="108" rx="12" fill="#eef2ff" />
      {/* letter */}
      <rect x="22" y="16" width="64" height="86" rx="6" fill="#fff" stroke="#c7d2fe" strokeWidth="2" />
      <text x="54" y="31" textAnchor="middle" fontSize="8" fontWeight="700" fill="#4338ca" fontFamily="sans-serif">LEAVE</text>
      {[40, 48, 56, 64].map((y, i) => <rect key={y} x="30" y={y} width={i === 3 ? 30 : 48} height="3.5" rx="1.7" fill="#cbd5e1" />)}
      <path d="M32 84 q6 -8 12 0 t12 0" stroke="#4338ca" strokeWidth="1.8" fill="none" />
      {/* calendar */}
      <rect x="92" y="20" width="46" height="40" rx="5" fill="#fff" stroke="#a5b4fc" strokeWidth="2" />
      <rect x="92" y="20" width="46" height="11" rx="5" fill="#6366f1" /><rect x="92" y="26" width="46" height="5" fill="#6366f1" />
      {[0, 1, 2].map((c) => [0, 1].map((r) => <rect key={`${c}${r}`} x={98 + c * 13} y={36 + r * 10} width="9" height="7" rx="1.5" fill={c === 1 && r === 0 ? '#f59e0b' : '#e0e7ff'} />))}
      {/* approved tick + arrow */}
      <path d="M90 78 h22 m-5 -5 l5 5 l-5 5" stroke="#6366f1" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <circle cx="128" cy="82" r="14" fill="#16a34a" /><path d="M121 82 l5 5 l9 -10" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
