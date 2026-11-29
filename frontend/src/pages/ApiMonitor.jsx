import { api, errorText } from '../api.js';
import ApiMonitorView from '../components/ApiMonitorView.jsx';
import IpControlView from '../components/IpControlView.jsx';

/** API requests of this school: live numbers, history, IP addresses, slow requests. */
export function ApiMonitor() {
  return <><div className="page-head"><h2>API Monitor</h2></div><ApiMonitorView http={api} base="/monitor" errText={errorText} /></>;
}

/** Addresses approved for this school's admin areas, and its block list. */
export function IpControl({ rights }) {
  return <><div className="page-head"><h2>IP Control</h2></div><IpControlView http={api} base="/ip-rules" errText={errorText} canAdd={!!rights?.canAdd} canEdit={!!rights?.canEdit} canDelete={!!rights?.canDelete} /></>;
}
