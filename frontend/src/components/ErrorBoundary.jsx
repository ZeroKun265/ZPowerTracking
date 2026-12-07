import { Component } from 'react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="card border-rose-500/50 p-6">
          <h2 className="text-base font-semibold text-rose-300">Something went wrong</h2>
          <p className="mt-1 text-sm text-slate-400">
            {this.state.error?.message || 'An unexpected UI error occurred.'}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="btn btn-primary mt-4"
          >
            Recover view
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
