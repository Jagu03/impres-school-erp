export default function ComingSoon({ screen }) {
  return (
    <div className="card">
      <h2>{screen.screenName}</h2>
      <p>This screen is planned. Its database table is ready and it already appears in Screen Rights,
        so access can be set up before the page is built.</p>
      <p className="muted small">Screen code: {screen.screenCode}</p>
    </div>
  );
}
