import { useMemo, useState, type ChangeEvent } from 'react';
import { FileUp, Plus, Search, Trash2 } from 'lucide-react';
import type { CachedPage, CachedPageRole, StoryProfile } from '../types/archiver';
import { extractHost, isSafeHttpUrl } from '../utils/url';
import { formatBytes, formatDateOnly, formatNumber, stripHtmlTags } from '../utils/xml';

interface CacheViewProps {
  cachedPages: CachedPage[];
  activeProfile: StoryProfile;
  onSavePage: (page: CachedPage) => Promise<void>;
  onDeletePage: (id: string) => Promise<void>;
  onClearCache: () => Promise<void>;
}

export function CacheView({
  cachedPages,
  activeProfile,
  onSavePage,
  onDeletePage,
  onClearCache,
}: CacheViewProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | CachedPageRole>('all');
  const [selectedId, setSelectedId] = useState<string>(cachedPages[0]?.id ?? '');
  const [viewMode, setViewMode] = useState<'html' | 'text'>('html');

  const [showAddForm, setShowAddForm] = useState(false);
  const [newUrl, setNewUrl] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newRole, setNewRole] = useState<CachedPageRole>('chapter');
  const [newHtml, setNewHtml] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cachedPages.filter((p) => {
      if (roleFilter !== 'all' && p.role !== roleFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.url.toLowerCase().includes(q) ||
        p.host.toLowerCase().includes(q)
      );
    });
  }, [cachedPages, search, roleFilter]);

  const totalBytes = useMemo(
    () => cachedPages.reduce((sum, p) => sum + (p.byteSize || p.html.length), 0),
    [cachedPages]
  );

  const selectedPage = cachedPages.find((p) => p.id === selectedId) ?? filtered[0] ?? null;

  async function handleSaveNew() {
    setError('');
    setMsg('');
    if (!isSafeHttpUrl(newUrl)) {
      setError('Enter a valid http:// or https:// source URL.');
      return;
    }
    if (!newHtml.trim()) {
      setError('Paste HTML content or upload an .html file first.');
      return;
    }
    const page: CachedPage = {
      id: `cache_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      profileId: activeProfile.id,
      url: newUrl.trim(),
      host: extractHost(newUrl.trim()),
      title: newTitle.trim() || extractHost(newUrl.trim()) || 'Cached Page',
      role: newRole,
      statusCode: 200,
      html: newHtml,
      byteSize: newHtml.length,
      cachedAt: new Date().toISOString(),
    };
    await onSavePage(page);
    setSelectedId(page.id);
    setNewUrl('');
    setNewTitle('');
    setNewHtml('');
    setShowAddForm(false);
    setMsg(`Saved "${page.title}" to local browser cache.`);
  }

  function handleHtmlFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNewHtml(reader.result);
        if (!newTitle) setNewTitle(file.name.replace(/\.[^.]+$/, ''));
        setShowAddForm(true);
      }
    };
    reader.readAsText(file);
  }

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-semibold text-[var(--color-ink)]">
              Local Page Cache
            </h1>
            <p className="mt-0.5 text-sm text-[var(--color-ink-muted)] tabular-nums">
              {formatNumber(cachedPages.length)} cached page{cachedPages.length === 1 ? '' : 's'} · {formatBytes(totalBytes)} stored locally in IndexedDB for offline parsing.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer whitespace-nowrap">
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              Upload .html
              <input type="file" accept=".html,.htm,.txt" onChange={handleHtmlFileUpload} className="sr-only" />
            </label>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--color-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Paste HTML Page
            </button>
            {cachedPages.length > 0 && (
              <button
                type="button"
                onClick={onClearCache}
                className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-xs font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] whitespace-nowrap cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        {showAddForm && (
          <div className="mt-5 space-y-3 border-t border-[var(--color-hairline)] pt-5">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_240px_140px]">
              <div>
                <label htmlFor="cache-url" className="block text-xs font-medium text-[var(--color-ink-muted)]">Source URL</label>
                <input
                  id="cache-url"
                  type="url"
                  value={newUrl}
                  onChange={(e) => setNewUrl(e.target.value)}
                  placeholder="https://example.org/story/chapter-1"
                  className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="cache-title" className="block text-xs font-medium text-[var(--color-ink-muted)]">Page Title</label>
                <input
                  id="cache-title"
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Chapter 1"
                  className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="cache-role" className="block text-xs font-medium text-[var(--color-ink-muted)]">Page Role</label>
                <select
                  id="cache-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as CachedPageRole)}
                  className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                >
                  <option value="toc">TOC</option>
                  <option value="story">Story</option>
                  <option value="chapter">Chapter</option>
                  <option value="snippet">Snippet</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="cache-html" className="block text-xs font-medium text-[var(--color-ink-muted)]">Raw HTML Content</label>
              <textarea
                id="cache-html"
                rows={5}
                value={newHtml}
                onChange={(e) => setNewHtml(e.target.value)}
                placeholder="<html><body><article>...</article></body></html>"
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] p-3 font-mono text-xs"
              />
            </div>
            {error && <p className="text-xs text-[var(--color-danger)]">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveNew}
                className="rounded-md bg-[var(--color-accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] cursor-pointer"
              >
                Save to Cache
              </button>
            </div>
          </div>
        )}

        {msg && (
          <p className="mt-3 rounded-md bg-[var(--color-ok-soft)] px-3 py-2 text-xs font-medium text-[var(--color-ok)]">
            {msg}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[0.95fr_1.05fr] items-start">
        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-hairline)] p-3">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--color-ink-faint)]" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search cached pages"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, URL, or host…"
                className="w-full rounded-md border border-[var(--color-hairline-strong)] py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
            <div className="flex items-center gap-1 rounded-md bg-[var(--color-subtle)] p-0.5 text-xs">
              {(['all', 'toc', 'story', 'chapter', 'snippet'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`rounded px-2.5 py-1 font-medium capitalize whitespace-nowrap shrink-0 cursor-pointer ${
                    roleFilter === r
                      ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs'
                      : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--color-ink-muted)]">
              No cached pages match the current filter.
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-hairline)]">
              {filtered.map((p) => {
                const isSelected = selectedPage?.id === p.id;
                return (
                  <div
                    key={p.id}
                    className={`flex items-start justify-between gap-3 px-4 py-3 ${
                      isSelected ? 'bg-[var(--color-accent-soft)]/60' : 'hover:bg-[var(--color-subtle)]/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(p.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="truncate text-sm font-semibold text-[var(--color-ink)]">{p.title}</p>
                      <p className="mt-0.5 truncate text-xs text-[var(--color-ink-muted)] tabular-nums">
                        <span className="uppercase">{p.role}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{p.host}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{formatBytes(p.byteSize || p.html.length)}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{formatDateOnly(p.cachedAt)}</span>
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePage(p.id)}
                      aria-label={`Delete cached page ${p.title}`}
                      className="rounded p-1.5 text-[var(--color-ink-faint)] hover:text-[var(--color-danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] overflow-hidden lg:sticky lg:top-20">
          <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-4 py-3">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-[var(--color-ink)]">
                {selectedPage ? selectedPage.title : 'Page Inspector'}
              </h2>
              {selectedPage && (
                <p className="truncate font-mono text-[11px] text-[var(--color-ink-faint)]">
                  {selectedPage.url}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1 rounded bg-[var(--color-subtle)] p-0.5 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('html')}
                className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                  viewMode === 'html' ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs' : 'text-[var(--color-ink-muted)]'
                }`}
              >
                HTML
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={`rounded px-2.5 py-1 font-medium cursor-pointer ${
                  viewMode === 'text' ? 'bg-[var(--color-surface)] text-[var(--color-ink)] shadow-xs' : 'text-[var(--color-ink-muted)]'
                }`}
              >
                Text
              </button>
            </div>
          </div>
          <div className="max-h-[65vh] overflow-auto p-4">
            {!selectedPage ? (
              <p className="text-sm text-[var(--color-ink-muted)]">Select a cached page to inspect its HTML source or plain text.</p>
            ) : (
              <pre className="whitespace-pre-wrap break-words font-mono text-xs text-[var(--color-ink)]">
                {viewMode === 'html' ? selectedPage.html : stripHtmlTags(selectedPage.html)}
              </pre>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
