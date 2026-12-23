import { useState, type ChangeEvent } from 'react';
import { Check, Copy, Download, Upload, X } from 'lucide-react';
import type { SiteParser } from '../types/archiver';
import { exportParsersToJson, importParsersFromJson } from '../utils/parserExchange';
import { triggerDownload } from '../utils/epubBuilder';
import { sanitizeFilename } from '../utils/url';

interface ParserExchangeModalProps {
  mode: 'export' | 'import';
  parsersToExport: SiteParser[];
  existingParsers: SiteParser[];
  onClose: () => void;
  onImportParsers: (imported: SiteParser[], strategy: 'copy' | 'overwrite') => void;
}

export function ParserExchangeModal({
  mode,
  parsersToExport,
  existingParsers,
  onClose,
  onImportParsers,
}: ParserExchangeModalProps) {
  const [copied, setCopied] = useState(false);
  const [importText, setImportText] = useState('');
  const [strategy, setStrategy] = useState<'copy' | 'overwrite'>('copy');
  const [error, setError] = useState('');

  const exportJson = mode === 'export' ? exportParsersToJson(parsersToExport) : '';

  const previewResult = mode === 'import' && importText.trim()
    ? importParsersFromJson(importText)
    : null;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(exportJson);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard permission denied. Use Download JSON instead.');
    }
  }

  function handleDownload() {
    const label = parsersToExport.length === 1 ? sanitizeFilename(parsersToExport[0].name) : 'wan-shi-tongs-foxes-parsers';
    const blob = new Blob([exportJson], { type: 'application/json' });
    triggerDownload(blob, `${label}.json`);
  }

  function handleFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
      }
    };
    reader.readAsText(file);
  }

  function handleConfirmImport() {
    setError('');
    const res = importParsersFromJson(importText);
    if (res.error) {
      setError(res.error);
      return;
    }
    onImportParsers(res.parsers, strategy);
    onClose();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exchange-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-6 py-4">
          <h2 id="exchange-modal-title" className="font-display text-xl font-semibold text-[var(--color-ink)]">
            {mode === 'export'
              ? `Export ${parsersToExport.length === 1 ? parsersToExport[0].name : `${parsersToExport.length} Parsers`}`
              : 'Import Parser JSON'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close parser exchange dialog"
            className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {mode === 'export' ? (
            <>
              <p className="text-sm text-[var(--color-ink-muted)]">
                Share this JSON bundle with other users. It includes host patterns, chapter URL selectors, metadata rules, cleanup selectors, and transforms.
              </p>
              <textarea
                readOnly
                aria-label="Exported parser JSON"
                value={exportJson}
                className="h-80 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-subtle)] p-3 font-mono text-xs text-[var(--color-ink)]"
              />
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-[var(--color-ink-muted)]">
                  Paste a Wan Shi Tong&apos;s Foxes parser bundle, an array of parsers, or a single parser object.
                </p>
                <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Load .json file
                  <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="sr-only" />
                </label>
              </div>

              <textarea
                aria-label="Parser JSON to import"
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  setError('');
                }}
                placeholder='{"schema": "foliovault-parser-bundle", "schemaVersion": 1, "parsers": [...]}'
                className="h-56 w-full rounded-md border border-[var(--color-hairline)] bg-[var(--color-surface)] p-3 font-mono text-xs text-[var(--color-ink)]"
              />

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="font-medium text-[var(--color-ink-muted)]">If a parser ID matches an existing parser:</span>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-strategy"
                    checked={strategy === 'copy'}
                    onChange={() => setStrategy('copy')}
                    className="accent-[var(--color-accent)]"
                  />
                  <span>Save as new copy</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="import-strategy"
                    checked={strategy === 'overwrite'}
                    onChange={() => setStrategy('overwrite')}
                    className="accent-[var(--color-accent)]"
                  />
                  <span>Overwrite existing</span>
                </label>
              </div>

              {previewResult && !previewResult.error && (
                <div className="rounded-md border border-[var(--color-ok)]/30 bg-[var(--color-ok-soft)] px-4 py-3 text-xs text-[var(--color-ok)] space-y-1">
                  <p className="font-semibold">
                    Valid bundle · {previewResult.parsers.length} parser{previewResult.parsers.length === 1 ? '' : 's'} ready to import:
                  </p>
                  <ul className="list-disc pl-4 text-[var(--color-ink)]">
                    {previewResult.parsers.map((p) => {
                      const collides = existingParsers.some((ep) => ep.id === p.id);
                      return (
                        <li key={p.id}>
                          {p.name} ({p.rules.length} rules · hosts: {p.hostPatterns.join(', ') || 'any'})
                          {collides ? ' — matches existing ID' : ''}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {(error || previewResult?.error) && (
                <div className="rounded-md border border-[var(--color-danger)]/30 bg-[var(--color-danger-soft)] px-4 py-2.5 text-xs text-[var(--color-danger)]">
                  {error || previewResult?.error}
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--color-hairline)] bg-[var(--color-subtle)]/50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-4 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer"
          >
            Close
          </button>
          {mode === 'export' ? (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-4 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[var(--color-ok)]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy JSON'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Download JSON
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={!importText.trim() || Boolean(previewResult?.error)}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Parsers
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
