import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  fallback?: ReactNode;
  resetKey?: string | number | null;
};

type State = {
  hasError: boolean;
};

/** Isolates unexpected render exceptions inside rich artifact / diagram / markdown blocks. */
export class RenderErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidUpdate(prevProps: Props) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Emit structured client error name only (never raw error.message or unrelated API trace IDs).
    console.error("[conclave.ui.render_error]", {
      name: error?.name ?? "Error",
      componentStack: info?.componentStack?.slice(0, 600),
    });
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? <div className="alert-box" role="alert">Could not render this block.</div>;
    }
    return this.props.children;
  }
}
