import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export type ModuleLoader<T> = () => Promise<{ default: T }>;
export type PrefetchLoader = () => Promise<unknown>;

const prefetchedLoaders = new Set<PrefetchLoader>();

/**
 * Retries transient dynamic-import failures (slow mobile network, brief
 * connection drops, or Vite dev dependency re-optimization) before handing
 * the error to ModuleErrorBoundary.
 */
// Match React.lazy's exact generic constraint so arbitrary component prop types stay preserved.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  loader: ModuleLoader<T>,
  retries = 2,
  baseDelayMs = 400,
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await loader();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          const delay = baseDelayMs * 2 ** attempt;
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, delay);
          });
        }
      }
    }
    throw lastError;
  });
}

/**
 * Best-effort intent prefetch for lazy page chunks (e.g., on sidebar hover or
 * keyboard focus). Never throws and skips work when offline or already queued.
 */
export function prefetchModule(loader: PrefetchLoader | undefined): void {
  if (!loader || prefetchedLoaders.has(loader)) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  prefetchedLoaders.add(loader);
  void loader().catch(() => {
    // Allow a future retry if this speculative prefetch fails.
    prefetchedLoaders.delete(loader);
  });
}
