import { useMemo, useState, type ChangeEvent } from 'react';
import { Copy, ImagePlus, Plus, Trash2 } from 'lucide-react';
import type {
  EpubAuthorEntry,
  EpubMetadataValues,
  SiteParser,
  StoryProfile,
  VolumeMode,
  VolumeRangeSpec,
} from '../types/archiver';
import { splitChaptersIntoVolumes } from '../utils/volumeSplitter';
import { formatDateOnly, formatNumber } from '../utils/xml';

interface LibraryViewProps {
  profiles: StoryProfile[];
  activeProfile: StoryProfile;
  parsers: SiteParser[];
  onSelectProfile: (id: string) => void;
  onCreateProfile: () => void;
  onDuplicateProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  onUpdateProfile: (profile: StoryProfile) => void;
  onGoToChapters: () => void;
}

function joinComma(list: string[]): string {
  return list.join(', ');
}

function splitComma(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function LibraryView({
  profiles,
  activeProfile,
  parsers,
  onSelectProfile,
  onCreateProfile,
  onDuplicateProfile,
  onDeleteProfile,
  onUpdateProfile,
  onGoToChapters,
}: LibraryViewProps) {
  const [newCustomKey, setNewCustomKey] = useState('');
  const [newCustomValue, setNewCustomValue] = useState('');
  const [metadataSection, setMetadataSection] = useState<'core' | 'dates' | 'classification' | 'volumes'>('core');

  const meta = activeProfile.metadata;

  const volumes = useMemo(
    () =>
      splitChaptersIntoVolumes(
        activeProfile.chapters,
        activeProfile.volumeLimiter,
        meta.title || activeProfile.name
      ),
    [activeProfile.chapters, activeProfile.volumeLimiter, meta.title, activeProfile.name]
  );

  const totalWords = useMemo(
    () => activeProfile.chapters.filter((c) => c.included).reduce((s, c) => s + (c.wordCount || 0), 0),
    [activeProfile.chapters]
  );

  const cachedCount = useMemo(
    () => activeProfile.chapters.filter((c) => c.status === 'cached').length,
    [activeProfile.chapters]
  );

  const distinctHosts = useMemo(() => {
    const set = new Set(activeProfile.chapters.map((c) => c.host).filter(Boolean));
    return Array.from(set);
  }, [activeProfile.chapters]);

  function updateMeta<K extends keyof EpubMetadataValues>(key: K, value: EpubMetadataValues[K]) {
    onUpdateProfile({
      ...activeProfile,
      metadata: {
        ...activeProfile.metadata,
        [key]: value,
      },
      updatedAt: new Date().toISOString(),
    });
  }

  function updateAuthor(index: number, patch: Partial<EpubAuthorEntry>, field: 'authors' | 'contributors') {
    const list = [...meta[field]];
    list[index] = { ...list[index], ...patch };
    updateMeta(field, list);
  }

  function addAuthor(field: 'authors' | 'contributors') {
    updateMeta(field, [...meta[field], { name: '', role: field === 'authors' ? 'aut' : 'edt', fileAs: '' }]);
  }

  function removeAuthor(index: number, field: 'authors' | 'contributors') {
    updateMeta(field, meta[field].filter((_, i) => i !== index));
  }

  function handleCoverUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUpdateProfile({
          ...activeProfile,
          metadata: {
            ...activeProfile.metadata,
            coverDataUrl: reader.result,
            coverMediaType: file.type || 'image/jpeg',
          },
          updatedAt: new Date().toISOString(),
        });
      }
    };
    reader.readAsDataURL(file);
  }

  function addCustomField() {
    const key = newCustomKey.trim();
    if (!key) return;
    updateMeta('custom', { ...meta.custom, [key]: newCustomValue.trim() });
    setNewCustomKey('');
    setNewCustomValue('');
  }

  function removeCustomField(key: string) {
    const next = { ...meta.custom };
    delete next[key];
    updateMeta('custom', next);
  }

  function addCustomRange() {
    const nextRanges: VolumeRangeSpec[] = [
      ...activeProfile.volumeLimiter.customRanges,
      {
        id: `rng_${Date.now().toString(36)}`,
        label: `Volume ${activeProfile.volumeLimiter.customRanges.length + 1}`,
        startIndex: 1,
        endIndex: null,
      },
    ];
    onUpdateProfile({
      ...activeProfile,
      volumeLimiter: { ...activeProfile.volumeLimiter, customRanges: nextRanges },
      updatedAt: new Date().toISOString(),
    });
  }

  function updateCustomRange(id: string, patch: Partial<VolumeRangeSpec>) {
    onUpdateProfile({
      ...activeProfile,
      volumeLimiter: {
        ...activeProfile.volumeLimiter,
        customRanges: activeProfile.volumeLimiter.customRanges.map((r) =>
          r.id === id ? { ...r, ...patch } : r
        ),
      },
      updatedAt: new Date().toISOString(),
    });
  }

  function removeCustomRange(id: string) {
    onUpdateProfile({
      ...activeProfile,
      volumeLimiter: {
        ...activeProfile.volumeLimiter,
        customRanges: activeProfile.volumeLimiter.customRanges.filter((r) => r.id !== id),
      },
      updatedAt: new Date().toISOString(),
    });
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr] items-start">
      {/* Left rail: Saved Story Profiles */}
      <aside
        aria-label="Story profiles"
        className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-[var(--color-hairline)] px-4 py-3">
          <h2 className="text-sm font-semibold text-[var(--color-ink)]">Story Profiles</h2>
          <button
            type="button"
            onClick={onCreateProfile}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New
          </button>
        </div>
        <div className="divide-y divide-[var(--color-hairline)]">
          {profiles.map((prof) => {
            const isActive = prof.id === activeProfile.id;
            const hostCount = new Set(prof.chapters.map((c) => c.host).filter(Boolean)).size;
            return (
              <div
                key={prof.id}
                className={`px-4 py-3 transition-colors ${
                  isActive ? 'bg-[var(--color-accent-soft)]/70' : 'hover:bg-[var(--color-subtle)]/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectProfile(prof.id)}
                  className="w-full text-left cursor-pointer"
                >
                  <p className={`truncate text-sm font-semibold ${isActive ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink)]'}`}>
                    {prof.metadata.title || prof.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[var(--color-ink-muted)] tabular-nums">
                    {prof.chapters.length} ch · {hostCount} site{hostCount === 1 ? '' : 's'}
                    {prof.singleChapter ? ' · One-Shot' : ''}
                  </p>
                </button>
                {isActive && (
                  <div className="mt-2 flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => onDuplicateProfile(prof.id)}
                      className="inline-flex items-center gap-1 text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      Duplicate
                    </button>
                    {profiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteProfile(prof.id)}
                        className="inline-flex items-center gap-1 text-[var(--color-danger)] hover:underline cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Content: Active Profile & EPUB 3 Metadata Editor */}
      <div className="space-y-6 min-w-0">
        {/* Profile Header Summary */}
        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-4 min-w-0">
              {/* Cover preview / uploader */}
              <div className="shrink-0">
                <label className="group relative flex h-28 w-20 cursor-pointer flex-col items-center justify-center overflow-hidden rounded border border-[var(--color-hairline-strong)] bg-[var(--color-subtle)] text-center hover:border-[var(--color-accent)]">
                  {meta.coverDataUrl ? (
                    <img
                      src={meta.coverDataUrl}
                      alt={`Cover for ${meta.title || activeProfile.name}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <>
                      <ImagePlus className="h-5 w-5 text-[var(--color-ink-faint)] group-hover:text-[var(--color-accent)]" aria-hidden="true" />
                      <span className="mt-1 px-1 text-[10px] font-medium text-[var(--color-ink-muted)]">Add Cover</span>
                    </>
                  )}
                  <input type="file" accept="image/*" onChange={handleCoverUpload} className="sr-only" />
                </label>
                {meta.coverDataUrl && (
                  <button
                    type="button"
                    onClick={() => updateMeta('coverDataUrl', undefined)}
                    className="mt-1 block w-full text-center text-[11px] text-[var(--color-ink-muted)] hover:text-[var(--color-danger)] cursor-pointer"
                  >
                    Remove
                  </button>
                )}
              </div>

              <div className="min-w-0">
                <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--color-ink)] sm:text-3xl text-balance">
                  {meta.title || activeProfile.name}
                </h1>
                {meta.subtitle && (
                  <p className="mt-0.5 font-display italic text-[var(--color-ink-muted)]">
                    {meta.subtitle}
                  </p>
                )}
                <p className="mt-2 text-xs text-[var(--color-ink-muted)] tabular-nums">
                  {meta.authors.map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Author'}
                  <span aria-hidden="true"> · </span>
                  {cachedCount}/{activeProfile.chapters.length} cached
                  <span aria-hidden="true"> · </span>
                  {formatNumber(totalWords)} words
                  <span aria-hidden="true"> · </span>
                  {volumes.length} volume{volumes.length === 1 ? '' : 's'}
                </p>
                {distinctHosts.length > 0 && (
                  <p className="mt-1 font-mono text-xs text-[var(--color-ink-faint)]">
                    Sources: {distinctHosts.join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onGoToChapters}
              className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-4 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-subtle)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Manage Chapters ({activeProfile.chapters.length})
            </button>
          </div>

          {/* Profile source URLs & defaults */}
          <div className="mt-6 grid grid-cols-1 gap-4 border-t border-[var(--color-hairline)] pt-5 md:grid-cols-2">
            <div>
              <label htmlFor="prof-name" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Profile Name
              </label>
              <input
                id="prof-name"
                type="text"
                value={activeProfile.name}
                onChange={(e) => onUpdateProfile({ ...activeProfile, name: e.target.value, updatedAt: new Date().toISOString() })}
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              />
            </div>
            <div>
              <label htmlFor="prof-parser" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Default Site Parser
              </label>
              <select
                id="prof-parser"
                value={activeProfile.defaultParserId}
                onChange={(e) =>
                  onUpdateProfile({ ...activeProfile, defaultParserId: e.target.value, updatedAt: new Date().toISOString() })
                }
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              >
                {parsers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prof-story-url" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Story / Canonical URL
              </label>
              <input
                id="prof-story-url"
                type="url"
                value={activeProfile.storyUrl}
                onChange={(e) =>
                  onUpdateProfile({ ...activeProfile, storyUrl: e.target.value, updatedAt: new Date().toISOString() })
                }
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-3 py-2 font-mono text-xs text-[var(--color-ink)]"
              />
            </div>
            <div>
              <label htmlFor="prof-toc-url" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Table of Contents URL
              </label>
              <input
                id="prof-toc-url"
                type="url"
                value={activeProfile.tocUrl}
                onChange={(e) =>
                  onUpdateProfile({ ...activeProfile, tocUrl: e.target.value, updatedAt: new Date().toISOString() })
                }
                className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-3 py-2 font-mono text-xs text-[var(--color-ink)]"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-6 text-xs text-[var(--color-ink-muted)]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={activeProfile.singleChapter}
                onChange={(e) =>
                  onUpdateProfile({ ...activeProfile, singleChapter: e.target.checked, updatedAt: new Date().toISOString() })
                }
                className="h-4 w-4 accent-[var(--color-accent)]"
              />
              <span>Single-chapter work (One-Shot)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={activeProfile.autoFillMetadataFromParser}
                onChange={(e) =>
                  onUpdateProfile({
                    ...activeProfile,
                    autoFillMetadataFromParser: e.target.checked,
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="h-4 w-4 accent-[var(--color-accent)]"
              />
              <span>Auto-fill blank EPUB metadata when parsing pages</span>
            </label>
          </div>
        </section>

        {/* Sub-navigation for Complete EPUB Metadata + Volume Limiters */}
        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center gap-1 border-b border-[var(--color-hairline)] bg-[var(--color-subtle)]/50 px-4 py-2">
            {(
              [
                ['core', 'Core Dublin Core'],
                ['dates', 'Dates, Relations & Series'],
                ['classification', 'Tags, Genres & Custom'],
                ['volumes', 'Volume Limiters'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMetadataSection(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  metadataSection === id
                    ? 'bg-[var(--color-surface)] text-[var(--color-accent)] shadow-xs border border-[var(--color-hairline)]'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-6 space-y-5">
            {metadataSection === 'core' && (
              <>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="meta-title" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Story Title <span className="font-mono text-[var(--color-ink-faint)]">dc:title</span>
                    </label>
                    <input
                      id="meta-title"
                      type="text"
                      value={meta.title}
                      onChange={(e) => updateMeta('title', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-subtitle" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Subtitle <span className="font-mono text-[var(--color-ink-faint)]">title-type:subtitle</span>
                    </label>
                    <input
                      id="meta-subtitle"
                      type="text"
                      value={meta.subtitle ?? ''}
                      onChange={(e) => updateMeta('subtitle', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="meta-desc" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Summary / Synopsis <span className="font-mono text-[var(--color-ink-faint)]">dc:description</span>
                  </label>
                  <textarea
                    id="meta-desc"
                    rows={3}
                    value={meta.description}
                    onChange={(e) => updateMeta('description', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                  />
                </div>

                {/* Authors */}
                <div className="space-y-2 border-t border-[var(--color-hairline)] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--color-ink)]">
                      Author(s) <span className="font-mono font-normal text-[var(--color-ink-faint)]">dc:creator</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => addAuthor('authors')}
                      className="text-xs font-medium text-[var(--color-accent)] hover:underline cursor-pointer"
                    >
                      + Add Author
                    </button>
                  </div>
                  {meta.authors.map((author, idx) => (
                    <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_120px_auto] items-center">
                      <input
                        aria-label={`Author ${idx + 1} name`}
                        type="text"
                        placeholder="Author name"
                        value={author.name}
                        onChange={(e) => updateAuthor(idx, { name: e.target.value }, 'authors')}
                        className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-sm"
                      />
                      <input
                        aria-label={`Author ${idx + 1} file-as`}
                        type="text"
                        placeholder="File-as (e.g. Vance, Nora)"
                        value={author.fileAs ?? ''}
                        onChange={(e) => updateAuthor(idx, { fileAs: e.target.value }, 'authors')}
                        className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-sm"
                      />
                      <select
                        aria-label={`Author ${idx + 1} role`}
                        value={author.role}
                        onChange={(e) => updateAuthor(idx, { role: e.target.value as EpubAuthorEntry['role'] }, 'authors')}
                        className="rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs"
                      >
                        <option value="aut">Author (aut)</option>
                        <option value="ill">Illustrator (ill)</option>
                        <option value="trl">Translator (trl)</option>
                        <option value="edt">Editor (edt)</option>
                        <option value="ctb">Contributor (ctb)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => removeAuthor(idx, 'authors')}
                        aria-label={`Remove author ${idx + 1}`}
                        className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] hover:text-[var(--color-danger)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Contributors */}
                <div className="space-y-2 border-t border-[var(--color-hairline)] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--color-ink)]">
                      Contributor(s) <span className="font-mono font-normal text-[var(--color-ink-faint)]">dc:contributor</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => addAuthor('contributors')}
                      className="text-xs font-medium text-[var(--color-accent)] hover:underline cursor-pointer"
                    >
                      + Add Contributor
                    </button>
                  </div>
                  {meta.contributors.length === 0 ? (
                    <p className="text-xs text-[var(--color-ink-faint)]">No contributors added.</p>
                  ) : (
                    meta.contributors.map((c, idx) => (
                      <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px_auto] items-center">
                        <input
                          aria-label={`Contributor ${idx + 1} name`}
                          type="text"
                          placeholder="Beta reader, editor, illustrator…"
                          value={c.name}
                          onChange={(e) => updateAuthor(idx, { name: e.target.value }, 'contributors')}
                          className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-sm"
                        />
                        <select
                          aria-label={`Contributor ${idx + 1} role`}
                          value={c.role}
                          onChange={(e) => updateAuthor(idx, { role: e.target.value as EpubAuthorEntry['role'] }, 'contributors')}
                          className="rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs"
                        >
                          <option value="edt">Editor (edt)</option>
                          <option value="ctb">Contributor (ctb)</option>
                          <option value="ill">Illustrator (ill)</option>
                          <option value="trl">Translator (trl)</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => removeAuthor(idx, 'contributors')}
                          aria-label={`Remove contributor ${idx + 1}`}
                          className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:bg-[var(--color-subtle)] hover:text-[var(--color-danger)] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 border-t border-[var(--color-hairline)] pt-4 md:grid-cols-3">
                  <div>
                    <label htmlFor="meta-id" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Identifier <span className="font-mono text-[var(--color-ink-faint)]">dc:identifier</span>
                    </label>
                    <input
                      id="meta-id"
                      type="text"
                      value={meta.identifier}
                      onChange={(e) => updateMeta('identifier', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-lang" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Language <span className="font-mono text-[var(--color-ink-faint)]">dc:language</span>
                    </label>
                    <input
                      id="meta-lang"
                      type="text"
                      value={meta.language}
                      onChange={(e) => updateMeta('language', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-pub" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Publisher <span className="font-mono text-[var(--color-ink-faint)]">dc:publisher</span>
                    </label>
                    <input
                      id="meta-pub"
                      type="text"
                      value={meta.publisher}
                      onChange={(e) => updateMeta('publisher', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-source" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Source URL <span className="font-mono text-[var(--color-ink-faint)]">dc:source</span>
                    </label>
                    <input
                      id="meta-source"
                      type="text"
                      value={meta.source}
                      onChange={(e) => updateMeta('source', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-rights" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Rights / License <span className="font-mono text-[var(--color-ink-faint)]">dc:rights</span>
                    </label>
                    <input
                      id="meta-rights"
                      type="text"
                      value={meta.rights}
                      onChange={(e) => updateMeta('rights', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-type" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Work Type <span className="font-mono text-[var(--color-ink-faint)]">dc:type</span>
                    </label>
                    <input
                      id="meta-type"
                      type="text"
                      value={meta.type}
                      onChange={(e) => updateMeta('type', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </>
            )}

            {metadataSection === 'dates' && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <div>
                  <label htmlFor="meta-pubdate" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Publish Date <span className="font-mono text-[var(--color-ink-faint)]">dc:date</span>
                  </label>
                  <input
                    id="meta-pubdate"
                    type="date"
                    value={formatDateOnly(meta.publishDate)}
                    onChange={(e) => updateMeta('publishDate', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="meta-created" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Created Date <span className="font-mono text-[var(--color-ink-faint)]">dcterms:created</span>
                  </label>
                  <input
                    id="meta-created"
                    type="date"
                    value={formatDateOnly(meta.createdDate)}
                    onChange={(e) => updateMeta('createdDate', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="meta-modified" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Update / Modified <span className="font-mono text-[var(--color-ink-faint)]">dcterms:modified</span>
                  </label>
                  <input
                    id="meta-modified"
                    type="text"
                    value={meta.modifiedDate}
                    onChange={(e) => updateMeta('modifiedDate', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="meta-format" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Format <span className="font-mono text-[var(--color-ink-faint)]">dc:format</span>
                  </label>
                  <input
                    id="meta-format"
                    type="text"
                    value={meta.format}
                    onChange={(e) => updateMeta('format', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="meta-scheme" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Identifier Scheme
                  </label>
                  <input
                    id="meta-scheme"
                    type="text"
                    value={meta.identifierScheme ?? ''}
                    onChange={(e) => updateMeta('identifierScheme', e.target.value)}
                    placeholder="uuid, isbn, uri"
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="meta-coverage" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Coverage / Era <span className="font-mono text-[var(--color-ink-faint)]">dc:coverage</span>
                  </label>
                  <input
                    id="meta-coverage"
                    type="text"
                    value={meta.coverage}
                    onChange={(e) => updateMeta('coverage', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                  />
                </div>
                <div className="md:col-span-3">
                  <label htmlFor="meta-relation" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Related Works <span className="font-mono text-[var(--color-ink-faint)]">dc:relation</span>
                  </label>
                  <input
                    id="meta-relation"
                    type="text"
                    value={meta.relation}
                    onChange={(e) => updateMeta('relation', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="meta-col" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Series / Collection <span className="font-mono text-[var(--color-ink-faint)]">belongs-to-collection</span>
                  </label>
                  <input
                    id="meta-col"
                    type="text"
                    value={meta.collectionName ?? ''}
                    onChange={(e) => updateMeta('collectionName', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="meta-col-type" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Collection Type
                  </label>
                  <select
                    id="meta-col-type"
                    value={meta.collectionType ?? 'series'}
                    onChange={(e) => updateMeta('collectionType', e.target.value as 'series' | 'set')}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                  >
                    <option value="series">series</option>
                    <option value="set">set</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="meta-col-pos" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Series Position <span className="font-mono text-[var(--color-ink-faint)]">group-position</span>
                  </label>
                  <input
                    id="meta-col-pos"
                    type="text"
                    value={meta.collectionPosition ?? ''}
                    onChange={(e) => updateMeta('collectionPosition', e.target.value)}
                    placeholder="1"
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm tabular-nums"
                  />
                </div>
              </div>
            )}

            {metadataSection === 'classification' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="meta-tags" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Tags (comma-separated) <span className="font-mono text-[var(--color-ink-faint)]">dc:subject</span>
                    </label>
                    <input
                      id="meta-tags"
                      type="text"
                      value={joinComma(meta.subjects)}
                      onChange={(e) => updateMeta('subjects', splitComma(e.target.value))}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-genres" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Genre(s) <span className="font-mono text-[var(--color-ink-faint)]">meta:genre</span>
                    </label>
                    <input
                      id="meta-genres"
                      type="text"
                      value={joinComma(meta.genres)}
                      onChange={(e) => updateMeta('genres', splitComma(e.target.value))}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-fandoms" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Fandom(s) <span className="font-mono text-[var(--color-ink-faint)]">meta:fandom</span>
                    </label>
                    <input
                      id="meta-fandoms"
                      type="text"
                      value={joinComma(meta.fandoms)}
                      onChange={(e) => updateMeta('fandoms', splitComma(e.target.value))}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-platforms" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Platform(s) <span className="font-mono text-[var(--color-ink-faint)]">meta:platform</span>
                    </label>
                    <input
                      id="meta-platforms"
                      type="text"
                      value={joinComma(meta.platforms)}
                      onChange={(e) => updateMeta('platforms', splitComma(e.target.value))}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-rating" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Rating <span className="font-mono text-[var(--color-ink-faint)]">meta:rating</span>
                    </label>
                    <input
                      id="meta-rating"
                      type="text"
                      value={meta.rating}
                      onChange={(e) => updateMeta('rating', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="meta-status" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Status <span className="font-mono text-[var(--color-ink-faint)]">meta:status</span>
                    </label>
                    <select
                      id="meta-status"
                      value={meta.status}
                      onChange={(e) => updateMeta('status', e.target.value as EpubMetadataValues['status'])}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    >
                      <option value="">Unspecified</option>
                      <option value="Complete">Complete</option>
                      <option value="Ongoing">Ongoing</option>
                      <option value="Hiatus">Hiatus</option>
                      <option value="Abandoned">Abandoned</option>
                      <option value="One-Shot">One-Shot</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="meta-notes" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Story / Archivist Notes <span className="font-mono text-[var(--color-ink-faint)]">meta:story-notes</span>
                  </label>
                  <textarea
                    id="meta-notes"
                    rows={2}
                    value={meta.storyNotes}
                    onChange={(e) => updateMeta('storyNotes', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                  />
                </div>

                <div className="border-t border-[var(--color-hairline)] pt-4 space-y-2">
                  <h3 className="text-xs font-semibold text-[var(--color-ink)]">Custom EPUB Metadata Properties</h3>
                  {Object.entries(meta.custom).map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[1fr_2fr_auto] gap-2 items-center">
                      <span className="font-mono text-xs text-[var(--color-ink-muted)]">{k}</span>
                      <input
                        aria-label={`Custom metadata ${k}`}
                        type="text"
                        value={v}
                        onChange={(e) => updateMeta('custom', { ...meta.custom, [k]: e.target.value })}
                        className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeCustomField(k)}
                        aria-label={`Remove custom metadata ${k}`}
                        className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:text-[var(--color-danger)] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_2fr_auto]">
                    <input
                      aria-label="New custom metadata key"
                      type="text"
                      placeholder="Property name (e.g. Ship, Tropes)"
                      value={newCustomKey}
                      onChange={(e) => setNewCustomKey(e.target.value)}
                      className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs"
                    />
                    <input
                      aria-label="New custom metadata value"
                      type="text"
                      placeholder="Value"
                      value={newCustomValue}
                      onChange={(e) => setNewCustomValue(e.target.value)}
                      className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={addCustomField}
                      className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            )}

            {metadataSection === 'volumes' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label htmlFor="vol-mode" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Split Mode (Volume Limiter)
                    </label>
                    <select
                      id="vol-mode"
                      value={activeProfile.volumeLimiter.mode}
                      onChange={(e) =>
                        onUpdateProfile({
                          ...activeProfile,
                          volumeLimiter: {
                            ...activeProfile.volumeLimiter,
                            mode: e.target.value as VolumeMode,
                          },
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                    >
                      <option value="single">Single Volume (Whole Story)</option>
                      <option value="byChapters">By Chapter Count</option>
                      <option value="byWords">By Word Count</option>
                      <option value="byMarker">By Arc / Volume Marker</option>
                      <option value="byRanges">By Custom Chapter Ranges</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="vol-template" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Volume Title Template
                    </label>
                    <input
                      id="vol-template"
                      type="text"
                      value={activeProfile.volumeLimiter.volumeTitleTemplate}
                      onChange={(e) =>
                        onUpdateProfile({
                          ...activeProfile,
                          volumeLimiter: {
                            ...activeProfile.volumeLimiter,
                            volumeTitleTemplate: e.target.value,
                          },
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      placeholder="{title} — Volume {vol}"
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>

                {activeProfile.volumeLimiter.mode === 'byChapters' && (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label htmlFor="vol-max-ch" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                        Max Chapters per Volume
                      </label>
                      <input
                        id="vol-max-ch"
                        type="number"
                        min={1}
                        value={activeProfile.volumeLimiter.maxChaptersPerVolume}
                        onChange={(e) =>
                          onUpdateProfile({
                            ...activeProfile,
                            volumeLimiter: {
                              ...activeProfile.volumeLimiter,
                              maxChaptersPerVolume: Math.max(1, Number(e.target.value) || 1),
                            },
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="vol-min-trail" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                        Merge Trailing Volume Below (chapters)
                      </label>
                      <input
                        id="vol-min-trail"
                        type="number"
                        min={0}
                        value={activeProfile.volumeLimiter.minTrailingChapters}
                        onChange={(e) =>
                          onUpdateProfile({
                            ...activeProfile,
                            volumeLimiter: {
                              ...activeProfile.volumeLimiter,
                              minTrailingChapters: Math.max(0, Number(e.target.value) || 0),
                            },
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                  </div>
                )}

                {activeProfile.volumeLimiter.mode === 'byWords' && (
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label htmlFor="vol-max-words" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                        Max Words per Volume
                      </label>
                      <input
                        id="vol-max-words"
                        type="number"
                        min={100}
                        step={500}
                        value={activeProfile.volumeLimiter.maxWordsPerVolume}
                        onChange={(e) =>
                          onUpdateProfile({
                            ...activeProfile,
                            volumeLimiter: {
                              ...activeProfile.volumeLimiter,
                              maxWordsPerVolume: Math.max(100, Number(e.target.value) || 50000),
                            },
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="vol-min-trail-w" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                        Merge Trailing Volume Below (chapters)
                      </label>
                      <input
                        id="vol-min-trail-w"
                        type="number"
                        min={0}
                        value={activeProfile.volumeLimiter.minTrailingChapters}
                        onChange={(e) =>
                          onUpdateProfile({
                            ...activeProfile,
                            volumeLimiter: {
                              ...activeProfile.volumeLimiter,
                              minTrailingChapters: Math.max(0, Number(e.target.value) || 0),
                            },
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm tabular-nums"
                      />
                    </div>
                  </div>
                )}

                {activeProfile.volumeLimiter.mode === 'byMarker' && (
                  <div>
                    <label htmlFor="vol-marker-rx" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Volume / Arc Marker RegEx (matched against chapter marker or title)
                    </label>
                    <input
                      id="vol-marker-rx"
                      type="text"
                      value={activeProfile.volumeLimiter.markerPattern}
                      onChange={(e) =>
                        onUpdateProfile({
                          ...activeProfile,
                          volumeLimiter: {
                            ...activeProfile.volumeLimiter,
                            markerPattern: e.target.value,
                          },
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                )}

                {activeProfile.volumeLimiter.mode === 'byRanges' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--color-ink)]">Custom Chapter Ranges</span>
                      <button
                        type="button"
                        onClick={addCustomRange}
                        className="text-xs font-medium text-[var(--color-accent)] hover:underline cursor-pointer"
                      >
                        + Add Range
                      </button>
                    </div>
                    {activeProfile.volumeLimiter.customRanges.map((r) => (
                      <div key={r.id} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_100px_100px_auto] items-center">
                        <input
                          aria-label="Volume range label"
                          type="text"
                          value={r.label}
                          onChange={(e) => updateCustomRange(r.id, { label: e.target.value })}
                          className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-sm"
                        />
                        <input
                          aria-label="Start chapter"
                          type="number"
                          min={1}
                          value={r.startIndex}
                          onChange={(e) => updateCustomRange(r.id, { startIndex: Math.max(1, Number(e.target.value) || 1) })}
                          className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-sm tabular-nums"
                        />
                        <input
                          aria-label="End chapter (blank for end)"
                          type="number"
                          min={1}
                          placeholder="End"
                          value={r.endIndex ?? ''}
                          onChange={(e) =>
                            updateCustomRange(r.id, {
                              endIndex: e.target.value === '' ? null : Math.max(1, Number(e.target.value)),
                            })
                          }
                          className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-sm tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => removeCustomRange(r.id)}
                          aria-label={`Remove range ${r.label}`}
                          className="rounded-md p-1.5 text-[var(--color-ink-muted)] hover:text-[var(--color-danger)] cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Live Volume Preview */}
                <div className="border-t border-[var(--color-hairline)] pt-4">
                  <h3 className="text-xs font-semibold text-[var(--color-ink)]">
                    Computed Split Preview ({volumes.length} volume{volumes.length === 1 ? '' : 's'})
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--color-ink-faint)]">
                    Template placeholders: <code className="font-mono">{'{title}'}</code>, <code className="font-mono">{'{vol}'}</code>, <code className="font-mono">{'{total}'}</code>, <code className="font-mono">{'{startChapter}'}</code>, <code className="font-mono">{'{endChapter}'}</code>, <code className="font-mono">{'{marker}'}</code>
                  </p>
                  {volumes.length === 0 ? (
                    <p className="mt-3 text-sm text-[var(--color-ink-muted)]">Add included chapters to preview volumes.</p>
                  ) : (
                    <div className="mt-3 divide-y divide-[var(--color-hairline)] border-t border-b border-[var(--color-hairline)]">
                      {volumes.map((v) => (
                        <div key={v.index} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                          <span className="font-medium text-[var(--color-ink)] truncate">{v.title}</span>
                          <span className="text-xs text-[var(--color-ink-muted)] tabular-nums whitespace-nowrap shrink-0">
                            Ch. {v.startOrder}–{v.endOrder} ({v.chapters.length} ch · {formatNumber(v.wordCount)} w)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
