import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="error-boundary">
          <h2>The interface hit an error</h2>
          <pre>{String(this.state.error.stack ?? this.state.error)}</pre>
          <button onClick={() => window.location.reload()}>Reload the interface</button>
        </div>
      );
    }
    return this.props.children;
  }
}
