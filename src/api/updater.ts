import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./tauri";

export interface UpdateOffer {
  token: string;
  version: string;
  currentVersion: string;
  notes: string | null;
  date: string | null;
}

export type UpdateCheck =
  | { status: "unconfigured" | "portable" | "current"; currentVersion: string | null }
  | { status: "available"; currentVersion: string; offer: UpdateOffer };

export interface UpdateProgress {
  token: string;
  phase: "downloading" | "installing";
  downloadedBytes: number;
  totalBytes: number | null;
}

export function checkForUpdate(): Promise<UpdateCheck> {
  if (!isTauriRuntime()) {
    return Promise.resolve({ status: "unconfigured", currentVersion: null });
  }
  return invoke<UpdateCheck>("check_for_update");
}

export async function installUpdate(
  token: string,
  onProgress: (progress: UpdateProgress) => void,
): Promise<void> {
  const unsubscribe = await listen<UpdateProgress>("prismeq-update-progress", ({ payload }) => {
    if (payload.token === token) onProgress(payload);
  });
  try {
    await invoke("install_update", { token });
  } finally {
    unsubscribe();
  }
}
