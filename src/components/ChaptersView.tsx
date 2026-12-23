import { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  FilePlus2,
  Globe,
  Link2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  CachedPage,
  ChapterEntry,
  SiteParser,
  StoryProfile,
} from '../types/archiver';
import { applyExtractedMetadata, runParserOnHtml } from '../utils/parserEngine';
import { splitChaptersIntoVolumes } from '../utils/volumeSplitter';
import { extractHost, findMatchingParserId, isSafeHttpUrl } from '../utils/url';
import { formatNumber } from '../utils/xml';

interface ChaptersViewProps {
  profile: StoryProfile;
  parsers: SiteParser[];
  cachedPages: CachedPage[];
  relayReady: boolean;
  onUpdateProfile: (profile: StoryProfile) => void;
  onCopyParserForChapterSite: (sourceParserId: string, chapter: ChapterEntry) => void;
  onCreateParserForChapterSite: (chapter: ChapterEntry) => void;
  onFetchChapterViaRelay: (chapter: ChapterEntry) => Promise<void>;
  onOpenBrowserTab: () => void;
}

export function ChaptersView({
  profile,
  parsers,
  cachedPages,
  relayReady,
  onUpdateProfile,
  onCopyParserForChapterSite,
  onCreateParserForChapterSite,
  onFetchChapterViaRelay,
  onOpenBrowserTab,
}: ChaptersViewProps) {
  const [selectedTocCacheId, setSelectedTocCacheId] = useState<string>(
    cachedPages.find((p) => p.profileId === profile.id && p.role === 'toc')?.id ??
      cachedPages[0]?.id ??
      ''
  );
  const [discoverParserId, setDiscoverParserId] = useState<string>(profile.defaultParserId);
  const [manualUrl, setManualUrl] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [previewChapterId, setPreviewChapterId] = useState<string>(profile.chapters[0]?.id ?? '');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [fetchingId, setFetchingId] = useState<string | null>(null);

  const parserById = useMemo(() => {
    const m = new Map<string, SiteParser>();
    for (const p of parsers) m.set(p.id, p);
    return m;
  }, [parsers]);

  const cacheById = useMemo(() => {
    const m = new Map<string, CachedPage>();
    for (const p of cachedPages) m.set(p.id, p);
    return m;
  }, [cachedPages]);

  const volumes = useMemo(
    () =>
      splitChaptersIntoVolumes(
        profile.chapters,
        profile.volumeLimiter,
        profile.metadata.title || profile.name
      ),
    [profile.chapters, profile.volumeLimiter, profile.metadata.title, profile.name]
  );

  const activePreviewChapter = useMemo(
    () => profile.chapters.find((c) => c.id === previewChapterId) ?? null,
    [profile.chapters, previewChapterId]
  );

  const previewExtraction = useMemo(() => {
    if (!activePreviewChapter) return null;
    const page = activePreviewChapter.cachedPageId
      ? cacheById.get(activePreviewChapter.cachedPageId)
      : cachedPages.find((p) => p.url === activePreviewChapter.url);
    if (!page) return null;
    const parser =
      parserById.get(activePreviewChapter.parserId) ??
      parserById.get(profile.defaultParserId) ??
      parsers[0];
    if (!parser) return null;
    return runParserOnHtml(parser, page.html, page.url, page.statusCode);
  }, [activePreviewChapter, cacheById, cachedPages, parserById, profile.defaultParserId, parsers]);

  const sanitizedPreviewHtml = useMemo(() => {
    if (!previewExtraction?.cleanedChapterHtml) return '';
    return DOMPurify.sanitize(previewExtraction.cleanedChapterHtml);
  }, [previewExtraction]);

  function handleDiscoverFromCache() {
    setErrorMsg('');
    setStatusMsg('');
    const page = cacheById.get(selectedTocCacheId);
    if (!page) {
      setErrorMsg('Select a cached TOC or index page first.');
      return;
    }
    const parser = parserById.get(discoverParserId) ?? parserById.get(profile.defaultParserId);
    if (!parser) {
      setErrorMsg('Select a valid parser to discover chapters.');
      return;
    }
    const res = runParserOnHtml(parser, page.html, page.url);
    if (res.chapterLinks.length === 0) {
      setErrorMsg(`No chapter URLs matched "${parser.chapterUrlRule.expression}" on ${page.title}.`);
      return;
    }

    const existingUrls = new Set(profile.chapters.map((c) => c.url));
    const added: ChapterEntry[] = [];
    let nextOrder = profile.chapters.length + 1;

    for (const link of res.chapterLinks) {
      if (existingUrls.has(link.url)) continue;
      existingUrls.add(link.url);
      const matchedCache = cachedPages.find((cp) => cp.url === link.url);
      const assignedParserId = findMatchingParserId(
        link.url,
        parsers,
        profile.siteParserMap,
        profile.defaultParserId
      );
      let wordCount = 0;
      let volumeMarker: string | undefined;
      if (matchedCache) {
        const chParser = parserById.get(assignedParserId) ?? parser;
        const chRes = runParserOnHtml(chParser, matchedCache.html, matchedCache.url);
        wordCount = chRes.chapterWordCount;
        volumeMarker = chRes.singleValues.volumeMarker;
      }
      added.push({
        id: `ch_${Date.now().toString(36)}_${nextOrder}`,
        order: nextOrder++,
        title: link.title,
        url: link.url,
        host: link.host,
        parserId: assignedParserId,
        status: matchedCache ? 'cached' : 'pending',
        cachedPageId: matchedCache?.id,
        wordCount,
        volumeMarker,
        included: true,
      });
    }

    const updatedMetadata = profile.autoFillMetadataFromParser
      ? applyExtractedMetadata(profile.metadata, res, false)
      : profile.metadata;

    onUpdateProfile({
      ...profile,
      metadata: updatedMetadata,
      chapters: [...profile.chapters, ...added],
      updatedAt: new Date().toISOString(),
    });

    setStatusMsg(
      added.length > 0
        ? `Added ${added.length} new chapter URL${added.length === 1 ? '' : 's'} from ${page.title}.`
        : `All ${res.chapterLinks.length} discovered chapter URLs are already in the queue.`
    );
  }

  function handleAddManualChapter() {
    setErrorMsg('');
    setStatusMsg('');
    const trimmed = manualUrl.trim();
    if (!isSafeHttpUrl(trimmed)) {
      setErrorMsg('Enter a valid http:// or https:// chapter URL.');
      return;
    }
    const host = extractHost(trimmed);
    const assignedParserId = findMatchingParserId(
      trimmed,
      parsers,
      profile.siteParserMap,
      profile.defaultParserId
    );
    const matchedCache = cachedPages.find((cp) => cp.url === trimmed);
    const newCh: ChapterEntry = {
      id: `ch_${Date.now().toString(36)}_${profile.chapters.length + 1}`,
      order: profile.chapters.length + 1,
      title: manualTitle.trim() || `Chapter ${profile.chapters.length + 1}`,
      url: trimmed,
      host,
      parserId: assignedParserId,
      status: matchedCache ? 'cached' : 'pending',
      cachedPageId: matchedCache?.id,
      wordCount: 0,
      included: true,
    };
    onUpdateProfile({
      ...profile,
      chapters: [...profile.chapters, newCh],
      updatedAt: new Date().toISOString(),
    });
    setManualUrl('');
    setManualTitle('');
    setPreviewChapterId(newCh.id);
    setStatusMsg(`Added chapter on ${host}.`);
  }

  function renumberChapters(list: ChapterEntry[]): ChapterEntry[] {
    return list.map((c, idx) => ({ ...c, order: idx + 1 }));
  }

  function moveChapter(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= profile.chapters.length) return;
    const copy = [...profile.chapters];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onUpdateProfile({
      ...profile,
      chapters: renumberChapters(copy),
      updatedAt: new Date().toISOString(),
    });
  }

  function removeChapter(id: string) {
    onUpdateProfile({
      ...profile,
      chapters: renumberChapters(profile.chapters.filter((c) => c.id !== id)),
      updatedAt: new Date().toISOString(),
    });
    if (previewChapterId === id) {
      setPreviewChapterId('');
    }
  }

  function assignParserToChapter(chapter: ChapterEntry, newParserId: string, applyToHost = true) {
    const updatedMap = applyToHost && chapter.host
      ? { ...profile.siteParserMap, [chapter.host]: newParserId }
      : profile.siteParserMap;

    const updatedChapters = profile.chapters.map((c) => {
      if (c.id === chapter.id || (applyToHost && chapter.host && c.host === chapter.host)) {
        const cached = c.cachedPageId ? cacheById.get(c.cachedPageId) : undefined;
        const p = parserById.get(newParserId);
        let wordCount = c.wordCount;
        let volumeMarker = c.volumeMarker;
        if (cached && p) {
          const res = runParserOnHtml(p, cached.html, cached.url);
          wordCount = res.chapterWordCount || wordCount;
          volumeMarker = res.singleValues.volumeMarker ?? volumeMarker;
        }
        return { ...c, parserId: newParserId, wordCount, volumeMarker };
      }
      return c;
    });

    onUpdateProfile({
      ...profile,
      siteParserMap: updatedMap,
      chapters: updatedChapters,
      updatedAt: new Date().toISOString(),
    });
    setStatusMsg(
      applyToHost && chapter.host
        ? `Assigned "${parserById.get(newParserId)?.name ?? newParserId}" to all chapters on ${chapter.host}.`
        : `Updated parser for Chapter ${chapter.order}.`
    );
  }

  async function handleFetchClick(ch: ChapterEntry) {
    setErrorMsg('');
    setFetchingId(ch.id);
    try {
      await onFetchChapterViaRelay(ch);
      setStatusMsg(`Fetched & cached Chapter ${ch.order} from ${ch.host}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to fetch chapter.');
    } finally {
      setFetchingId(null);
    }
  }

  const defaultHost = extractHost(profile.storyUrl);

  return (
    <div className="space-y-6">
      {/* Discovery & Manual Add bar */}
      <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[var(--color-ink)]">
              Chapters &amp; Site Migrations
            </h1>
            <p className="text-sm text-[var(--color-ink-muted)]">
              Discover chapter URLs from cached pages, switch or clone parsers when a story moves domains, and preview volume splits.
            </p>
          </div>
          {!relayReady && (
            <button
              type="button"
              onClick={onOpenBrowserTab}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs font-medium text-[var(--color-accent)] hover:bg-[var(--color-accent-soft)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              Connect RelayBrowser
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-[var(--color-hairline)] pt-4 lg:grid-cols-[1fr_240px_auto] items-end">
          <div>
            <label htmlFor="discover-cache" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Discover Chapter URLs from Cached Page
            </label>
            <select
              id="discover-cache"
              value={selectedTocCacheId}
              onChange={(e) => setSelectedTocCacheId(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
            >
              {cachedPages.length === 0 && <option value="">No cached pages available</option>}
              {cachedPages.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.role.toUpperCase()}] {p.title} ({p.host})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="discover-parser" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              URL List Parser
            </label>
            <select
              id="discover-parser"
              value={discoverParserId}
              onChange={(e) => setDiscoverParserId(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
            >
              {parsers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={handleDiscoverFromCache}
            disabled={!selectedTocCacheId}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-40 whitespace-nowrap cursor-pointer"
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            Extract URLs
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-[var(--color-hairline)] pt-4 lg:grid-cols-[1fr_240px_auto] items-end">
          <div>
            <label htmlFor="manual-ch-url" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Add Chapter URL Manually (supports cross-site migration)
            </label>
            <input
              id="manual-ch-url"
              type="url"
              value={manualUrl}
              onChange={(e) => setManualUrl(e.target.value)}
              placeholder="https://new-host.example.com/story/chapter-7"
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="manual-ch-title" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Chapter Title (optional)
            </label>
            <input
              id="manual-ch-title"
              type="text"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              placeholder="Chapter 7: New Domain"
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
            />
          </div>
          <button
            type="button"
            onClick={handleAddManualChapter}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-subtle)] whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Chapter
          </button>
        </div>

        {statusMsg && (
          <p className="rounded-md bg-[var(--color-ok-soft)] px-3 py-2 text-xs font-medium text-[var(--color-ok)]">
            {statusMsg}
          </p>
        )}
        {errorMsg && (
          <p className="rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--color-danger)]">
            {errorMsg}
          </p>
        )}
      </section>

      {/* Main Split: Chapter Queue + Reader Preview */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.35fr_0.95fr] items-start">
        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-hairline)] px-4 py-3">
            <h2 className="text-sm font-semibold text-[var(--color-ink)] tabular-nums">
              Chapter Queue ({profile.chapters.length}) · {volumes.length} volume{volumes.length === 1 ? '' : 's'}
            </h2>
            <span className="text-xs text-[var(--color-ink-muted)] tabular-nums">
              {profile.chapters.filter((c) => c.included).length} included
            </span>
          </div>

          {profile.chapters.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--color-ink-muted)]">
              No chapters queued yet. Extract URLs from a cached Table of Contents page or add a URL above.
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-hairline)]">
              {profile.chapters.map((ch, idx) => {
                const prevHost = idx > 0 ? profile.chapters[idx - 1].host : defaultHost;
                const isSiteSwitch = Boolean(ch.host && prevHost && ch.host !== prevHost);
                const volInfo = volumes.find((v) => v.chapters.some((vc) => vc.id === ch.id));
                const isPreviewing = ch.id === previewChapterId;

                return (
                  <div
                    key={ch.id}
                    className={`px-4 py-3 transition-colors ${
                      isPreviewing ? 'bg-[var(--color-accent-soft)]/50' : 'hover:bg-[var(--color-subtle)]/40'
                    }`}
                  >
                    {isSiteSwitch && (
                      <p className="mb-2 text-xs font-medium text-[var(--color-warn)]">
                        Site migration detected: {prevHost} → {ch.host}. Switch, copy, or create a parser for this site below.
                      </p>
                    )}

                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          aria-label={`Include ${ch.title}`}
                          checked={ch.included}
                          onChange={(e) =>
                            onUpdateProfile({
                              ...profile,
                              chapters: profile.chapters.map((c) =>
                                c.id === ch.id ? { ...c, included: e.target.checked } : c
                              ),
                              updatedAt: new Date().toISOString(),
                            })
                          }
                          className="mt-1 h-4 w-4 accent-[var(--color-accent)] shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono text-xs text-[var(--color-ink-faint)] tabular-nums">
                              {String(ch.order).padStart(2, '0')}
                            </span>
                            <button
                              type="button"
                              onClick={() => setPreviewChapterId(ch.id)}
                              className="text-left text-sm font-semibold text-[var(--color-ink)] hover:text-[var(--color-accent)] truncate cursor-pointer"
                            >
                              {ch.title}
                            </button>
                          </div>
                          <p className="mt-0.5 text-xs text-[var(--color-ink-muted)] tabular-nums">
                            <span className="font-mono">{ch.host || 'unknown-host'}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{formatNumber(ch.wordCount)} words</span>
                            <span aria-hidden="true"> · </span>
                            <span
                              className={
                                ch.status === 'cached'
                                  ? 'text-[var(--color-ok)] font-medium'
                                  : ch.status === 'flagged'
                                    ? 'text-[var(--color-warn)] font-medium'
                                    : ch.status === 'error'
                                      ? 'text-[var(--color-danger)] font-medium'
                                      : ''
                              }
                            >
                              {ch.status === 'cached'
                                ? 'Cached'
                                : ch.status === 'flagged'
                                  ? 'Flagged'
                                  : ch.status === 'error'
                                    ? 'Error'
                                    : 'Pending'}
                            </span>
                            {volInfo && volumes.length > 1 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span>Vol {volInfo.index}</span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Row actions */}
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewChapterId(ch.id)}
                          aria-label={`Preview chapter ${ch.order}`}
                          className="rounded p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] hover:text-[var(--color-accent)] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        {relayReady && (
                          <button
                            type="button"
                            disabled={fetchingId === ch.id}
                            onClick={() => handleFetchClick(ch)}
                            aria-label={`Fetch chapter ${ch.order} via RelayBrowser`}
                            className="rounded p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] hover:text-[var(--color-accent)] disabled:opacity-40 cursor-pointer"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${fetchingId === ch.id ? 'animate-spin' : ''}`} />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveChapter(idx, -1)}
                          aria-label={`Move chapter ${ch.order} up`}
                          className="rounded p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === profile.chapters.length - 1}
                          onClick={() => moveChapter(idx, 1)}
                          aria-label={`Move chapter ${ch.order} down`}
                          className="rounded p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeChapter(ch.id)}
                          aria-label={`Remove chapter ${ch.order}`}
                          className="rounded p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] hover:text-[var(--color-danger)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Per-chapter / per-site parser controls (Switch / Copy / Create New) */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-6 text-xs">
                      <label htmlFor={`psr-sel-${ch.id}`} className="text-[var(--color-ink-faint)]">
                        Site parser:
                      </label>
                      <select
                        id={`psr-sel-${ch.id}`}
                        value={ch.parserId}
                        onChange={(e) => assignParserToChapter(ch, e.target.value, true)}
                        className="rounded border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-2 py-1 text-xs text-[var(--color-ink)]"
                      >
                        {parsers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onCopyParserForChapterSite(ch.parserId, ch)}
                        className="inline-flex items-center gap-1 rounded border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] whitespace-nowrap cursor-pointer"
                      >
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy for {ch.host || 'site'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onCreateParserForChapterSite(ch)}
                        className="inline-flex items-center gap-1 rounded border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] whitespace-nowrap cursor-pointer"
                      >
                        <FilePlus2 className="h-3 w-3" aria-hidden="true" />
                        New parser
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Chapter Reader Preview */}
        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] overflow-hidden xl:sticky xl:top-20">
          <div className="border-b border-[var(--color-hairline)] px-5 py-3">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">Chapter Preview</h2>
            {activePreviewChapter && (
              <p className="mt-0.5 truncate font-mono text-xs text-[var(--color-ink-faint)]">
                {parserById.get(activePreviewChapter.parserId)?.name ?? 'No parser'} · {activePreviewChapter.host}
              </p>
            )}
          </div>
          <div className="max-h-[70vh] overflow-y-auto px-6 py-5">
            {!activePreviewChapter ? (
              <p className="text-sm text-[var(--color-ink-muted)]">Select a chapter to inspect its extracted prose.</p>
            ) : !previewExtraction ? (
              <div className="space-y-2 text-sm text-[var(--color-ink-muted)]">
                <p>No cached HTML page is linked to <strong>{activePreviewChapter.title}</strong> yet.</p>
                <p className="text-xs">Fetch it using RelayBrowser or paste its HTML on the Cache tab.</p>
              </div>
            ) : (
              <div>
                <p className="text-xs text-[var(--color-ink-faint)] tabular-nums">
                  Chapter {activePreviewChapter.order}
                  {previewExtraction.singleValues.volumeMarker
                    ? ` · ${previewExtraction.singleValues.volumeMarker}`
                    : ''}
                  {` · ${formatNumber(previewExtraction.chapterWordCount)} words`}
                </p>
                <h3 className="mt-1 font-display text-2xl font-semibold text-[var(--color-ink)]">
                  {previewExtraction.singleValues.chapterTitle || activePreviewChapter.title}
                </h3>
                {previewExtraction.sanityIssues.length > 0 && (
                  <div
                    role="alert"
                    className="mt-4 space-y-2 rounded-md border border-[var(--color-danger)]/30 bg-[var(--color-danger-soft)] px-4 py-3 text-xs"
                  >
                    <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-danger)]">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Sanity Check Triggered ({previewExtraction.sanityIssues.length})
                    </p>
                    {previewExtraction.sanityIssues.map((issue) => (
                      <div key={issue.ruleId} className="space-y-0.5 text-[var(--color-ink)]">
                        <p className="font-medium">
                          <span className="inline-flex items-center gap-1 mr-1.5 uppercase text-[10px] tracking-wide font-semibold text-[var(--color-danger)]">
                            {issue.severity === 'warn' && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
                            {issue.severity}
                          </span>
                          {issue.label}
                          {issue.statusCode ? ` (HTTP ${issue.statusCode})` : ''}
                        </p>
                        <p className="text-[var(--color-ink-muted)]">{issue.message}</p>
                        {issue.matchedText && (
                          <p className="font-mono text-[11px] text-[var(--color-ink-faint)] truncate">
                            Matched: {issue.matchedText}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {previewExtraction.singleValues.chapterNotesBefore && (
                  <div className="mt-4 rounded-md bg-[var(--color-subtle)] px-4 py-3 text-xs text-[var(--color-ink-muted)]">
                    <span className="font-semibold text-[var(--color-ink)]">Author Note: </span>
                    {previewExtraction.singleValues.chapterNotesBefore}
                  </div>
                )}
                {sanitizedPreviewHtml ? (
                  <div
                    className="story-prose mt-5 text-[15px]"
                    dangerouslySetInnerHTML={{ __html: sanitizedPreviewHtml }}
                  />
                ) : (
                  <p className="mt-4 text-sm text-[var(--color-danger)]">
                    The assigned parser did not match any chapter content on this cached page. Adjust the selector in the Parsers tab.
                  </p>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
