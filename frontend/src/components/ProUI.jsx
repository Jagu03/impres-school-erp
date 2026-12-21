/*
 * The professional look (class "ui-pro" on a page; styles at the end of styles.css, "Professional look"):
 *   one accent colour (--primary), neutral surfaces and text, and colour only where it means something:
 *   red = a problem to act on, amber = waiting, green = done.
 * Used by Teacher-Subject Allotment, Alternative Timetable, Lesson Plans and Medical Register.
 */

/** Page header: small section label, title, one line of help, and the page's main buttons on the right. */
export function ProHead({ kicker, title, text, children }) {
  return (
    <header className="pro-head">
      <div className="pro-head-text">
        {kicker && <div className="pro-kicker">{kicker}</div>}
        <h2>{title}</h2>
        {text && <p>{text}</p>}
      </div>
      {children && <div className="pro-head-side">{children}</div>}
    </header>
  );
}

/**
 * Summary tiles that also filter: [{ key, label, value, tone, on, onClick, hint }].
 * tone: '' (neutral) | 'bad' | 'warn' | 'ok' — the number takes that colour only when it is above 0.
 */
export function ProTiles({ items }) {
  return (
    <div className="pro-tiles" role="group" aria-label="Summary">
      {items.map((t) => {
        const Tag = t.onClick ? 'button' : 'div';
        return (
          <Tag key={t.key} {...(t.onClick ? { type: 'button', onClick: t.onClick, 'aria-pressed': !!t.on } : {})}
            className={`pro-tile ${t.on ? 'on' : ''} ${t.tone && Number(t.value) > 0 ? `t-${t.tone}` : ''}`} title={t.hint}>
            <span className="pro-tile-label">{t.label}</span>
            <b className="pro-tile-value">{t.value}</b>
          </Tag>
        );
      })}
    </div>
  );
}

/** Initials in a quiet circle (teachers). */
export const initials = (n = '') => n.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
