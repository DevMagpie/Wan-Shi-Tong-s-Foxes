/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { LibraryView } from './components/LibraryView';
import { ChaptersView } from './components/ChaptersView';
import { ParsersView } from './components/ParsersView';
import { CacheView } from './components/CacheView';
import { BrowserView } from './components/BrowserView';
import { ExportEpubModal } from './components/ExportEpubModal';
import { ParserExchangeModal } from './components/ParserExchangeModal';
import { InterventionModal } from './components/InterventionModal';
import type {
  CachedPage,
  CachedPageRole,
  ChapterEntry,
  RelayConnectionConfig,
  RelayInterventionFlag,
  SiteParser,
  StoryProfile,
  WorkspaceTab,
} from './types/archiver';
import {
  clearAllCachedPages,
  deleteCachedPage,
  getAllCachedPages,
  loadActiveProfileId,
  loadParsers,
  loadProfiles,
  loadRelayConfig,
  saveActiveProfileId,
  saveCachedPage,
  saveCachedPagesBatch,
  saveParsers,
  saveProfiles,
  saveRelayConfig,
} from './services/storage';
import {
  flagRelaySession,
  getRelayFlagStatus,
  scrapeWithRelay,
  waitForRelayFlag,
} from './services/relayBrowserClient';
import {
  cloneParserForSite,
  createBlankParserForSite,
} from './utils/parserExchange';
import { applyExtractedMetadata, evaluateSanityRules, runParserOnHtml } from './utils/parserEngine';
import { createDefaultSanityRules } from './utils/sanityDefaults';
import { extractHost } from './utils/url';
import { SEED_CACHED_PAGES, SEED_PARSERS, SEED_PROFILES } from './utils/seedData';

interface ActiveIntervention {
  flagId: string;
  targetUrl: string;
  reason: string;
  expectedSelector?: string;
  role: CachedPageRole;
  chapterId?: string;
  extractSelector?: string;
  expectedText?: string;
}

function createEmptyProfile(defaultParserId: string): StoryProfile {
  const now = new Date().toISOString();
  const id = `prof_${Date.now().toString(36)}`;
  return {
    id,
    name: 'Untitled Story',
    storyUrl: '',
    tocUrl: '',
    defaultParserId,
    singleChapter: false,
    siteParserMap: {},
    autoFillMetadataFromParser: true,
    metadata: {
      title: 'Untitled Story',
      subtitle: '',
      authors: [{ name: '', role: 'aut', fileAs: '' }],
      contributors: [],
      identifier: `urn:foliovault:${id}`,
      identifierScheme: 'uuid',
      language: 'en',
      description: '',
      subjects: [],
      publishDate: '',
      createdDate: '',
      modifiedDate: now,
      publisher: '',
      source: '',
      rights: '',
      type: 'Original Work',
      format: 'application/epub+zip',
      relation: '',
      coverage: '',
      collectionName: '',
      collectionType: 'series',
      collectionPosition: '',
      genres: [],
      fandoms: [],
      platforms: [],
      rating: '',
      status: 'Ongoing',
      storyNotes: '',
      custom: {},
    },
    volumeLimiter: {
      mode: 'single',
      maxChaptersPerVolume: 20,
      maxWordsPerVolume: 60000,
      markerPattern: '',
      minTrailingChapters: 0,
      volumeTitleTemplate: '{title} — Volume {vol}',
      customRanges: [],
    },
    chapters: [],
    archiveHistory: [],
    createdAt: now,
    updatedAt: now,
  };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('library');
  const [parsers, setParsers] = useState<SiteParser[]>(() => {
    const loaded = loadParsers();
    if (!loaded) return SEED_PARSERS;
    return loaded.map((p) =>
      p.sanityRules ? p : { ...p, sanityRules: createDefaultSanityRules() }
    );
  });
  const [profiles, setProfiles] = useState<StoryProfile[]>(() => loadProfiles() ?? SEED_PROFILES);
  const [activeProfileId, setActiveProfileId] = useState<string>(() => {
    const saved = loadActiveProfileId();
    const loadedProfiles = loadProfiles() ?? SEED_PROFILES;
    return saved && loadedProfiles.some((p) => p.id === saved) ? saved : loadedProfiles[0].id;
  });
  const [activeParserId, setActiveParserId] = useState<string>(() => {
    const loaded = loadParsers() ?? SEED_PARSERS;
    return loaded[0]?.id ?? '';
  });

  const [cachedPages, setCachedPages] = useState<CachedPage[]>([]);
  const [cacheLoaded, setCacheLoaded] = useState(false);

  const [relayConfig, setRelayConfig] = useState<RelayConnectionConfig>(() => loadRelayConfig());
  // API key stays strictly in memory for security
  const [relayApiKey, setRelayApiKey] = useState('');

  const [showExportModal, setShowExportModal] = useState(false);
  const [exchangeModal, setExchangeModal] = useState<{
    mode: 'export' | 'import';
    parsers: SiteParser[];
  } | null>(null);

  const [intervention, setIntervention] = useState<ActiveIntervention | null>(null);
  const [flagDetails, setFlagDetails] = useState<RelayInterventionFlag | null>(null);
  const [waitingFlag, setWaitingFlag] = useState(false);
  const [flagError, setFlagError] = useState('');
  const waitAbortRef = useRef<AbortController | null>(null);

  // Hydrate IndexedDB local cache on mount, seeding sample pages once if empty
  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      const existing = await getAllCachedPages();
      if (cancelled) return;
      if (existing.length === 0) {
        const seededFlag = localStorage.getItem('foliovault.cacheSeeded.v1');
        if (!seededFlag) {
          await saveCachedPagesBatch(SEED_CACHED_PAGES);
          localStorage.setItem('foliovault.cacheSeeded.v1', '1');
          if (!cancelled) setCachedPages(SEED_CACHED_PAGES);
        } else {
          setCachedPages([]);
        }
      } else {
        setCachedPages(existing);
      }
      setCacheLoaded(true);
    }
    hydrate();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    saveProfiles(profiles);
  }, [profiles]);

  useEffect(() => {
    saveParsers(parsers);
  }, [parsers]);

  useEffect(() => {
    saveActiveProfileId(activeProfileId);
  }, [activeProfileId]);

  useEffect(() => {
    saveRelayConfig(relayConfig);
  }, [relayConfig]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0],
    [profiles, activeProfileId]
  );

  const relayReady = Boolean(relayConfig.appId.trim() && relayApiKey.trim());

  function handleUpdateProfile(updated: StoryProfile) {
    setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  function handleCreateProfile() {
    const fresh = createEmptyProfile(parsers[0]?.id ?? '');
    setProfiles((prev) => [fresh, ...prev]);
    setActiveProfileId(fresh.id);
  }

  function handleDuplicateProfile(id: string) {
    const target = profiles.find((p) => p.id === id);
    if (!target) return;
    const now = new Date().toISOString();
    const copy: StoryProfile = {
      ...target,
      id: `prof_${Date.now().toString(36)}`,
      name: `${target.name} (Copy)`,
      metadata: {
        ...target.metadata,
        title: `${target.metadata.title} (Copy)`,
        authors: target.metadata.authors.map((a) => ({ ...a })),
        contributors: target.metadata.contributors.map((c) => ({ ...c })),
        subjects: [...target.metadata.subjects],
        genres: [...target.metadata.genres],
        fandoms: [...target.metadata.fandoms],
        platforms: [...target.metadata.platforms],
        custom: { ...target.metadata.custom },
      },
      chapters: target.chapters.map((c) => ({ ...c, id: `ch_${Date.now().toString(36)}_${c.order}` })),
      siteParserMap: { ...target.siteParserMap },
      archiveHistory: [],
      createdAt: now,
      updatedAt: now,
    };
    setProfiles((prev) => [copy, ...prev]);
    setActiveProfileId(copy.id);
  }

  function handleDeleteProfile(id: string) {
    if (profiles.length <= 1) return;
    const remaining = profiles.filter((p) => p.id !== id);
    setProfiles(remaining);
    if (activeProfileId === id) {
      setActiveProfileId(remaining[0].id);
    }
  }

  function handleUpdateParser(updated: SiteParser) {
    setParsers((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  function handleCreateParser() {
    const fresh = createBlankParserForSite();
    setParsers((prev) => [fresh, ...prev]);
    setActiveParserId(fresh.id);
  }

  function handleDuplicateParser(id: string) {
    const source = parsers.find((p) => p.id === id);
    if (!source) return;
    const copy = cloneParserForSite(source, '');
    setParsers((prev) => [copy, ...prev]);
    setActiveParserId(copy.id);
  }

  function handleDeleteParser(id: string) {
    if (parsers.length <= 1) return;
    const remaining = parsers.filter((p) => p.id !== id);
    setParsers(remaining);
    if (activeParserId === id) {
      setActiveParserId(remaining[0].id);
    }
  }

  function handleCopyParserForChapterSite(sourceParserId: string, chapter: ChapterEntry) {
    const source = parsers.find((p) => p.id === sourceParserId) ?? parsers[0];
    if (!source) return;
    const cloned = cloneParserForSite(source, chapter.url || chapter.host);
    setParsers((prev) => [cloned, ...prev]);
    setActiveParserId(cloned.id);

    const updatedMap = chapter.host
      ? { ...activeProfile.siteParserMap, [chapter.host]: cloned.id }
      : activeProfile.siteParserMap;

    handleUpdateProfile({
      ...activeProfile,
      siteParserMap: updatedMap,
      chapters: activeProfile.chapters.map((c) =>
        c.id === chapter.id || (chapter.host && c.host === chapter.host)
          ? { ...c, parserId: cloned.id }
          : c
      ),
      updatedAt: new Date().toISOString(),
    });
    setActiveTab('parsers');
  }

  function handleCreateParserForChapterSite(chapter: ChapterEntry) {
    const fresh = createBlankParserForSite(chapter.url || chapter.host);
    setParsers((prev) => [fresh, ...prev]);
    setActiveParserId(fresh.id);

    const updatedMap = chapter.host
      ? { ...activeProfile.siteParserMap, [chapter.host]: fresh.id }
      : activeProfile.siteParserMap;

    handleUpdateProfile({
      ...activeProfile,
      siteParserMap: updatedMap,
      chapters: activeProfile.chapters.map((c) =>
        c.id === chapter.id || (chapter.host && c.host === chapter.host)
          ? { ...c, parserId: fresh.id }
          : c
      ),
      updatedAt: new Date().toISOString(),
    });
    setActiveTab('parsers');
  }

  function handleImportParsers(imported: SiteParser[], strategy: 'copy' | 'overwrite') {
    setParsers((prev) => {
      const next = [...prev];
      for (const imp of imported) {
        const idx = next.findIndex((p) => p.id === imp.id);
        if (idx >= 0 && strategy === 'overwrite') {
          next[idx] = imp;
        } else if (idx >= 0) {
          next.unshift({
            ...imp,
            id: `psr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            name: `${imp.name} (Imported)`,
          });
        } else {
          next.unshift(imp);
        }
      }
      return next;
    });
    if (imported[0]) setActiveParserId(imported[0].id);
  }

  async function handleSaveCachedPage(page: CachedPage) {
    await saveCachedPage(page);
    setCachedPages((prev) => {
      const filtered = prev.filter((p) => p.id !== page.id);
      return [page, ...filtered];
    });
  }

  async function handleDeleteCachedPage(id: string) {
    await deleteCachedPage(id);
    setCachedPages((prev) => prev.filter((p) => p.id !== id));
  }

  async function handleClearCache() {
    await clearAllCachedPages();
    setCachedPages([]);
  }

  async function performScrapeAndCache(params: {
    url: string;
    role: CachedPageRole;
    waitForSelector?: string;
    extractSelector?: string;
    expectedText?: string;
    autoFlagOnMissing: boolean;
    flagReason?: string;
    chapterId?: string;
  }) {
    const response = await scrapeWithRelay(relayConfig, relayApiKey, {
      url: params.url,
      waitForSelector: params.waitForSelector,
      extractSelector: params.extractSelector,
      expectedText: params.expectedText,
      autoFlagOnMissing: params.autoFlagOnMissing,
      flagReason: params.flagReason,
    });

    const { status, result } = response;
    if (status === 422 || result.flagged) {
      const flagId = result.flagId || 'unknown-flag';
      if (params.chapterId) {
        handleUpdateProfile({
          ...activeProfile,
          chapters: activeProfile.chapters.map((c) =>
            c.id === params.chapterId ? { ...c, status: 'flagged', activeFlagId: flagId } : c
          ),
          updatedAt: new Date().toISOString(),
        });
      }
      setFlagDetails(null);
      setFlagError('');
      setIntervention({
        flagId,
        targetUrl: result.url || params.url,
        reason: result.error || params.flagReason || 'Site blocked by CAPTCHA or login wall.',
        expectedSelector: params.waitForSelector || params.extractSelector,
        role: params.role,
        chapterId: params.chapterId,
        extractSelector: params.extractSelector,
        expectedText: params.expectedText,
      });
      throw new Error(`Paused for human intervention (flag ${flagId}).`);
    }

    const finalUrl = result.url || params.url;
    const html = result.extractedHtml || result.extractedText || '';
    const chapterForSanity = params.chapterId
      ? activeProfile.chapters.find((c) => c.id === params.chapterId)
      : undefined;
    const parserForSanity = parsers.find(
      (p) => p.id === (chapterForSanity?.parserId || activeProfile.defaultParserId)
    );
    const sanityIssues = evaluateSanityRules(
      parserForSanity?.sanityRules,
      html,
      result.statusCode
    );
    const flagIssue = sanityIssues.find((i) => i.severity === 'flag');
    const errorIssue = sanityIssues.find((i) => i.severity === 'error');

    if (flagIssue) {
      let flagId = 'sanity-flag';
      try {
        const flagged = await flagRelaySession(relayConfig, relayApiKey, {
          reason: `${flagIssue.label}: ${flagIssue.message}`,
          expectedSelector: params.waitForSelector || params.extractSelector,
          expectedText: params.expectedText,
          url: finalUrl,
          snapshotText: flagIssue.matchedText || '',
        });
        flagId = flagged.flagId || flagId;
      } catch (flagErr) {
        const fallbackMsg = flagErr instanceof Error ? flagErr.message : 'Unable to send flag to RelayBrowser.';
        setFlagError(fallbackMsg);
      }

      if (params.chapterId) {
        handleUpdateProfile({
          ...activeProfile,
          chapters: activeProfile.chapters.map((c) =>
            c.id === params.chapterId
              ? { ...c, status: 'flagged', activeFlagId: flagId, lastError: flagIssue.message }
              : c
          ),
          updatedAt: new Date().toISOString(),
        });
      }
      setFlagDetails(null);
      setIntervention({
        flagId,
        targetUrl: finalUrl,
        reason: `${flagIssue.label}: ${flagIssue.message}`,
        expectedSelector: params.waitForSelector || params.extractSelector,
        role: params.role,
        chapterId: params.chapterId,
        extractSelector: params.extractSelector,
        expectedText: params.expectedText,
      });
      throw new Error(`Sanity check paused scrape (${flagIssue.label}).`);
    }

    if (errorIssue) {
      if (params.chapterId) {
        handleUpdateProfile({
          ...activeProfile,
          chapters: activeProfile.chapters.map((c) =>
            c.id === params.chapterId
              ? { ...c, status: 'error', lastError: `${errorIssue.label}: ${errorIssue.message}` }
              : c
          ),
          updatedAt: new Date().toISOString(),
        });
      }
      throw new Error(`Sanity check rejected page (${errorIssue.label}): ${errorIssue.message}`);
    }

    const page: CachedPage = {
      id: `cache_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      profileId: activeProfile.id,
      url: finalUrl,
      host: extractHost(finalUrl),
      title: result.title || finalUrl,
      role: params.role,
      statusCode: result.statusCode,
      html,
      byteSize: html.length,
      cachedAt: new Date().toISOString(),
    };
    await handleSaveCachedPage(page);

    if (params.chapterId) {
      const ch = activeProfile.chapters.find((c) => c.id === params.chapterId);
      const parser = parsers.find((p) => p.id === (ch?.parserId || activeProfile.defaultParserId));
      const extracted = parser ? runParserOnHtml(parser, html, finalUrl, result.statusCode) : null;
      const updatedMeta =
        extracted && activeProfile.autoFillMetadataFromParser
          ? applyExtractedMetadata(activeProfile.metadata, extracted, false)
          : activeProfile.metadata;

      handleUpdateProfile({
        ...activeProfile,
        metadata: updatedMeta,
        chapters: activeProfile.chapters.map((c) =>
          c.id === params.chapterId
            ? {
                ...c,
                status: 'cached',
                cachedPageId: page.id,
                title: extracted?.singleValues.chapterTitle || c.title,
                wordCount: extracted?.chapterWordCount ?? c.wordCount,
                volumeMarker: extracted?.singleValues.volumeMarker ?? c.volumeMarker,
                activeFlagId: undefined,
                lastError: undefined,
              }
            : c
        ),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  async function handleFetchChapterViaRelay(chapter: ChapterEntry) {
    const parser = parsers.find((p) => p.id === chapter.parserId) ?? parsers[0];
    await performScrapeAndCache({
      url: chapter.url,
      role: 'chapter',
      waitForSelector: parser?.verifySelector || undefined,
      expectedText: parser?.verifyExpectedText || undefined,
      autoFlagOnMissing: true,
      flagReason: `CAPTCHA or login wall blocking ${chapter.title}`,
      chapterId: chapter.id,
    });
  }

  async function handleCheckFlagStatus() {
    if (!intervention) return;
    setFlagError('');
    try {
      const details = await getRelayFlagStatus(relayConfig, relayApiKey, intervention.flagId);
      setFlagDetails(details);
    } catch (err) {
      setFlagError(err instanceof Error ? err.message : 'Could not fetch flag status.');
    }
  }

  async function handleWaitAndRetry() {
    if (!intervention) return;
    setFlagError('');
    setWaitingFlag(true);
    const controller = new AbortController();
    waitAbortRef.current = controller;
    try {
      const res = await waitForRelayFlag(
        relayConfig,
        relayApiKey,
        intervention.flagId,
        60000,
        controller.signal
      );
      if (res.flag) setFlagDetails(res.flag);
      if (res.status === 'resolved') {
        const retryParams = { ...intervention };
        setIntervention(null);
        await performScrapeAndCache({
          url: retryParams.targetUrl,
          role: retryParams.role,
          waitForSelector: retryParams.expectedSelector,
          extractSelector: retryParams.extractSelector,
          expectedText: retryParams.expectedText,
          autoFlagOnMissing: true,
          flagReason: retryParams.reason,
          chapterId: retryParams.chapterId,
        });
      } else if (res.status === 'dismissed') {
        setFlagError('Flag was dismissed in RelayBrowser.');
      } else {
        setFlagError('Long-poll timed out before resolution. Click Wait & Auto-Retry again once fixed.');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setFlagError(err instanceof Error ? err.message : 'Wait failed.');
      }
    } finally {
      setWaitingFlag(false);
      waitAbortRef.current = null;
    }
  }

  function handleDismissIntervention() {
    waitAbortRef.current?.abort();
    setWaitingFlag(false);
    setIntervention(null);
    setFlagDetails(null);
    setFlagError('');
  }

  function handleExportComplete(record: {
    volumeCount: number;
    chapterCount: number;
    totalWords: number;
    filenames: string[];
  }) {
    handleUpdateProfile({
      ...activeProfile,
      archiveHistory: [
        {
          id: `arc_${Date.now().toString(36)}`,
          exportedAt: new Date().toISOString(),
          ...record,
        },
        ...activeProfile.archiveHistory,
      ],
      updatedAt: new Date().toISOString(),
    });
  }

  return (
    <div className="min-h-screen bg-[var(--color-canvas)] text-[var(--color-ink)]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenExport={() => setShowExportModal(true)}
        canExport={Boolean(activeProfile)}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
        {!cacheLoaded ? (
          <div className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-8 text-sm text-[var(--color-ink-muted)]">
            Loading local archive cache…
          </div>
        ) : activeTab === 'library' ? (
          <LibraryView
            profiles={profiles}
            activeProfile={activeProfile}
            parsers={parsers}
            onSelectProfile={setActiveProfileId}
            onCreateProfile={handleCreateProfile}
            onDuplicateProfile={handleDuplicateProfile}
            onDeleteProfile={handleDeleteProfile}
            onUpdateProfile={handleUpdateProfile}
            onGoToChapters={() => setActiveTab('chapters')}
          />
        ) : activeTab === 'chapters' ? (
          <ChaptersView
            profile={activeProfile}
            parsers={parsers}
            cachedPages={cachedPages}
            relayReady={relayReady}
            onUpdateProfile={handleUpdateProfile}
            onCopyParserForChapterSite={handleCopyParserForChapterSite}
            onCreateParserForChapterSite={handleCreateParserForChapterSite}
            onFetchChapterViaRelay={handleFetchChapterViaRelay}
            onOpenBrowserTab={() => setActiveTab('browser')}
          />
        ) : activeTab === 'parsers' ? (
          <ParsersView
            parsers={parsers}
            activeParserId={activeParserId}
            cachedPages={cachedPages}
            onSelectParser={setActiveParserId}
            onCreateParser={handleCreateParser}
            onDuplicateParser={handleDuplicateParser}
            onDeleteParser={handleDeleteParser}
            onUpdateParser={handleUpdateParser}
            onOpenExportSingle={(p) => setExchangeModal({ mode: 'export', parsers: [p] })}
            onOpenExportAll={() => setExchangeModal({ mode: 'export', parsers })}
            onOpenImport={() => setExchangeModal({ mode: 'import', parsers: [] })}
          />
        ) : activeTab === 'cache' ? (
          <CacheView
            cachedPages={cachedPages}
            activeProfile={activeProfile}
            onSavePage={handleSaveCachedPage}
            onDeletePage={handleDeleteCachedPage}
            onClearCache={handleClearCache}
          />
        ) : (
          <BrowserView
            config={relayConfig}
            apiKey={relayApiKey}
            activeProfile={activeProfile}
            onUpdateConfig={setRelayConfig}
            onSetApiKey={setRelayApiKey}
            onScrapeAndCache={performScrapeAndCache}
            onOpenFlagIntervention={(flagId, targetUrl, reason, selector) => {
              setFlagDetails(null);
              setFlagError('');
              setIntervention({
                flagId,
                targetUrl,
                reason,
                expectedSelector: selector,
                role: 'chapter',
              });
            }}
          />
        )}
      </main>

      {showExportModal && activeProfile && (
        <ExportEpubModal
          profile={activeProfile}
          parsers={parsers}
          cachedPages={cachedPages}
          onClose={() => setShowExportModal(false)}
          onExportComplete={handleExportComplete}
        />
      )}

      {exchangeModal && (
        <ParserExchangeModal
          mode={exchangeModal.mode}
          parsersToExport={exchangeModal.parsers}
          existingParsers={parsers}
          onClose={() => setExchangeModal(null)}
          onImportParsers={handleImportParsers}
        />
      )}

      {intervention && (
        <InterventionModal
          flagId={intervention.flagId}
          targetUrl={intervention.targetUrl}
          reason={intervention.reason}
          expectedSelector={intervention.expectedSelector}
          waiting={waitingFlag}
          flagDetails={flagDetails}
          lastError={flagError}
          onCheckStatus={handleCheckFlagStatus}
          onWaitAndRetry={handleWaitAndRetry}
          onDismiss={handleDismissIntervention}
        />
      )}
    </div>
  );
}
