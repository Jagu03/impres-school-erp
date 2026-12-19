import { Component } from 'react';
import StatusScreen from './StatusScreen.jsx';

/** A screen that fails shows this instead of leaving the whole application blank. */
export default class ScreenError extends Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error) { console.error(error); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <StatusScreen kind="error" code="Something went wrong" title="This screen could not be shown"
        text="Please try again. If it happens again, tell the administrator which screen it was and what you pressed.">
        <button type="button" className="btn" onClick={() => this.setState({ failed: false })}>Try again</button>
        <button type="button" className="btn primary" onClick={() => window.location.reload()}>↻ Refresh the page</button>
      </StatusScreen>
    );
  }
}