import { useCallback, useEffect, useRef, useState } from "react";
import { checkForUpdate, installUpdate, type UpdateCheck, type UpdateProgress } from "../api/updater";
import { isTauriRuntime } from "../api/tauri";

type UpdaterOperation = "check" | "prepare" | "install";
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface UpdateError {
  operation: UpdaterOperation;
  detail: string;
}

export function useAppUpdater(ready: boolean) {
  const [check, setCheck] = useState<UpdateCheck | null>(null);
  const [operation, setOperation] = useState<UpdaterOperation | null>(null);
  const [error, setError] = useState<UpdateError | null>(null);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [handedOff, setHandedOff] = useState(false);
  const [open, setOpen] = useState(false);
  const activeOperation = useRef<UpdaterOperation | null>(null);
  const installingRef = useRef(false);
  const lastCheckedAt = useRef(0);

  const runCheck = useCallback(async (background = false) => {
    if (activeOperation.current !== null) return;
    lastCheckedAt.current = Date.now();
    activeOperation.current = "check";
    setOperation("check");
    setError(null);
    setHandedOff(false);
    try {
      setCheck(await checkForUpdate());
    } catch (reason) {
      if (!background) {
        setCheck(null);
        setError({ operation: "check", detail: String(reason) });
      }
    } finally {
      activeOperation.current = null;
      setOperation(null);
    }
  }, []);

  const show = useCallback(() => {
    setOpen(true);
    if (!check && !error) void runCheck();
  }, [check, error, runCheck]);

  const hide = useCallback(() => {
    if (!installingRef.current) setOpen(false);
  }, []);

  useEffect(() => {
    if (!ready || open || !isTauriRuntime()) return;
    const checkIfDue = () => {
      if (document.visibilityState === "visible" &&
        Date.now() - lastCheckedAt.current >= CHECK_INTERVAL_MS) void runCheck(true);
    };
    const startup = setTimeout(checkIfDue, 1700);
    const periodic = setInterval(checkIfDue, CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", checkIfDue);
    return () => {
      clearTimeout(startup);
      clearInterval(periodic);
      document.removeEventListener("visibilitychange", checkIfDue);
    };
  }, [ready, open, runCheck]);

  const install = useCallback(async (beforeInstall: () => Promise<void>) => {
    if (activeOperation.current !== null || check?.status !== "available") return;
    let phase: UpdaterOperation = "prepare";
    activeOperation.current = phase;
    installingRef.current = true;
    setOperation(phase);
    setError(null);
    setProgress(null);
    setHandedOff(false);
    try {
      await beforeInstall();
      phase = "install";
      activeOperation.current = phase;
      setOperation(phase);
      await installUpdate(check.offer.token, setProgress);
      setHandedOff(true);
    } catch (reason) {
      setError({ operation: phase, detail: String(reason) });
    } finally {
      installingRef.current = false;
      activeOperation.current = null;
      setOperation(null);
    }
  }, [check]);

  return { check, operation, progress, error, handedOff, open, installingRef, runCheck, show, hide, install };
}
