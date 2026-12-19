import StatusScreen from '../components/StatusScreen.jsx';

/** A screen in the menu whose page is not ready, or is temporarily switched off. */
export default function ComingSoon({ screen }) {
  return (
    <StatusScreen kind="maintenance" code="Temporarily unavailable" title={`${screen.screenName} is currently under maintenance`}
      text="This screen is not available right now. Please try again later, or contact the administrator if you need it urgently.">
      <button type="button" className="btn" onClick={() => window.history.back()}>← Go back</button>
      <a className="btn primary" href="/app">Go to my home page</a>
    </StatusScreen>
  );
}