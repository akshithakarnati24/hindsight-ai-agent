import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Safe logging only: no tokens, request bodies or secrets.
    console.error('[ui] Unhandled render error', { message: error.message.slice(0, 200), component: info.componentStack?.split('\n')[1]?.trim().slice(0, 120) });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-page p-6">
        <div className="card w-full max-w-md p-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-critical">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-ink">This screen hit an unexpected error</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Your data was not changed. Reload the page to continue. If the problem repeats, check the server health on the Settings page.
          </p>
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-ink-muted break-words">{this.state.error.message.slice(0, 200)}</p>
          <button type="button" className="btn-primary mt-5" onClick={() => window.location.reload()}>
            <RefreshCw className="h-4 w-4" /> Reload CONNECT AI
          </button>
        </div>
      </div>
    );
  }
}
