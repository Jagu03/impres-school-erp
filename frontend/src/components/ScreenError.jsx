import { Component } from 'react';

/** A screen that fails shows this instead of leaving the whole application blank. */
export default class ScreenError extends Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error) { console.error(error); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card">
        <h2>This screen could not be shown</h2>
        <p>Refresh the page. If it happens again, tell the administrator which screen it was.</p>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>Refresh</button>
      </div>
    );
  }
}
