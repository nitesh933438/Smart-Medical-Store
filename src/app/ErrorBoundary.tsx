import { Component, type ErrorInfo, type ReactNode } from "react";
import { localizeError } from "../utils/errorLocalization";
import { APP_LANG_CHANGE_EVENT, readAppLang, type AppLang } from "../utils/i18n";
import { ERROR_BOUNDARY_DICT } from "../utils/i18nCore";
import { translateDict } from "../utils/useAppLang";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: unknown;
  lang: AppLang;
}

export default class ErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    error: null,
    lang: readAppLang(),
  };

  private handleLangChange = () => {
    this.setState({ lang: readAppLang() });
  };

  componentDidMount() {
    window.addEventListener(APP_LANG_CHANGE_EVENT, this.handleLangChange);
  }

  componentWillUnmount() {
    window.removeEventListener(APP_LANG_CHANGE_EVENT, this.handleLangChange);
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      error,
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

    const { lang, error } = this.state;
    const message = localizeError(
      error,
      lang,
      translateDict(ERROR_BOUNDARY_DICT, "unexpectedError", lang),
    );
    return (
      <div className="sms-gate-page" role="alert">
        <div className="sms-gate-card is-narrow">
          <h2>{translateDict(ERROR_BOUNDARY_DICT, "somethingWentWrong", lang)}</h2>
          <p>{message}</p>
          <button
            type="button"
            className="sms-btn-primary"
            onClick={this.handleReload}
          >
            {translateDict(ERROR_BOUNDARY_DICT, "reloadApp", lang)}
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
  error: unknown;
  lang: AppLang;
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
    error: null,
    lang: readAppLang(),
  };

  private handleLangChange = () => {
    this.setState({ lang: readAppLang() });
  };

  componentDidMount() {
    window.addEventListener(APP_LANG_CHANGE_EVENT, this.handleLangChange);
  }

  componentWillUnmount() {
    window.removeEventListener(APP_LANG_CHANGE_EVENT, this.handleLangChange);
  }

  static getDerivedStateFromError(error: Error): Partial<ModuleErrorBoundaryState> {
    return {
      hasError: true,
      error,
    };
  }

  componentDidUpdate(prevProps: ModuleErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Module load error:", error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { lang, error } = this.state;
    const message = localizeError(
      error,
      lang,
      translateDict(ERROR_BOUNDARY_DICT, "moduleFailed", lang),
    );
    return (
      <section className="panel" role="alert">
        <div className="panel-heading">
          <div>
            <h2>{this.props.title ?? translateDict(ERROR_BOUNDARY_DICT, "moduleLoadTitle", lang)}</h2>
            <p>
              {this.props.description ??
                translateDict(ERROR_BOUNDARY_DICT, "moduleLoadDesc", lang)}
            </p>
          </div>
        </div>
        <div className="sms-banner tone-error">
          <div className="sms-banner-body">
            <div className="sms-banner-text">{message}</div>
          </div>
          <div className="sms-banner-actions">
            <button
              type="button"
              className="sms-btn-secondary"
              onClick={this.handleRetry}
            >
              {this.props.retryLabel ?? translateDict(ERROR_BOUNDARY_DICT, "retry", lang)}
            </button>
            <button
              type="button"
              className="sms-btn-primary"
              onClick={this.handleReload}
            >
              {this.props.reloadLabel ?? translateDict(ERROR_BOUNDARY_DICT, "reloadApp", lang)}
            </button>
          </div>
        </div>
      </section>
    );
  }
}
