export const PWA_UPDATE_EVENT = "sms-pwa-update-state";

export interface PwaUpdateState {
  updateAvailable: boolean;
  refreshing: boolean;
}

type UpdateSwHandler = (reloadPage?: boolean) => Promise<void>;

let updateSwHandler: UpdateSwHandler | null = null;
let state: PwaUpdateState = {
  updateAvailable: false,
  refreshing: false,
};

function emitPwaUpdateState(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<PwaUpdateState>(PWA_UPDATE_EVENT, {
        detail: { ...state },
      }),
    );
  }
}

export function getPwaUpdateState(): PwaUpdateState {
  return { ...state };
}

export function registerPwaUpdateHandler(handler: UpdateSwHandler): void {
  updateSwHandler = handler;
}

export function notifyPwaNeedRefresh(): void {
  state = {
    updateAvailable: true,
    refreshing: false,
  };
  emitPwaUpdateState();
}

export function dismissPwaUpdate(): void {
  state = {
    updateAvailable: false,
    refreshing: false,
  };
  emitPwaUpdateState();
}

export async function applyPwaUpdate(): Promise<void> {
  if (!updateSwHandler || state.refreshing) {
    return;
  }

  state = {
    ...state,
    refreshing: true,
  };
  emitPwaUpdateState();

  try {
    await updateSwHandler(true);
  } catch (error) {
    state = {
      ...state,
      refreshing: false,
    };
    emitPwaUpdateState();
    throw error;
  }
}

export function resetPwaUpdateStateForTests(): void {
  updateSwHandler = null;
  state = {
    updateAvailable: false,
    refreshing: false,
  };
}
