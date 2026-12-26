import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface RouteErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class RouteErrorBoundary extends React.Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unable to load this view.',
    };
  }

  componentDidUpdate(prevProps: RouteErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="card" style={{ maxWidth: 520, margin: '36px auto', textAlign: 'center', padding: 28 }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: 'var(--danger-soft)',
            color: 'var(--danger-ink)',
            display: 'grid',
            placeItems: 'center',
            margin: '0 auto 12px',
          }}
        >
          <AlertTriangle size={20} />
        </div>
        <h3 style={{ fontSize: 16, fontWeight: 700 }}>Failed to load page</h3>
        <p className="text-sm text-muted mt-2" style={{ lineHeight: 1.55 }}>
          {this.state.message}
        </p>
        <div className="flex-row" style={{ justifyContent: 'center', gap: 10, marginTop: 16 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => this.setState({ hasError: false, message: '' })}
          >
            <RefreshCw size={14} /> Retry
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => window.location.reload()}
          >
            Reload App
          </button>
        </div>
      </div>
    );
  }
}
