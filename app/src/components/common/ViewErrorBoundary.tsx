import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';

interface ViewErrorBoundaryProps {
  title: string;
  children: React.ReactNode;
}

interface ViewErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ViewErrorBoundary extends React.Component<
  ViewErrorBoundaryProps,
  ViewErrorBoundaryState
> {
  constructor(props: ViewErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ViewErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred while rendering this view.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ViewErrorBoundary:${this.props.title}]`, error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full max-w-2xl mx-auto my-12 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-8 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-rose-500/15 text-rose-600 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-foreground">{this.props.title} failed to load</h2>
            <p className="text-xs text-muted-foreground max-w-md mx-auto select-text">
              {this.state.message}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </Button>
        </div>
      );
    }
    return this.props.children;
  }
}
