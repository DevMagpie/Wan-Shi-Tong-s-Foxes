import { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, Download, FolderArchive, X } from 'lucide-react';
import type {
  CachedPage,
  SiteParser,
  StoryProfile,
} from '../types/archiver';
import { splitChaptersIntoVolumes } from '../utils/volumeSplitter';
import { runParserOnHtml } from '../utils/parserEngine';
import {
  bundleVolumesZip,
  generateVolumeEpub,
  triggerDownload,
  type ResolvedChapterContent,
} from '../utils/epubBuilder';
import { formatNumber } from '../utils/xml';

interface ExportEpubModalProps {
  profile: StoryProfile;
  parsers: SiteParser[];
  cachedPages: CachedPage[];
  onClose: () => void;
  onExportComplete: (record: { volumeCount: number; chapterCount: number; totalWords: number; filenames: string[] }) => void;
}

export function ExportEpubModal({
  profile,
  parsers,
  cachedPages,
  onClose,
  onExportComplete,
}: ExportEpubModalProps) {
  const [includeTitlePage, setIncludeTitlePage] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);
  const [exporting, setExporting] = useState<number | 'all' | null>(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const cacheById = useMemo(() => {
    const m = new Map<string, CachedPage>();
    for (const p of cachedPages) m.set(p.id, p);
    return m;
  }, [cachedPages]);

  const cacheByUrl = useMemo(() => {
    const m = new Map<string, CachedPage>();
    for (const p of cachedPages) {
      if (!m.has(p.url)) m.set(p.url, p);
    }
    return m;
  }, [cachedPages]);

  const parserById = useMemo(() => {
    const m = new Map<string, SiteParser>();
    for (const p of parsers) m.set(p.id, p);
    return m;
  }, [parsers]);

  const volumes = useMemo(
    () =>
      splitChaptersIntoVolumes(
        profile.chapters,
        profile.volumeLimiter,
        profile.metadata.title || profile.name
      ),
    [profile.chapters, profile.volumeLimiter, profile.metadata.title, profile.name]
  );

  const metaChecklist = useMemo(() => {
    const m = profile.metadata;
    return [
      { label: 'dc:title', present: Boolean(m.title.trim()) },
      { label: 'dc:creator', present: m.authors.length > 0 },
      { label: 'dc:language', present: Boolean(m.language.trim()) },
      { label: 'dc:identifier', present: Boolean(m.identifier.trim()) },
      { label: 'dc:description', present: Boolean(m.description.trim()) },
      { label: 'dc:subject (tags)', present: m.subjects.length > 0 },
      { label: 'dc:date', present: Boolean(m.publishDate.trim()) },
      { label: 'dcterms:modified', present: Boolean(m.modifiedDate.trim()) },
      { label: 'dc:publisher', present: Boolean(m.publisher.trim()) },
      { label: 'meta:genre', present: m.genres.length > 0 },
      { label: 'meta:platform', present: m.platforms.length > 0 },
      { label: 'cover-image', present: Boolean(m.coverDataUrl) },
    ];
  }, [profile.metadata]);

  function resolveVolumeChapters(chapterList: typeof profile.chapters): ResolvedChapterContent[] {
    return chapterList.map((ch) => {
      const page =
        (ch.cachedPageId ? cacheById.get(ch.cachedPageId) : undefined) ?? cacheByUrl.get(ch.url);
      if (!page) {
        return {
          id: ch.id,
          order: ch.order,
          title: ch.title,
          url: ch.url,
          publishDate: ch.publishDate,
          html: `<p><em>Content for this chapter has not been cached yet. Source: ${ch.url}</em></p>`,
        };
      }
      const parser = parserById.get(ch.parserId) ?? parserById.get(profile.defaultParserId) ?? parsers[0];
      if (!parser) {
        return {
          id: ch.id,
          order: ch.order,
          title: ch.title,
          url: ch.url,
          publishDate: ch.publishDate,
          html: page.html,
        };
      }
      const extracted = runParserOnHtml(parser, page.html, page.url);
      return {
        id: ch.id,
        order: ch.order,
        title: extracted.singleValues.chapterTitle || ch.title,
        url: ch.url,
        publishDate: extracted.singleValues.chapterPublishDate || ch.publishDate,
        summary: extracted.singleValues.chapterSummary,
        notesBefore: extracted.singleValues.chapterNotesBefore,
        notesAfter: extracted.singleValues.chapterNotesAfter,
        html: extracted.cleanedChapterHtml || '<p><em>No content matched the active chapter content selector.</em></p>',
      };
    });
  }

  async function handleDownloadVolume(volumeIndex: number) {
    const volume = volumes.find((v) => v.index === volumeIndex);
    if (!volume) return;
    setError('');
    setSuccessMsg('');
    setExporting(volumeIndex);
    try {
      const chapters = resolveVolumeChapters(volume.chapters);
      const result = await generateVolumeEpub({
        metadata: profile.metadata,
        volume,
        totalVolumes: volumes.length,
        chapters,
        includeTitlePage,
        includeNotes,
      });
      triggerDownload(result.blob, result.filename);
      setSuccessMsg(`Downloaded ${result.filename}`);
      onExportComplete({
        volumeCount: 1,
        chapterCount: chapters.length,
        totalWords: volume.wordCount,
        filenames: [result.filename],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate EPUB file.');
    } finally {
      setExporting(null);
    }
  }

  async function handleDownloadAll() {
    if (volumes.length === 0) return;
    setError('');
    setSuccessMsg('');
    setExporting('all');
    try {
      const built: Array<{ filename: string; uint8Array: Uint8Array; blob: Blob }> = [];
      let totalCh = 0;
      let totalWords = 0;
      for (const vol of volumes) {
        const chapters = resolveVolumeChapters(vol.chapters);
        const res = await generateVolumeEpub({
          metadata: profile.metadata,
          volume: vol,
          totalVolumes: volumes.length,
          chapters,
          includeTitlePage,
          includeNotes,
        });
        built.push(res);
        totalCh += chapters.length;
        totalWords += vol.wordCount;
      }
      if (built.length === 1) {
        triggerDownload(built[0].blob, built[0].filename);
        setSuccessMsg(`Downloaded ${built[0].filename}`);
      } else {
        const zipRes = await bundleVolumesZip(profile.metadata.title || profile.name, built);
        triggerDownload(zipRes.blob, zipRes.filename);
        setSuccessMsg(`Downloaded ${zipRes.filename} (${built.length} EPUB files)`);
      }
      onExportComplete({
        volumeCount: built.length,
        chapterCount: totalCh,
        totalWords,
        filenames: built.map((b) => b.filename),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to bundle volumes.');
    } finally {
      setExporting(null);
    }
  }

  const uncachedIncluded = profile.chapters.filter((ch) => ch.included && ch.status !== 'cached').length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-epub-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] shadow-xl">
        <div className="flex items-start justify-between border-b border-[var(--color-hairline)] px-6 py-4">
          <div>
            <h2 id="export-epub-title" className="font-display text-xl font-semibold text-[var(--color-ink)]">
              Export EPUB 3 Package
            </h2>
            <p className="mt-0.5 text-sm text-[var(--color-ink-muted)]">
              {profile.metadata.title || profile.name} · {volumes.length} volume{volumes.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] hover:text-[var(--color-ink)] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5 space-y-6">
          {uncachedIncluded > 0 && (
            <div className="rounded-md border border-[var(--color-warn)]/30 bg-[var(--color-warn-soft)] px-4 py-3 text-sm text-[var(--color-warn)]">
              {uncachedIncluded} included chapter{uncachedIncluded === 1 ? ' is' : 's are'} not cached locally yet. They will export as placeholders until fetched or cached.
            </div>
          )}

          {error && (
            <div className="rounded-md border border-[var(--color-danger)]/30 bg-[var(--color-danger-soft)] px-4 py-3 text-sm text-[var(--color-danger)]">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="flex items-center gap-2 rounded-md border border-[var(--color-ok)]/30 bg-[var(--color-ok-soft)] px-4 py-3 text-sm text-[var(--color-ok)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Options */}
          <div className="flex flex-wrap items-center gap-6 border-b border-[var(--color-hairline)] pb-4 text-sm">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeTitlePage}
                onChange={(e) => setIncludeTitlePage(e.target.checked)}
                className="h-4 w-4 accent-[var(--color-accent)]"
              />
              <span>Include Title &amp; Metadata Page</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeNotes}
                onChange={(e) => setIncludeNotes(e.target.checked)}
                className="h-4 w-4 accent-[var(--color-accent)]"
              />
              <span>Include Chapter Summaries &amp; Author Notes</span>
            </label>
          </div>

          {/* Volume breakdown */}
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-ink)]">Volumes to Export</h3>
            {volumes.length === 0 ? (
              <p className="mt-2 text-sm text-[var(--color-ink-muted)]">
                No chapters are currently included. Enable at least one chapter on the Chapters tab.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[var(--color-hairline)] rounded-md border border-[var(--color-hairline)]">
                {volumes.map((vol) => (
                  <div
                    key={vol.index}
                    className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-medium text-[var(--color-ink)]">
                        <BookOpen className="h-4 w-4 shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
                        <span className="truncate">{vol.title}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--color-ink-muted)] tabular-nums">
                        Chapters {vol.startOrder}–{vol.endOrder} · {vol.chapters.length} chapter{vol.chapters.length === 1 ? '' : 's'} · {formatNumber(vol.wordCount)} words
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={exporting !== null}
                      onClick={() => handleDownloadVolume(vol.index)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      {exporting === vol.index ? 'Building…' : 'Download EPUB'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Metadata mapping checklist */}
          <div>
            <h3 className="text-sm font-semibold text-[var(--color-ink)]">Mapped EPUB 3 Metadata</h3>
            <div className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-3">
              {metaChecklist.map((item) => (
                <div key={item.label} className="flex items-center justify-between border-b border-[var(--color-hairline)]/60 py-1">
                  <span className="font-mono text-[var(--color-ink-muted)]">{item.label}</span>
                  <span className={item.present ? 'font-medium text-[var(--color-ok)]' : 'text-[var(--color-ink-faint)]'}>
                    {item.present ? 'Mapped' : 'Empty'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--color-hairline)] bg-[var(--color-subtle)]/50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-4 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={volumes.length === 0 || exporting !== null}
            onClick={handleDownloadAll}
            className="inline-flex items-center gap-2 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <FolderArchive className="h-3.5 w-3.5" aria-hidden="true" />
            {exporting === 'all'
              ? 'Generating…'
              : volumes.length > 1
                ? `Download All ${volumes.length} Volumes (.zip)`
                : 'Download EPUB'}
          </button>
        </div>
      </div>
    </div>
  );
}
