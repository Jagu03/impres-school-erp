import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import Drawer from './Drawer.jsx';
import { GUIDES } from '../guides.js';

/** Links to other screens (plain text when the login cannot open one). */
export function ScreenLinks({ codes, onGo }) {
  const { rights } = useAuth();
  return <div className="hw-quick">{codes.map((c) => { const r = rights(c); return r ? <Link key={c} className="chip" to={`/app/${c.toLowerCase()}`} onClick={onGo}>{r.screenName} →</Link> : null; })}</div>;
}

/** The ⓘ button of a screen: what it is for, what must exist first, the steps, what to verify. */
export default function ScreenGuide({ code, name }) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const guide = GUIDES[code];
  if (!guide) return null;
  const student = session.user.role === 'Student';
  const steps = student && guide.student ? guide.student : guide.steps;
  const close = () => setOpen(false);
  // a portal: the top bar's blur would otherwise clip the panel
  return (
    <>
      <button type="button" className="sg-info" onClick={() => setOpen(true)} title={`How to use ${name}`} aria-label={`Information: how to use ${name}`}>i</button>
      {open && createPortal(
        <Drawer kicker="How to use" title={name} onClose={close} footer={<><div className="spacer" /><button type="button" className="btn primary" onClick={close}>Close</button></>}>
          <p>{guide.what}</p>
          {!student && guide.before.length > 0 && <><div className="lp-sec">Before you start</div><ul className="gd-list need">{guide.before.map((x) => <li key={x}>{x}</li>)}</ul></>}
          <div className="lp-sec">Steps</div><ol className="gd-steps">{steps.map((x) => <li key={x}>{x}</li>)}</ol>
          {!student && guide.check.length > 0 && <><div className="lp-sec">Check / why it may be refused</div><ul className="gd-list">{guide.check.map((x) => <li key={x}>{x}</li>)}</ul></>}
          {!student && guide.next.length > 0 && <><div className="lp-sec">Related screens</div><ScreenLinks codes={guide.next} onGo={close} /></>}
        </Drawer>, document.body,
      )}
    </>
  );
}
