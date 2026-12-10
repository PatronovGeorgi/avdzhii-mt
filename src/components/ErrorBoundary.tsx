import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Shows „Нещо се обърка“ + error text instead of a white screen. */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-3xl bg-red-50 border border-red-100 p-5">
          <p className="font-semibold text-red-700">Нещо се обърка.</p>
          <p className="mt-1 text-xs text-stone-400">{this.state.error.message}</p>
          <button
            onClick={() => this.setState({ error: null })}
            className="mt-3 rounded-2xl bg-red-100 px-4 py-2 text-sm font-semibold text-red-700 transition active:scale-95"
          >
            Опитайте отново
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
