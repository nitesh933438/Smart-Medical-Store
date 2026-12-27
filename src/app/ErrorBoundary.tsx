import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "An unexpected error occurred.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Application render error:", error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="sms-gate-page" role="alert">
        <div className="sms-gate-card is-narrow">
          <h2>Something went wrong</h2>
          <p>{this.state.message}</p>
          <button
            type="button"
            className="sms-btn-primary"
            onClick={this.handleReload}
          >
            Reload app
          </button>
        </div>
      </div>
    );
  }
}

interface ModuleErrorBoundaryProps {
  resetKey: string;
  title?: string;
  description?: string;
  retryLabel?: string;
  reloadLabel?: string;
  children: ReactNode;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Isolates lazy-chunk load errors (e.g., offline uncached module or post-deploy
 * chunk hash update) without crashing the application shell.
 */
export class ModuleErrorBoundary extends Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  state: ModuleErrorBoundaryState = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): ModuleErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Module failed to load.",
    };
  }

  componentDidUpdate(prevProps: ModuleErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: "" });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Module load error:", error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: "" });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <section className="panel" role="alert">
        <div className="panel-heading">
          <div>
            <h2>{this.props.title ?? "Could not load this module"}</h2>
            <p>
              {this.props.description ??
                "The app may have been updated or this module is not cached offline yet. Reload once online to refresh."}
            </p>
          </div>
        </div>
        <div className="sms-banner tone-error">
          <div className="sms-banner-body">
            <div className="sms-banner-text">{this.state.message}</div>
          </div>
          <div className="sms-banner-actions">
            <button
              type="button"
              className="sms-btn-secondary"
              onClick={this.handleRetry}
            >
              {this.props.retryLabel ?? "Retry"}
            </button>
            <button
              type="button"
              className="sms-btn-primary"
              onClick={this.handleReload}
            >
              {this.props.reloadLabel ?? "Reload app"}
            </button>
          </div>
        </div>
      </section>
    );
  }
}
