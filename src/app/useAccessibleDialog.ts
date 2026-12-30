import { useEffect, useRef, type RefObject } from "react";

export interface UseAccessibleDialogOptions {
  open: boolean;
  onClose?: () => void;
  disabled?: boolean;
  restoreFocusRef?: RefObject<HTMLElement | null>;
  /** Trap Tab / Shift+Tab within the dialog container. Defaults to true. */
  trapFocus?: boolean;
  /** Mark background siblings inert & aria-hidden while active. Defaults to true. */
  inertBackground?: boolean;
  /** Move initial focus inside the container when opened. Defaults to true. */
  initialFocus?: boolean;
  /** Lock document body scrolling while open. Defaults to true. */
  lockScroll?: boolean;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "[contenteditable='true']",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

const SKIP_INERT_TAGS = new Set(["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "TITLE"]);

interface SavedInertState {
  count: number;
  prevInertAttr: string | null;
  prevInertProp: boolean;
  prevAriaHidden: string | null;
}

const activeDialogStack: HTMLElement[] = [];
const inertRefCounts = new Map<Element, SavedInertState>();

function isFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled")) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  if (el.closest("[hidden], [inert]")) return false;
  if (el.tabIndex < 0) return false;

  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") {
    return false;
  }

  return true;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  const result: HTMLElement[] = [];
  for (const el of candidates) {
    if (isFocusable(el)) {
      result.push(el);
    }
  }
  return result;
}

function acquireInert(el: Element): void {
  const existing = inertRefCounts.get(el);
  if (existing) {
    existing.count += 1;
    return;
  }

  const htmlEl = el as HTMLElement;
  const saved: SavedInertState = {
    count: 1,
    prevInertAttr: el.getAttribute("inert"),
    prevInertProp: typeof htmlEl.inert === "boolean" ? htmlEl.inert : false,
    prevAriaHidden: el.getAttribute("aria-hidden"),
  };
  inertRefCounts.set(el, saved);

  el.setAttribute("inert", "");
  if (typeof htmlEl.inert === "boolean") {
    htmlEl.inert = true;
  }
  el.setAttribute("aria-hidden", "true");
}

function releaseInert(el: Element): void {
  const existing = inertRefCounts.get(el);
  if (!existing) return;

  existing.count -= 1;
  if (existing.count > 0) return;

  inertRefCounts.delete(el);
  const htmlEl = el as HTMLElement;
  if (existing.prevInertAttr === null) {
    el.removeAttribute("inert");
  } else {
    el.setAttribute("inert", existing.prevInertAttr);
  }
  if (typeof htmlEl.inert === "boolean") {
    htmlEl.inert = existing.prevInertProp;
  }
  if (existing.prevAriaHidden === null) {
    el.removeAttribute("aria-hidden");
  } else {
    el.setAttribute("aria-hidden", existing.prevAriaHidden);
  }
}

function collectBackgroundSiblings(container: HTMLElement): Element[] {
  const targets: Element[] = [];
  let current: Element | null = container;

  while (current && current !== document.body && current !== document.documentElement) {
    const parent: HTMLElement | null = current.parentElement;
    if (!parent) break;

    for (const sibling of Array.from(parent.children)) {
      if (sibling === current) continue;
      if (SKIP_INERT_TAGS.has(sibling.tagName)) continue;
      if (sibling.contains(container)) continue;
      targets.push(sibling);
    }

    current = parent;
  }

  return targets;
}

function acquireBodyScrollLock(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }

  const body = document.body;
  const count = Number(body.dataset.smsScrollLocks ?? "0") + 1;
  if (count === 1) {
    body.dataset.smsPrevOverflow = body.style.overflow;
    body.dataset.smsPrevPaddingRight = body.style.paddingRight;
    if (typeof window !== "undefined") {
      const docEl = document.documentElement;
      const scrollbarWidth = Math.max(0, window.innerWidth - docEl.clientWidth);
      if (scrollbarWidth > 0 && docEl.scrollHeight > docEl.clientHeight) {
        const computedPr = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = `${computedPr + scrollbarWidth}px`;
      }
    }
  }
  body.dataset.smsScrollLocks = String(count);
  body.style.overflow = "hidden";

  let released = false;
  return () => {
    if (released) return;
    released = true;
    const nextCount = Math.max(0, Number(body.dataset.smsScrollLocks ?? "1") - 1);
    if (nextCount === 0) {
      body.style.overflow = body.dataset.smsPrevOverflow ?? "";
      body.style.paddingRight = body.dataset.smsPrevPaddingRight ?? "";
      delete body.dataset.smsScrollLocks;
      delete body.dataset.smsPrevOverflow;
      delete body.dataset.smsPrevPaddingRight;
    } else {
      body.dataset.smsScrollLocks = String(nextCount);
    }
  };
}

/**
 * Provides Escape dismissal (when not disabled/busy), Tab/Shift+Tab focus
 * trapping over dynamically rendered focusable descendants, background `inert`
 * + `aria-hidden` isolation, initial focus entry, focus restoration, and
 * ref-counted background scroll locking.
 *
 * Uses a stack so stacked dialogs do not fight over Escape or Tab trapping.
 */
export function useAccessibleDialog<T extends HTMLElement = HTMLElement>({
  open,
  onClose,
  disabled = false,
  restoreFocusRef,
  trapFocus = true,
  inertBackground = true,
  initialFocus = true,
  lockScroll = true,
}: UseAccessibleDialogOptions): RefObject<T | null> {
  const containerRef = useRef<T | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const disabledRef = useRef(disabled);
  const restoreFocusRefLatest = useRef(restoreFocusRef);

  useEffect(() => {
    onCloseRef.current = onClose;
    disabledRef.current = disabled;
    restoreFocusRefLatest.current = restoreFocusRef;
  });

  useEffect(() => {
    if (!open) return;

    const node = containerRef.current;
    const explicitRestore = restoreFocusRefLatest.current?.current ?? null;
    previousFocusRef.current =
      explicitRestore ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);

    if (!node) return;

    const releaseScrollLock = lockScroll ? acquireBodyScrollLock() : null;

    activeDialogStack.push(node);

    const inertedElements = inertBackground ? collectBackgroundSiblings(node) : [];
    for (const el of inertedElements) {
      acquireInert(el);
    }

    // Ensure container itself can receive fallback focus when no focusable children exist.
    const hadTabIndex = node.hasAttribute("tabindex");
    if (!hadTabIndex) {
      node.setAttribute("tabindex", "-1");
    }

    if (initialFocus && !node.contains(document.activeElement)) {
      const focusable = getFocusableElements(node);
      if (focusable.length > 0) {
        focusable[0].focus({ preventScroll: true });
      } else {
        node.focus({ preventScroll: true });
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      // Only the topmost active dialog handles Escape and Tab trapping.
      if (activeDialogStack[activeDialogStack.length - 1] !== node) return;

      if (event.key === "Escape") {
        if (!disabledRef.current && onCloseRef.current) {
          event.preventDefault();
          event.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (event.key === "Tab" && trapFocus && node) {
        const focusable = getFocusableElements(node);
        if (focusable.length === 0) {
          event.preventDefault();
          node.focus({ preventScroll: true });
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        const inside = Boolean(active && node.contains(active));

        if (event.shiftKey) {
          if (!inside || active === first || active === node) {
            event.preventDefault();
            last.focus({ preventScroll: true });
          }
        } else {
          if (!inside || active === last) {
            event.preventDefault();
            first.focus({ preventScroll: true });
          }
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);

      const stackIdx = activeDialogStack.lastIndexOf(node);
      if (stackIdx !== -1) {
        activeDialogStack.splice(stackIdx, 1);
      }

      for (const el of inertedElements) {
        releaseInert(el);
      }

      if (!hadTabIndex) {
        node.removeAttribute("tabindex");
      }

      releaseScrollLock?.();

      const restoreTarget =
        restoreFocusRefLatest.current?.current ?? previousFocusRef.current;
      if (
        restoreTarget &&
        document.contains(restoreTarget) &&
        !restoreTarget.closest("[inert]")
      ) {
        restoreTarget.focus({ preventScroll: true });
      }
    };
  }, [open, trapFocus, inertBackground, initialFocus, lockScroll]);

  return containerRef;
}
