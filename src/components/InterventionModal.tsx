import { AlertTriangle, ExternalLink, RefreshCw, X } from 'lucide-react';
import type { RelayInterventionFlag } from '../types/archiver';
import { isSafeHttpUrl } from '../utils/url';

interface InterventionModalProps {
  flagId: string;
  targetUrl: string;
  reason: string;
  expectedSelector?: string;
  waiting: boolean;
  flagDetails: RelayInterventionFlag | null;
  lastError?: string;
  onCheckStatus: () => void;
  onWaitAndRetry: () => void;
  onDismiss: () => void;
}

export function InterventionModal({
  flagId,
  targetUrl,
  reason,
  expectedSelector,
  waiting,
  flagDetails,
  lastError,
  onCheckStatus,
  onWaitAndRetry,
  onDismiss,
}: InterventionModalProps) {
  const safeScreenshot =
    flagDetails?.screenshotDataUrl && flagDetails.screenshotDataUrl.startsWith('data:image/')
      ? flagDetails.screenshotDataUrl
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="intervention-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-lg border border-[var(--color-warn)]/40 bg-[var(--color-surface)] shadow-xl">
        <div className="flex items-start justify-between border-b border-[var(--color-hairline)] bg-[var(--color-warn-soft)] px-6 py-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
            <div>
              <h2 id="intervention-title" className="font-display text-lg font-semibold text-[var(--color-ink)]">
                Human Intervention Required
              </h2>
              <p className="mt-0.5 text-sm text-[var(--color-ink-muted)]">
                Solve the CAPTCHA or sign in inside RelayBrowser, then click “Mark Fixed &amp; Signal Retry”.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close intervention prompt"
            className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:bg-black/5 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5 text-sm">
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-[130px_1fr]">
            <dt className="font-medium text-[var(--color-ink-muted)]">Flag ID</dt>
            <dd className="font-mono text-xs text-[var(--color-ink)]">{flagId}</dd>

            <dt className="font-medium text-[var(--color-ink-muted)]">Reason</dt>
            <dd className="text-[var(--color-ink)]">{flagDetails?.reason || reason}</dd>

            <dt className="font-medium text-[var(--color-ink-muted)]">Target URL</dt>
            <dd className="flex items-center gap-2 font-mono text-xs break-all text-[var(--color-ink)]">
              <span>{targetUrl}</span>
              {isSafeHttpUrl(targetUrl) && (
                <a
                  href={targetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="shrink-0 text-[var(--color-accent)] hover:underline"
                  aria-label="Open target URL in new tab"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </dd>

            {expectedSelector && (
              <>
                <dt className="font-medium text-[var(--color-ink-muted)]">Expected Selector</dt>
                <dd className="font-mono text-xs text-[var(--color-ink)]">{expectedSelector}</dd>
              </>
            )}

            <dt className="font-medium text-[var(--color-ink-muted)]">Status</dt>
            <dd className="font-medium text-[var(--color-warn)]">
              {waiting ? 'Waiting for resolution signal…' : flagDetails?.status ?? 'open'}
            </dd>
          </dl>

          {safeScreenshot && (
            <div className="overflow-hidden rounded-md border border-[var(--color-hairline)]">
              <img
                src={safeScreenshot}
                alt="RelayBrowser captured page state awaiting intervention"
                className="max-h-64 w-full object-contain bg-[var(--color-subtle)]"
              />
            </div>
          )}

          {flagDetails?.snapshotText && (
            <div>
              <p className="mb-1 text-xs font-medium text-[var(--color-ink-muted)]">Page Text Snapshot</p>
              <pre className="max-h-32 overflow-auto rounded-md border border-[var(--color-hairline)] bg-[var(--color-subtle)] p-3 font-mono text-xs text-[var(--color-ink)] whitespace-pre-wrap">
                {flagDetails.snapshotText}
              </pre>
            </div>
          )}

          {lastError && (
            <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
              {lastError}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--color-hairline)] bg-[var(--color-subtle)]/50 px-6 py-3.5">
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-4 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer"
          >
            Dismiss
          </button>
          <button
            type="button"
            onClick={onCheckStatus}
            disabled={waiting}
            className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-4 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] disabled:opacity-50 cursor-pointer"
          >
            Check Flag Status
          </button>
          <button
            type="button"
            onClick={onWaitAndRetry}
            disabled={waiting}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${waiting ? 'animate-spin' : ''}`} aria-hidden="true" />
            {waiting ? 'Waiting for Retry…' : 'Wait & Auto-Retry'}
          </button>
        </div>
      </div>
    </div>
  );
}
