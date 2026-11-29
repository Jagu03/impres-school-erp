import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

/*
 * Clickable dashboard tiles and cards. useGo() gives the address of a screen (with an optional ?query for its filters)
 * only when the signed-in user may open it; DashLink is a link then, and a plain box otherwise (no "No access" page).
 */
export function useGo() {
  const { rights } = useAuth();
  return (code, query = '') => (rights(code) ? `/app/${code.toLowerCase()}${query}` : null);
}

export function DashLink({ to, className = '', title, style, children }) {
  return to
    ? <Link to={to} className={`${className} dash-link`} title={title} style={style}>{children}<span className="dash-go" aria-hidden="true">›</span></Link>
    : <div className={className} style={style}>{children}</div>;
}
