import { useEffect } from 'react';

/**
 * Side-panel form used across the app (same look as the master screens).
 *   <Drawer title="Edit user" kicker="User Management" onClose={…} onSubmit={…} footer={<buttons/>}>fields</Drawer>
 * Esc or a click on the dimmed page calls onClose (which can ask before discarding changes).
 */
export default function Drawer({ title, kicker, onClose, onSubmit, footer, children, wide = false }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.swal2-container')) onClose?.(); };
    document.addEventListener('keydown', onKey);
    document.body.classList.add('drawer-open');
    return () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('drawer-open'); };
  }, [onClose]);

  const Tag = onSubmit ? 'form' : 'div';
  return (
    <div className="drawer-wrap" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <Tag className={`drawer ${wide ? 'wide' : ''}`} onSubmit={onSubmit} noValidate={onSubmit ? true : undefined} role="dialog" aria-modal="true" aria-labelledby="drawer-title">
        <header className="drawer-head">
          <div>
            {kicker && <span className="drawer-kicker">{kicker}</span>}
            <h3 id="drawer-title">{title}</h3>
          </div>
          <button type="button" className="drawer-x" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="drawer-body">{children}</div>
        {footer && <footer className="drawer-foot">{footer}</footer>}
      </Tag>
    </div>
  );
}
