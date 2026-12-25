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
      <div className="auth-loading">
        <div
          style={{
            maxWidth: 460,
            padding: 28,
            background: "#fff",
            border: "1px solid #e3e9f1",
            borderRadius: 16,
            textAlign: "center",
            boxShadow: "0 12px 40px rgba(18, 38, 65, 0.1)",
          }}
        >
          <h2 style={{ margin: "0 0 10px", color: "#14233d" }}>
            Something went wrong
          </h2>
          <p
            style={{
              margin: "0 0 18px",
              fontSize: 13,
              lineHeight: 1.6,
              color: "#5b6b82",
              overflowWrap: "anywhere",
            }}
          >
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            style={{
              border: 0,
              borderRadius: 10,
              padding: "10px 20px",
              background: "#0e8b80",
              color: "#fff",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Reload app
          </button>
        </div>
      </div>
    );
  }
}
