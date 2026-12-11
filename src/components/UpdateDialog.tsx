import { useId, useLayoutEffect, useRef, useState } from "react";
import type { Translations } from "../i18n";
import type { useAppUpdater } from "../hooks/useAppUpdater";

type Updater = ReturnType<typeof useAppUpdater>;

interface UpdateDialogProps {
  updater: Updater;
  t: Translations["updater"];
  onInstall: () => void;
}

const button =
  "px-3 py-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--surface-raised)] hover:bg-[var(--surface-hover)] text-xs cursor-pointer disabled:opacity-50 disabled:cursor-default";
const primary =
  "px-3 py-1.5 rounded-[6px] bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-xs font-medium text-[var(--primary-text)] cursor-pointer disabled:opacity-50 disabled:cursor-default";

export function UpdateDialog({ updater, t, onInstall }: UpdateDialogProps) {
  const { open, check, operation, progress, error, handedOff, hide, runCheck } = updater;
  const dialog = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const installButton = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const [confirmToken, setConfirmToken] = useState<string | null>(null);
  const offer = check?.status === "available" ? check.offer : null;
  const confirming = offer !== null && offer.token === confirmToken;
  const installing = operation === "prepare" || operation === "install";

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) element.close();
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    if (installing) headingRef.current?.focus();
    else if (confirming) backButton.current?.focus();
  }, [open, installing, confirming]);

  const dismissConfirmation = () => {
    setConfirmToken(null);
    requestAnimationFrame(() => installButton.current?.focus());
  };
  const close = () => {
    setConfirmToken(null);
    hide();
  };
  const downloadTotal = progress?.totalBytes ?? 0;
  const progressValue =
    downloadTotal > 0 ? Math.min(1, Math.max(0, (progress?.downloadedBytes ?? 0) / downloadTotal)) : null;
  const installStatus = operation === "prepare" ? t.preparing
    : progress?.phase === "installing" ? t.installing : t.downloading;
  const checkStatus = check?.status === "unconfigured" ? t.unconfigured
    : check?.status === "portable" ? t.portable
    : check?.status === "current" ? t.current : t.idle;
  const errorTitle = error?.operation === "check" ? t.checkFailed
    : error?.operation === "prepare" ? t.prepareFailed : t.installFailed;
  const errorCode = error?.detail.split(":", 1)[0].trim();
  const errorDescription = errorCode && Object.prototype.hasOwnProperty.call(t.errors, errorCode)
    ? t.errors[errorCode] : error?.detail;

  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        if (installing) return;
        if (confirming) dismissConfirmation();
        else close();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100vh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-auto rounded-[8px] border border-[var(--border)] bg-[var(--surface)] p-4 text-[var(--text)] backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-3">
        <h2 id={heading} ref={headingRef} tabIndex={-1} className="text-sm font-semibold">{t.title}</h2>
        {check?.currentVersion && (
          <p className="text-xs text-[var(--muted)]">{t.currentVersion(check.currentVersion)}</p>
        )}

        {offer && !handedOff && (
          <section className="min-w-0" aria-label={t.releaseNotes}>
            <h3 className="break-all text-sm font-medium">{t.available(offer.version)}</h3>
            <p className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-2 text-xs">
              {offer.notes?.trim().slice(0, 32000) || t.noNotes}
            </p>
          </section>
        )}

        {confirming && !installing && (
          <p className="text-xs text-[var(--text)]">{t.confirm(offer.version)}</p>
        )}

        {installing ? (
          <div className="space-y-1.5" role="status">
            <p className="text-xs">{installStatus}</p>
            {operation === "install" && (
              <progress
                max={1}
                value={progress?.phase === "downloading" ? progressValue ?? undefined : undefined}
                aria-label={installStatus}
                className="h-2 w-full accent-[var(--primary)]"
              />
            )}
            {progressValue !== null && progress?.phase === "downloading" && (
              <p className="text-xs text-[var(--muted)]">{Math.floor(progressValue * 100)}%</p>
            )}
          </div>
        ) : operation === "check" ? (
          <p className="text-xs text-[var(--muted)]" role="status">{t.checking}</p>
        ) : handedOff ? (
          <p className="text-xs" role="status">{t.handedOff}</p>
        ) : !offer && !error ? (
          <p className="text-xs text-[var(--muted)]" role="status">{checkStatus}</p>
        ) : null}

        {error && (
          <div className="min-w-0 text-xs text-[var(--red)]" role="alert">
            <p className="font-medium">{errorTitle}</p>
            <p className="mt-1 max-h-16 overflow-auto whitespace-pre-wrap break-words">{errorDescription}</p>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {!installing && (confirming ? (
            <>
              <button ref={backButton} type="button" className={button} onClick={dismissConfirmation}>{t.back}</button>
              <button type="button" className={primary} onClick={() => {
                setConfirmToken(null);
                onInstall();
              }}>{t.confirmInstall}</button>
            </>
          ) : (
            <>
              <button type="button" className={button} onClick={close}>{t.close}</button>
              <button type="button" className={offer ? button : primary} disabled={operation === "check"}
                onClick={() => void runCheck()}>{t.checkAgain}</button>
              {offer && !handedOff && (
                <button ref={installButton} type="button" className={primary} disabled={operation === "check"}
                  onClick={() => setConfirmToken(offer.token)}>{error?.operation === "install" ? t.retry : t.install}</button>
              )}
            </>
          ))}
        </div>
      </div>
    </dialog>
  );
}
