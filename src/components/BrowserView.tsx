import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Globe, KeyRound, RefreshCw, ShieldAlert } from 'lucide-react';
import type {
  CachedPageRole,
  RelayBrowserApp,
  RelayConnectionConfig,
  StoryProfile,
} from '../types/archiver';
import {
  checkRelayHealth,
  flagRelaySession,
  getRelayAppState,
  pairWithRelayDesktop,
} from '../services/relayBrowserClient';

interface BrowserViewProps {
  config: RelayConnectionConfig;
  apiKey: string;
  activeProfile: StoryProfile;
  onUpdateConfig: (config: RelayConnectionConfig) => void;
  onSetApiKey: (key: string) => void;
  onScrapeAndCache: (params: {
    url: string;
    role: CachedPageRole;
    waitForSelector?: string;
    extractSelector?: string;
    expectedText?: string;
    autoFlagOnMissing: boolean;
    flagReason?: string;
  }) => Promise<void>;
  onOpenFlagIntervention: (flagId: string, url: string, reason: string, selector?: string) => void;
}

export function BrowserView({
  config,
  apiKey,
  activeProfile,
  onUpdateConfig,
  onSetApiKey,
  onScrapeAndCache,
  onOpenFlagIntervention,
}: BrowserViewProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [healthText, setHealthText] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [appState, setAppState] = useState<RelayBrowserApp | null>(config.lastApp ?? null);

  const [scrapeUrl, setScrapeUrl] = useState(activeProfile.tocUrl || activeProfile.storyUrl || '');
  const [scrapeRole, setScrapeRole] = useState<CachedPageRole>('toc');
  const [waitSelector, setWaitSelector] = useState('');
  const [extractSelector, setExtractSelector] = useState('');
  const [expectedText, setExpectedText] = useState('');
  const [autoFlag, setAutoFlag] = useState(true);
  const [flagReasonInput, setFlagReasonInput] = useState('CAPTCHA or login required to read story page');

  async function handleHealthCheck() {
    setError('');
    setInfo('');
    setBusy('health');
    try {
      const res = await checkRelayHealth(config.baseUrl);
      setHealthText(`${res.service} is reachable`);
    } catch (err) {
      setHealthText('');
      setError(
        err instanceof Error
          ? `Could not reach RelayBrowser at ${config.baseUrl}: ${err.message}`
          : 'Could not reach RelayBrowser.'
      );
    } finally {
      setBusy(null);
    }
  }

  async function handlePairDesktop() {
    setError('');
    setInfo('');
    setBusy('pair');
    try {
      const res = await pairWithRelayDesktop(config.baseUrl, {
        name: "Wan Shi Tong's Foxes",
        description: 'Archive stories and chapters behind login or anti-bot checks.',
        initialUrl: scrapeUrl || activeProfile.storyUrl || 'https://example.com',
      });
      onSetApiKey(res.apiKey);
      const nextCfg: RelayConnectionConfig = {
        ...config,
        baseUrl: res.baseUrl || config.baseUrl,
        appId: res.appId,
        apiKeyPrefix: res.app.apiKeyPrefix,
        lastApp: res.app,
      };
      onUpdateConfig(nextCfg);
      setAppState(res.app);
      setInfo(`Paired with RelayBrowser Desktop. Isolated profile "${res.appId}" ready (key kept in session memory).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pairing request failed.');
    } finally {
      setBusy(null);
    }
  }

  async function handleRefreshState() {
    setError('');
    setInfo('');
    setBusy('state');
    try {
      const app = await getRelayAppState(config, apiKey);
      setAppState(app);
      onUpdateConfig({ ...config, lastApp: app });
      setInfo(`Refreshed isolated browser state (${app.cookiesCount} cookies).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect app state.');
    } finally {
      setBusy(null);
    }
  }

  async function handleRunScrape() {
    setError('');
    setInfo('');
    setBusy('scrape');
    try {
      await onScrapeAndCache({
        url: scrapeUrl.trim(),
        role: scrapeRole,
        waitForSelector: waitSelector.trim() || undefined,
        extractSelector: extractSelector.trim() || undefined,
        expectedText: expectedText.trim() || undefined,
        autoFlagOnMissing: autoFlag,
        flagReason: flagReasonInput.trim() || undefined,
      });
      setInfo('Scraped page and saved to local IndexedDB cache.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scrape failed.');
    } finally {
      setBusy(null);
    }
  }

  async function handleManualFlag() {
    setError('');
    setInfo('');
    setBusy('flag');
    try {
      const created = await flagRelaySession(config, apiKey, {
        reason: flagReasonInput.trim() || 'Manual pause requested for login or CAPTCHA',
        expectedSelector: waitSelector.trim() || extractSelector.trim() || undefined,
        expectedText: expectedText.trim() || undefined,
        url: scrapeUrl.trim() || undefined,
      });
      onOpenFlagIntervention(
        created.flagId,
        scrapeUrl.trim(),
        flagReasonInput.trim(),
        waitSelector.trim() || extractSelector.trim() || undefined
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create intervention flag.');
    } finally {
      setBusy(null);
    }
  }

  const isConfigured = Boolean(config.appId.trim() && apiKey.trim());

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[var(--color-ink)]">
              RelayBrowser Connection
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
              Connect to a local RelayBrowser Desktop companion (<code className="font-mono text-xs">127.0.0.1:47290</code>) or your own RelayBrowser server so protected chapters pause for manual CAPTCHA and login recovery.
            </p>
          </div>
          <span className={`text-xs font-semibold whitespace-nowrap ${isConfigured ? 'text-[var(--color-ok)]' : 'text-[var(--color-ink-faint)]'}`}>
            {isConfigured ? 'API Key Active in Session' : 'Not Connected'}
          </span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[var(--color-hairline)] pt-5 md:grid-cols-2">
          <div>
            <label htmlFor="rb-url" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              RelayBrowser Base URL
            </label>
            <input
              id="rb-url"
              type="url"
              value={config.baseUrl}
              onChange={(e) => onUpdateConfig({ ...config, baseUrl: e.target.value })}
              placeholder="http://127.0.0.1:47290"
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="rb-appid" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Isolated App ID
            </label>
            <input
              id="rb-appid"
              type="text"
              value={config.appId}
              onChange={(e) => onUpdateConfig({ ...config, appId: e.target.value })}
              placeholder="Issued by Pairing or RelayBrowser UI"
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="rb-key" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Per-App API Key (stored in memory only)
            </label>
            <input
              id="rb-key"
              type="password"
              value={apiKey}
              onChange={(e) => onSetApiKey(e.target.value)}
              placeholder={config.apiKeyPrefix ? `${config.apiKeyPrefix}…` : 'rb_live_...'}
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="rb-auth-mode" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Auth Header Scheme
            </label>
            <select
              id="rb-auth-mode"
              value={config.authHeaderMode}
              onChange={(e) =>
                onUpdateConfig({ ...config, authHeaderMode: e.target.value as 'bearer' | 'x-app-key' })
              }
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
            >
              <option value="bearer">Authorization: Bearer</option>
              <option value="x-app-key">X-App-Key Header</option>
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={handlePairDesktop}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-50 cursor-pointer"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            {busy === 'pair' ? 'Requesting Approval…' : 'Pair with Desktop App'}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleHealthCheck}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] px-3.5 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] disabled:opacity-50 cursor-pointer"
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            Check Health
          </button>
          <button
            type="button"
            disabled={busy !== null || !isConfigured}
            onClick={handleRefreshState}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] px-3.5 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy === 'state' ? 'animate-spin' : ''}`} aria-hidden="true" />
            Inspect App State
          </button>
        </div>

        {healthText && (
          <p className="mt-4 flex items-center gap-2 rounded-md bg-[var(--color-ok-soft)] px-3 py-2 text-xs font-medium text-[var(--color-ok)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {healthText}
          </p>
        )}
        {info && (
          <p className="mt-4 rounded-md bg-[var(--color-ok-soft)] px-3 py-2 text-xs font-medium text-[var(--color-ok)]">
            {info}
          </p>
        )}
        {error && (
          <p className="mt-4 flex items-start gap-2 rounded-md bg-[var(--color-danger-soft)] px-3 py-2 text-xs text-[var(--color-danger)]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </p>
        )}

        {appState && (
          <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-2 border-t border-[var(--color-hairline)] pt-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-[var(--color-ink-faint)]">Browser Status</dt>
              <dd className="mt-0.5 font-medium text-[var(--color-ink)] capitalize">{appState.status}</dd>
            </div>
            <div>
              <dt className="text-[var(--color-ink-faint)]">Cookies Stored</dt>
              <dd className="mt-0.5 font-mono font-medium text-[var(--color-ink)] tabular-nums">{appState.cookiesCount}</dd>
            </div>
            <div>
              <dt className="text-[var(--color-ink-faint)]">Active Flag</dt>
              <dd className="mt-0.5 font-mono text-[var(--color-ink)]">{appState.activeFlagId || 'None'}</dd>
            </div>
            <div>
              <dt className="text-[var(--color-ink-faint)]">Current URL</dt>
              <dd className="mt-0.5 truncate font-mono text-[var(--color-ink)]">{appState.currentUrl || '—'}</dd>
            </div>
          </dl>
        )}
      </section>

      {/* Scrape & Flag Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_0.7fr] items-start">
        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[var(--color-ink)]">
            Scrape &amp; Cache Page
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px]">
            <div>
              <label htmlFor="scrape-url" className="block text-xs font-medium text-[var(--color-ink-muted)]">Target URL</label>
              <input
                id="scrape-url"
                type="url"
                value={scrapeUrl}
                onChange={(e) => setScrapeUrl(e.target.value)}
                placeholder="https://example.org/story"
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="scrape-role" className="block text-xs font-medium text-[var(--color-ink-muted)]">Cache As</label>
              <select
                id="scrape-role"
                value={scrapeRole}
                onChange={(e) => setScrapeRole(e.target.value as CachedPageRole)}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
              >
                <option value="toc">TOC</option>
                <option value="story">Story</option>
                <option value="chapter">Chapter</option>
                <option value="snippet">Snippet</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="scrape-wait" className="block text-xs font-medium text-[var(--color-ink-muted)]">Wait For Selector</label>
              <input
                id="scrape-wait"
                type="text"
                value={waitSelector}
                onChange={(e) => setWaitSelector(e.target.value)}
                placeholder=".chapter-prose"
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="scrape-extract" className="block text-xs font-medium text-[var(--color-ink-muted)]">Extract Selector</label>
              <input
                id="scrape-extract"
                type="text"
                value={extractSelector}
                onChange={(e) => setExtractSelector(e.target.value)}
                placeholder="defaults to body"
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
              />
            </div>
            <div>
              <label htmlFor="scrape-expected" className="block text-xs font-medium text-[var(--color-ink-muted)]">Expected Text</label>
              <input
                id="scrape-expected"
                type="text"
                value={expectedText}
                onChange={(e) => setExpectedText(e.target.value)}
                placeholder="optional check"
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs"
              />
            </div>
          </div>

          <div>
            <label htmlFor="scrape-reason" className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Flag Reason (shown if CAPTCHA/login wall detected)
            </label>
            <input
              id="scrape-reason"
              type="text"
              value={flagReasonInput}
              onChange={(e) => setFlagReasonInput(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[var(--color-ink-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={autoFlag}
              onChange={(e) => setAutoFlag(e.target.checked)}
              className="accent-[var(--color-accent)]"
            />
            Automatically pause and flag session for human recovery when expected content is missing (HTTP 422)
          </label>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={busy !== null || !isConfigured}
              onClick={handleRunScrape}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-40 cursor-pointer"
            >
              {busy === 'scrape' ? 'Scraping…' : 'Scrape & Save to Cache'}
            </button>
            <button
              type="button"
              disabled={busy !== null || !isConfigured}
              onClick={handleManualFlag}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-warn)]/40 bg-[var(--color-warn-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--color-warn)] hover:bg-[var(--color-warn-soft)]/80 disabled:opacity-40 cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Flag for Login / CAPTCHA
            </button>
          </div>
        </section>

        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-6 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--color-ink)]">Human-in-the-Loop Workflow</h2>
          <ol className="list-decimal space-y-2 pl-4 text-xs text-[var(--color-ink-muted)] leading-relaxed">
            <li>Start RelayBrowser Desktop locally (<code className="font-mono">127.0.0.1:47290</code>) or enter a hosted server URL.</li>
            <li>Click <strong>Pair with Desktop App</strong> to approve this origin and receive an isolated browser session key.</li>
            <li>When scraping returns HTTP <code className="font-mono">422</code> (<code className="font-mono">flagged: true</code>), Wan Shi Tong&apos;s Foxes pauses and opens the intervention prompt.</li>
            <li>Solve the CAPTCHA or sign in inside RelayBrowser, click <strong>Mark Fixed &amp; Signal Retry</strong>, and Wan Shi Tong&apos;s Foxes automatically retries and caches the chapter.</li>
          </ol>
          <p className="border-t border-[var(--color-hairline)] pt-3 text-[11px] text-[var(--color-ink-faint)]">
            No desktop companion running? You can still paste or upload saved <code className="font-mono">.html</code> pages in the Cache tab to build parsers and export EPUB 3 files offline.
          </p>
        </section>
      </div>
    </div>
  );
}
