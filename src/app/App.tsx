import { lazy, Suspense } from "react";

import AuthGate from "./AuthGate";
import { ModuleErrorBoundary } from "./ErrorBoundary";
import { LoadingState } from "./StateFeedback";
import { t } from "../utils/i18n";
import { useAppLang } from "../utils/useAppLang";

const AuthenticatedWorkspace = lazy(() => import("./AuthenticatedWorkspace"));

export default function App() {
  const lang = useAppLang();

  return (
    <AuthGate>
      <ModuleErrorBoundary
        resetKey="authenticated-workspace"
        title={t("chunkErrorTitle", lang)}
        description={t("chunkErrorBody", lang)}
        retryLabel={t("retry", lang)}
        reloadLabel={t("reload", lang)}
      >
        <Suspense fallback={<LoadingState label={t("loadingModule", lang)} />}>
          <AuthenticatedWorkspace />
        </Suspense>
      </ModuleErrorBoundary>
    </AuthGate>
  );
}
