import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Layers,
  Plus,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  EPUB_FIELD_CATALOG,
  type CachedPage,
  type ChapterSortOrder,
  type ExtractMode,
  type FieldRule,
  type FieldTransform,
  type SanityCategory,
  type SanityRule,
  type SanitySeverity,
  type SelectorEngine,
  type SiteParser,
  type TransformType,
} from '../types/archiver';
import { evaluateSanityRules, runParserOnHtml } from '../utils/parserEngine';
import { createSanityRuleFromPreset } from '../utils/sanityDefaults';
import { formatNumber } from '../utils/xml';
import { LayerStackEditor } from './LayerStackEditor';

interface ParsersViewProps {
  parsers: SiteParser[];
  activeParserId: string;
  cachedPages: CachedPage[];
  onSelectParser: (id: string) => void;
  onCreateParser: () => void;
  onDuplicateParser: (id: string) => void;
  onDeleteParser: (id: string) => void;
  onUpdateParser: (parser: SiteParser) => void;
  onOpenExportSingle: (parser: SiteParser) => void;
  onOpenExportAll: () => void;
  onOpenImport: () => void;
}

const TRANSFORM_OPTIONS: Array<{ value: TransformType; label: string; needsValue?: boolean }> = [
  { value: 'trim', label: 'Trim whitespace' },
  { value: 'collapseWhitespace', label: 'Collapse whitespace' },
  { value: 'stripHtml', label: 'Strip HTML tags' },
  { value: 'splitDelimiter', label: 'Split by delimiter', needsValue: true },
  { value: 'regexReplace', label: 'RegEx replace', needsValue: true },
  { value: 'normalizeDate', label: 'Normalize date (ISO)' },
  { value: 'prefix', label: 'Add prefix', needsValue: true },
  { value: 'suffix', label: 'Add suffix', needsValue: true },
  { value: 'unique', label: 'Deduplicate values' },
];

export function ParsersView({
  parsers,
  activeParserId,
  cachedPages,
  onSelectParser,
  onCreateParser,
  onDuplicateParser,
  onDeleteParser,
  onUpdateParser,
  onOpenExportSingle,
  onOpenExportAll,
  onOpenImport,
}: ParsersViewProps) {
  const parser = parsers.find((p) => p.id === activeParserId) ?? parsers[0];
  const [testCacheId, setTestCacheId] = useState<string>(cachedPages[0]?.id ?? '');
  const [adHocHtml, setAdHocHtml] = useState('');
  const [useAdHoc, setUseAdHoc] = useState(false);
  const [selectedCatalogKey, setSelectedCatalogKey] = useState<string>(EPUB_FIELD_CATALOG[0].fieldKey);
  const [customRuleName, setCustomRuleName] = useState('');
  const [sectionTab, setSectionTab] = useState<'rules' | 'chapterUrls' | 'sanity' | 'settings'>('rules');

  const activeCachePage = useMemo(
    () => cachedPages.find((c) => c.id === testCacheId) ?? cachedPages[0],
    [cachedPages, testCacheId]
  );

  const testSourceHtml = useAdHoc ? adHocHtml : activeCachePage?.html ?? '';
  const testSourceUrl = useAdHoc
    ? parser?.exampleStoryUrl || 'https://example.com/'
    : activeCachePage?.url ?? parser?.exampleStoryUrl ?? 'https://example.com/';
  const testStatusCode = useAdHoc ? null : activeCachePage?.statusCode ?? null;

  const liveResult = useMemo(() => {
    if (!parser || !testSourceHtml.trim()) return null;
    return runParserOnHtml(parser, testSourceHtml, testSourceUrl, testStatusCode);
  }, [parser, testSourceHtml, testSourceUrl, testStatusCode]);

  const liveSanityIssues = useMemo(() => {
    if (!parser || (!testSourceHtml.trim() && testStatusCode === null)) return [];
    return evaluateSanityRules(parser.sanityRules, testSourceHtml, testStatusCode);
  }, [parser, testSourceHtml, testStatusCode]);

  if (!parser) {
    return (
      <div className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-8 text-center">
        <p className="text-sm text-[var(--color-ink-muted)]">No parsers saved yet.</p>
        <button
          type="button"
          onClick={onCreateParser}
          className="mt-4 rounded-md bg-[var(--color-accent)] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          Create First Parser
        </button>
      </div>
    );
  }

  function updateField<K extends keyof SiteParser>(key: K, value: SiteParser[K]) {
    onUpdateParser({ ...parser, [key]: value, updatedAt: new Date().toISOString() });
  }

  function updateRule(ruleId: string, patch: Partial<FieldRule>) {
    updateField(
      'rules',
      parser.rules.map((r) => (r.id === ruleId ? { ...r, ...patch } : r))
    );
  }

  function removeRule(ruleId: string) {
    updateField(
      'rules',
      parser.rules.filter((r) => r.id !== ruleId)
    );
  }

  function addCatalogRule() {
    const spec = EPUB_FIELD_CATALOG.find((c) => c.fieldKey === selectedCatalogKey);
    if (!spec) return;
    const newRule: FieldRule = {
      id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      fieldKey: spec.fieldKey,
      label: spec.label,
      epubMapping: spec.epubMapping,
      engine: 'css',
      expression: '',
      extractMode: spec.fieldKey === 'chapterContent' ? 'innerHTML' : 'text',
      multiple: spec.multiple,
      priority: (parser.rules.length + 1) * 10,
      transforms: spec.fieldKey === 'chapterContent' ? [] : [{ id: `tr_${Date.now()}`, type: 'collapseWhitespace' }],
      enabled: true,
    };
    updateField('rules', [...parser.rules, newRule]);
  }

  function addCustomRule() {
    const label = customRuleName.trim();
    if (!label) return;
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom';
    const newRule: FieldRule = {
      id: `rule_${Date.now().toString(36)}`,
      fieldKey: `custom.${slug}`,
      label,
      epubMapping: `meta:custom-${slug}`,
      engine: 'css',
      expression: '',
      extractMode: 'text',
      multiple: false,
      priority: (parser.rules.length + 1) * 10,
      transforms: [{ id: `tr_${Date.now()}`, type: 'collapseWhitespace' }],
      enabled: true,
    };
    updateField('rules', [...parser.rules, newRule]);
    setCustomRuleName('');
  }

  function addTransform(rule: FieldRule, type: TransformType) {
    const t: FieldTransform = {
      id: `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      value: type === 'splitDelimiter' ? ',' : type === 'regexReplace' ? '' : '',
      replacement: '',
    };
    updateRule(rule.id, { transforms: [...rule.transforms, t] });
  }

  function updateTransform(rule: FieldRule, transformId: string, patch: Partial<FieldTransform>) {
    updateRule(rule.id, {
      transforms: rule.transforms.map((t) => (t.id === transformId ? { ...t, ...patch } : t)),
    });
  }

  function removeTransform(rule: FieldRule, transformId: string) {
    updateRule(rule.id, {
      transforms: rule.transforms.filter((t) => t.id !== transformId),
    });
  }

  function addSanityPreset(category: SanityCategory) {
    const next = [...(parser.sanityRules ?? []), createSanityRuleFromPreset(category)];
    updateField('sanityRules', next);
  }

  function updateSanityRule(ruleId: string, patch: Partial<SanityRule>) {
    updateField(
      'sanityRules',
      (parser.sanityRules ?? []).map((r) => (r.id === ruleId ? { ...r, ...patch } : r))
    );
  }

  function removeSanityRule(ruleId: string) {
    updateField(
      'sanityRules',
      (parser.sanityRules ?? []).filter((r) => r.id !== ruleId)
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[260px_1fr] items-start">
      {/* Left Rail: Parser Library */}
      <aside className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] overflow-hidden">
        <div className="border-b border-[var(--color-hairline)] px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--color-ink)]">Site Parsers</h2>
            <button
              type="button"
              onClick={onCreateParser}
              className="inline-flex items-center gap-1 rounded border border-[var(--color-hairline-strong)] px-2 py-1 text-xs font-medium hover:bg-[var(--color-subtle)] cursor-pointer"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              New
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenImport}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-[var(--color-hairline-strong)] px-2 py-1 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer"
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              Import
            </button>
            <button
              type="button"
              onClick={onOpenExportAll}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-[var(--color-hairline-strong)] px-2 py-1 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-subtle)] cursor-pointer"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              Export All
            </button>
          </div>
        </div>
        <div className="divide-y divide-[var(--color-hairline)]">
          {parsers.map((p) => {
            const isActive = p.id === parser.id;
            return (
              <div
                key={p.id}
                className={`px-4 py-3 ${isActive ? 'bg-[var(--color-accent-soft)]/70' : 'hover:bg-[var(--color-subtle)]/50'}`}
              >
                <button
                  type="button"
                  onClick={() => onSelectParser(p.id)}
                  className="w-full text-left cursor-pointer"
                >
                  <p className={`truncate text-sm font-semibold ${isActive ? 'text-[var(--color-accent)]' : 'text-[var(--color-ink)]'}`}>
                    {p.name}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--color-ink-faint)]">
                    {p.hostPatterns.join(', ') || 'any host'} · {p.rules.length} rules
                  </p>
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Editor + Live Tester */}
      <div className="space-y-6 min-w-0">
        {/* Header */}
        <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 sm:flex-1">
              <label htmlFor="psr-name-input" className="sr-only">Parser name</label>
              <input
                id="psr-name-input"
                type="text"
                value={parser.name}
                onChange={(e) => updateField('name', e.target.value)}
                className="w-full max-w-lg rounded-md border border-transparent bg-transparent px-1 py-0.5 font-display text-2xl font-semibold text-[var(--color-ink)] hover:border-[var(--color-hairline-strong)] focus:border-[var(--color-accent)] focus:bg-[var(--color-surface)]"
              />
              <p className="mt-1 px-1 text-xs text-[var(--color-ink-muted)]">
                Supports CSS Selectors, XPath Selectors, RegEx, stacked multi-layer pipelines, and sanity checks.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onDuplicateParser(parser.id)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--color-subtle)] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copy
              </button>
              <button
                type="button"
                onClick={() => onOpenExportSingle(parser)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--color-subtle)] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export JSON
              </button>
              {parsers.length > 1 && (
                <button
                  type="button"
                  onClick={() => onDeleteParser(parser.id)}
                  aria-label={`Delete parser ${parser.name}`}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs font-medium text-[var(--color-danger)] hover:bg-[var(--color-danger-soft)] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1 border-t border-[var(--color-hairline)] pt-3">
            {(
              [
                ['rules', `Metadata & Content Rules (${parser.rules.length})`],
                ['chapterUrls', 'Chapter URL Parser'],
                ['sanity', `Sanity Checks (${(parser.sanityRules ?? []).length})`],
                ['settings', 'Site & Cleanup Settings'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSectionTab(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  sectionTab === id
                    ? 'bg-[var(--color-accent-soft)] text-[var(--color-accent)]'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </section>

        {/* Split between Rule Builder and Live Test Panel */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_0.8fr] items-start">
          <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] p-5 space-y-5 min-w-0">
            {sectionTab === 'rules' && (
              <>
                {/* Add Rule Controls */}
                <div className="grid grid-cols-1 gap-3 border-b border-[var(--color-hairline)] pb-4 md:grid-cols-2">
                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <label htmlFor="add-catalog-rule" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                        Add EPUB Metadata / Content Rule
                      </label>
                      <select
                        id="add-catalog-rule"
                        value={selectedCatalogKey}
                        onChange={(e) => setSelectedCatalogKey(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs"
                      >
                        {EPUB_FIELD_CATALOG.map((spec) => (
                          <option key={spec.fieldKey} value={spec.fieldKey}>
                            {spec.label} ({spec.epubMapping})
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={addCatalogRule}
                      className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)] whitespace-nowrap cursor-pointer"
                    >
                      Add Rule
                    </button>
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <label htmlFor="add-custom-rule" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                        Or Add Custom Property Rule
                      </label>
                      <input
                        id="add-custom-rule"
                        type="text"
                        value={customRuleName}
                        onChange={(e) => setCustomRuleName(e.target.value)}
                        placeholder="e.g. Pairing, Content Warning"
                        className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={addCustomRule}
                      className="rounded-md border border-[var(--color-hairline-strong)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--color-subtle)] whitespace-nowrap cursor-pointer"
                    >
                      Add Custom
                    </button>
                  </div>
                </div>

                {/* Rule list */}
                <div className="divide-y divide-[var(--color-hairline)]">
                  {parser.rules.map((rule) => {
                    const detail = liveResult?.details.find((d) => d.ruleId === rule.id);
                    return (
                      <div key={rule.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              aria-label={`Enable rule ${rule.label}`}
                              checked={rule.enabled}
                              onChange={(e) => updateRule(rule.id, { enabled: e.target.checked })}
                              className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                            />
                            <span className="text-sm font-semibold text-[var(--color-ink)]">{rule.label}</span>
                            <span className="font-mono text-[11px] text-[var(--color-ink-faint)]">
                              {rule.epubMapping}
                              {(rule.layers?.length ?? 0) > 0 && ` · ${(rule.layers?.length ?? 0) + 1} layers`}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            {detail && (
                              <span
                                className={`text-[11px] font-medium tabular-nums ${
                                  detail.error
                                    ? 'text-[var(--color-danger)]'
                                    : detail.matchCount > 0
                                      ? 'text-[var(--color-ok)]'
                                      : 'text-[var(--color-ink-faint)]'
                                }`}
                              >
                                {detail.error ? 'Error' : `${detail.matchCount} match${detail.matchCount === 1 ? '' : 'es'}`}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => removeRule(rule.id)}
                              aria-label={`Remove rule ${rule.label}`}
                              className="text-[var(--color-ink-faint)] hover:text-[var(--color-danger)] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[110px_1fr_115px]">
                          <select
                            aria-label={`${rule.label} selector engine`}
                            value={rule.engine}
                            onChange={(e) => updateRule(rule.id, { engine: e.target.value as SelectorEngine })}
                            className="rounded border border-[var(--color-hairline-strong)] px-2 py-1.5 text-xs font-medium"
                          >
                            <option value="css">CSS</option>
                            <option value="xpath">XPath</option>
                            <option value="regex">RegEx</option>
                          </select>
                          <input
                            aria-label={`${rule.label} selector expression`}
                            type="text"
                            value={rule.expression}
                            onChange={(e) => updateRule(rule.id, { expression: e.target.value })}
                            placeholder={
                              rule.engine === 'css'
                                ? 'h1.work-title'
                                : rule.engine === 'xpath'
                                  ? '//dd[@data-meta="genres"]/text()'
                                  : 'BYLINE:\\s*([^<\\n]+)'
                            }
                            className="rounded border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                          />
                          {rule.engine !== 'regex' ? (
                            <select
                              aria-label={`${rule.label} extract mode`}
                              value={rule.extractMode}
                              onChange={(e) => updateRule(rule.id, { extractMode: e.target.value as ExtractMode })}
                              className="rounded border border-[var(--color-hairline-strong)] px-2 py-1.5 text-xs"
                            >
                              <option value="text">Text</option>
                              <option value="innerHTML">innerHTML</option>
                              <option value="outerHTML">outerHTML</option>
                              <option value="attr">Attribute</option>
                            </select>
                          ) : (
                            <input
                              aria-label={`${rule.label} regex flags`}
                              type="text"
                              value={rule.regexFlags ?? 'is'}
                              onChange={(e) => updateRule(rule.id, { regexFlags: e.target.value })}
                              placeholder="flags (is)"
                              className="rounded border border-[var(--color-hairline-strong)] px-2 py-1.5 font-mono text-xs"
                            />
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--color-ink-muted)]">
                          {rule.engine !== 'regex' && rule.extractMode === 'attr' && (
                            <label className="flex items-center gap-1.5">
                              Attr:
                              <input
                                type="text"
                                value={rule.attrName ?? ''}
                                onChange={(e) => updateRule(rule.id, { attrName: e.target.value })}
                                placeholder="datetime"
                                className="w-24 rounded border border-[var(--color-hairline-strong)] px-1.5 py-0.5 font-mono text-[11px]"
                              />
                            </label>
                          )}
                          {rule.engine === 'regex' && (
                            <label className="flex items-center gap-1.5">
                              Group:
                              <input
                                type="number"
                                min={0}
                                value={rule.regexGroup ?? 1}
                                onChange={(e) => updateRule(rule.id, { regexGroup: Number(e.target.value) || 0 })}
                                className="w-14 rounded border border-[var(--color-hairline-strong)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums"
                              />
                            </label>
                          )}
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={rule.multiple}
                              onChange={(e) => updateRule(rule.id, { multiple: e.target.checked })}
                              className="accent-[var(--color-accent)]"
                            />
                            Multiple
                          </label>
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(rule.append)}
                              onChange={(e) => updateRule(rule.id, { append: e.target.checked })}
                              className="accent-[var(--color-accent)]"
                            />
                            Append
                          </label>
                          <label className="flex items-center gap-1.5">
                            Fallback:
                            <input
                              type="text"
                              value={rule.fallbackValue ?? ''}
                              onChange={(e) => updateRule(rule.id, { fallbackValue: e.target.value })}
                              placeholder="optional"
                              className="w-28 rounded border border-[var(--color-hairline-strong)] px-1.5 py-0.5 text-[11px]"
                            />
                          </label>
                        </div>

                        {/* Transforms row */}
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          {rule.transforms.map((t) => (
                            <span
                              key={t.id}
                              className="inline-flex items-center gap-1 rounded border border-[var(--color-hairline)] bg-[var(--color-subtle)] px-2 py-0.5 text-[var(--color-ink)]"
                            >
                              <span>{t.type}</span>
                              {(t.type === 'splitDelimiter' || t.type === 'prefix' || t.type === 'suffix' || t.type === 'regexReplace') && (
                                <input
                                  aria-label={`${t.type} parameter`}
                                  type="text"
                                  value={t.value ?? ''}
                                  onChange={(e) => updateTransform(rule, t.id, { value: e.target.value })}
                                  className="w-12 rounded border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-1 font-mono text-[10px]"
                                />
                              )}
                              {t.type === 'regexReplace' && (
                                <input
                                  aria-label="Replacement text"
                                  type="text"
                                  placeholder="→"
                                  value={t.replacement ?? ''}
                                  onChange={(e) => updateTransform(rule, t.id, { replacement: e.target.value })}
                                  className="w-12 rounded border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-1 font-mono text-[10px]"
                                />
                              )}
                              <button
                                type="button"
                                onClick={() => removeTransform(rule, t.id)}
                                aria-label={`Remove transform ${t.type}`}
                                className="text-[var(--color-ink-faint)] hover:text-[var(--color-danger)] cursor-pointer"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                          <select
                            aria-label={`Add transform to ${rule.label}`}
                            value=""
                            onChange={(e) => {
                              if (e.target.value) addTransform(rule, e.target.value as TransformType);
                            }}
                            className="rounded border border-[var(--color-hairline)] bg-[var(--color-surface)] px-2 py-0.5 text-[11px] text-[var(--color-ink-muted)]"
                          >
                            <option value="">+ Transform</option>
                            {TRANSFORM_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Stacked layers */}
                        <LayerStackEditor
                          ownerLabel={rule.label}
                          layers={rule.layers ?? []}
                          traces={detail?.layerTraces}
                          onChange={(nextLayers) => updateRule(rule.id, { layers: nextLayers })}
                        />
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            {sectionTab === 'chapterUrls' && (
              <div className="space-y-4">
                <p className="text-sm text-[var(--color-ink-muted)]">
                  Extract chapter links from Table of Contents pages or unstructured script/comment lists using CSS, XPath, or RegEx.
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[120px_1fr]">
                  <div>
                    <label htmlFor="churl-engine" className="block text-xs font-medium text-[var(--color-ink-muted)]">Engine</label>
                    <select
                      id="churl-engine"
                      value={parser.chapterUrlRule.engine}
                      onChange={(e) =>
                        updateField('chapterUrlRule', {
                          ...parser.chapterUrlRule,
                          engine: e.target.value as SelectorEngine,
                        })
                      }
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-2 text-xs font-medium"
                    >
                      <option value="css">CSS</option>
                      <option value="xpath">XPath</option>
                      <option value="regex">RegEx</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="churl-expr" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Chapter Link Expression
                    </label>
                    <input
                      id="churl-expr"
                      type="text"
                      value={parser.chapterUrlRule.expression}
                      onChange={(e) =>
                        updateField('chapterUrlRule', {
                          ...parser.chapterUrlRule,
                          expression: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {parser.chapterUrlRule.engine === 'regex' ? (
                    <>
                      <div>
                        <label htmlFor="churl-flags" className="block text-xs font-medium text-[var(--color-ink-muted)]">Flags</label>
                        <input
                          id="churl-flags"
                          type="text"
                          value={parser.chapterUrlRule.regexFlags ?? 'gi'}
                          onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, regexFlags: e.target.value })}
                          className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="churl-urlgrp" className="block text-xs font-medium text-[var(--color-ink-muted)]">URL Group</label>
                        <input
                          id="churl-urlgrp"
                          type="number"
                          min={0}
                          value={parser.chapterUrlRule.urlGroup ?? 1}
                          onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, urlGroup: Number(e.target.value) || 0 })}
                          className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <label htmlFor="churl-titlegrp" className="block text-xs font-medium text-[var(--color-ink-muted)]">Title Group</label>
                        <input
                          id="churl-titlegrp"
                          type="number"
                          min={0}
                          value={parser.chapterUrlRule.titleGroup ?? ''}
                          onChange={(e) =>
                            updateField('chapterUrlRule', {
                              ...parser.chapterUrlRule,
                              titleGroup: e.target.value === '' ? undefined : Number(e.target.value),
                            })
                          }
                          placeholder="optional"
                          className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="churl-attr" className="block text-xs font-medium text-[var(--color-ink-muted)]">URL Attribute</label>
                        <input
                          id="churl-attr"
                          type="text"
                          value={parser.chapterUrlRule.attrName ?? 'href'}
                          onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, attrName: e.target.value })}
                          className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="churl-titlesel" className="block text-xs font-medium text-[var(--color-ink-muted)]">Title Sub-Selector</label>
                        <input
                          id="churl-titlesel"
                          type="text"
                          value={parser.chapterUrlRule.titleExpression ?? ''}
                          onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, titleExpression: e.target.value })}
                          placeholder="optional inner selector"
                          className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                        />
                      </div>
                      <div>
                        <label htmlFor="churl-sort" className="block text-xs font-medium text-[var(--color-ink-muted)]">Sort Order</label>
                        <select
                          id="churl-sort"
                          value={parser.chapterUrlRule.sortOrder}
                          onChange={(e) =>
                            updateField('chapterUrlRule', {
                              ...parser.chapterUrlRule,
                              sortOrder: e.target.value as ChapterSortOrder,
                            })
                          }
                          className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs"
                        >
                          <option value="document">Document order</option>
                          <option value="reverse">Reverse order</option>
                          <option value="numeric-url">Numeric in URL</option>
                          <option value="numeric-title">Numeric in title</option>
                        </select>
                      </div>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="churl-inc" className="block text-xs font-medium text-[var(--color-ink-muted)]">Include URL RegEx</label>
                    <input
                      id="churl-inc"
                      type="text"
                      value={parser.chapterUrlRule.includePattern ?? ''}
                      onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, includePattern: e.target.value })}
                      placeholder="optional filter"
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="churl-exc" className="block text-xs font-medium text-[var(--color-ink-muted)]">Exclude URL RegEx</label>
                    <input
                      id="churl-exc"
                      type="text"
                      value={parser.chapterUrlRule.excludePattern ?? ''}
                      onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, excludePattern: e.target.value })}
                      placeholder="e.g. /comments|/edit"
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="churl-base" className="block text-xs font-medium text-[var(--color-ink-muted)]">Base URL Override</label>
                    <input
                      id="churl-base"
                      type="text"
                      value={parser.chapterUrlRule.baseUrlOverride ?? ''}
                      onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, baseUrlOverride: e.target.value })}
                      placeholder="Defaults to cached page URL"
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="churl-next" className="block text-xs font-medium text-[var(--color-ink-muted)]">Next Chapter Link Selector</label>
                    <input
                      id="churl-next"
                      type="text"
                      value={parser.chapterUrlRule.nextPageExpression ?? ''}
                      onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, nextPageExpression: e.target.value })}
                      placeholder='a[rel="next"]'
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[var(--color-ink-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={parser.chapterUrlRule.deduplicate}
                    onChange={(e) => updateField('chapterUrlRule', { ...parser.chapterUrlRule, deduplicate: e.target.checked })}
                    className="accent-[var(--color-accent)]"
                  />
                  Deduplicate extracted chapter URLs
                </label>

                <div className="border-t border-[var(--color-hairline)] pt-4">
                  <LayerStackEditor
                    ownerLabel="Chapter URL"
                    layers={parser.chapterUrlRule.layers ?? []}
                    traces={liveResult?.chapterLayerTraces}
                    isChapterUrl
                    onChange={(nextLayers) =>
                      updateField('chapterUrlRule', {
                        ...parser.chapterUrlRule,
                        layers: nextLayers,
                      })
                    }
                  />
                </div>
              </div>
            )}

            {sectionTab === 'sanity' && (
              <div className="space-y-4">
                <p className="text-sm text-[var(--color-ink-muted)]">
                  Detect CAPTCHAs, sign-in walls, deleted/404 pages, paywalls, or rate limits before caching a chapter. Rules with <strong>Flag</strong> severity pause scraping and open RelayBrowser intervention.
                </p>

                <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-hairline)] pb-4">
                  {(
                    [
                      ['captcha', '+ CAPTCHA'],
                      ['login', '+ Login Wall'],
                      ['deleted', '+ Deleted / 404'],
                      ['paywall', '+ Paywall'],
                      ['rate-limit', '+ Rate Limit'],
                      ['custom', '+ Custom'],
                    ] as const
                  ).map(([cat, label]) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => addSanityPreset(cat)}
                      className="rounded-md border border-[var(--color-hairline-strong)] bg-[var(--color-surface)] px-2.5 py-1 text-xs font-medium text-[var(--color-ink)] hover:border-[var(--color-accent)] hover:text-[var(--color-accent)] whitespace-nowrap cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {(parser.sanityRules ?? []).length === 0 ? (
                  <p className="text-xs italic text-[var(--color-ink-faint)]">
                    No sanity checks configured. Add a preset above to guard against anti-bot blocks, login gates, or deleted pages.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--color-hairline)]">
                    {(parser.sanityRules ?? []).map((rule) => {
                      const matchedIssue = liveSanityIssues.find((i) => i.ruleId === rule.id);
                      return (
                        <div key={rule.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <input
                                type="checkbox"
                                aria-label={`Enable sanity rule ${rule.label}`}
                                checked={rule.enabled}
                                onChange={(e) => updateSanityRule(rule.id, { enabled: e.target.checked })}
                                className="h-3.5 w-3.5 accent-[var(--color-accent)] shrink-0"
                              />
                              <input
                                type="text"
                                aria-label="Sanity rule label"
                                value={rule.label}
                                onChange={(e) => updateSanityRule(rule.id, { label: e.target.value })}
                                className="min-w-0 flex-1 rounded border border-transparent px-1 py-0.5 text-sm font-semibold text-[var(--color-ink)] hover:border-[var(--color-hairline-strong)] focus:border-[var(--color-accent)]"
                              />
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              {rule.enabled && (testSourceHtml.trim() || testStatusCode !== null) && (
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                    matchedIssue ? 'text-[var(--color-danger)]' : 'text-[var(--color-ok)]'
                                  }`}
                                >
                                  {matchedIssue ? (
                                    <>
                                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                                      Triggered
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      Clear
                                    </>
                                  )}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => removeSanityRule(rule.id)}
                                aria-label={`Remove sanity rule ${rule.label}`}
                                className="text-[var(--color-ink-faint)] hover:text-[var(--color-danger)] cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div>
                              <label className="block text-[11px] text-[var(--color-ink-faint)]">Category</label>
                              <select
                                aria-label={`${rule.label} category`}
                                value={rule.category}
                                onChange={(e) =>
                                  updateSanityRule(rule.id, { category: e.target.value as SanityCategory })
                                }
                                className="mt-0.5 w-full rounded border border-[var(--color-hairline-strong)] px-2 py-1 text-xs"
                              >
                                <option value="captcha">CAPTCHA / Anti-Bot</option>
                                <option value="login">Sign-In / Login</option>
                                <option value="deleted">Deleted / 404</option>
                                <option value="paywall">Paywall</option>
                                <option value="rate-limit">Rate Limit</option>
                                <option value="custom">Custom</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-[var(--color-ink-faint)]">Action on Match</label>
                              <select
                                aria-label={`${rule.label} severity`}
                                value={rule.severity}
                                onChange={(e) =>
                                  updateSanityRule(rule.id, { severity: e.target.value as SanitySeverity })
                                }
                                className="mt-0.5 w-full rounded border border-[var(--color-hairline-strong)] px-2 py-1 text-xs"
                              >
                                <option value="flag">Flag (Pause for RelayBrowser)</option>
                                <option value="error">Error (Mark Failed / Deleted)</option>
                                <option value="warn">Warn Only</option>
                              </select>
                            </div>
                            <div>
                              <label className="block text-[11px] text-[var(--color-ink-faint)]">HTTP Status Codes</label>
                              <input
                                type="text"
                                aria-label={`${rule.label} HTTP status codes`}
                                value={(rule.statusCodes ?? []).join(', ')}
                                onChange={(e) => {
                                  const codes = e.target.value
                                    .split(',')
                                    .map((s) => Number.parseInt(s.trim(), 10))
                                    .filter((n) => Number.isFinite(n) && n >= 100 && n <= 599);
                                  updateSanityRule(rule.id, { statusCodes: codes });
                                }}
                                placeholder="e.g. 403, 429"
                                className="mt-0.5 w-full rounded border border-[var(--color-hairline-strong)] px-2 py-1 font-mono text-xs tabular-nums"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[100px_1fr_115px]">
                            <select
                              aria-label={`${rule.label} selector engine`}
                              value={rule.engine}
                              onChange={(e) =>
                                updateSanityRule(rule.id, { engine: e.target.value as SelectorEngine })
                              }
                              className="rounded border border-[var(--color-hairline-strong)] px-2 py-1.5 text-xs font-medium"
                            >
                              <option value="regex">RegEx</option>
                              <option value="css">CSS</option>
                              <option value="xpath">XPath</option>
                            </select>
                            <input
                              aria-label={`${rule.label} expression`}
                              type="text"
                              value={rule.expression}
                              onChange={(e) => updateSanityRule(rule.id, { expression: e.target.value })}
                              placeholder="Selector or pattern to detect issue"
                              className="rounded border border-[var(--color-hairline-strong)] px-2.5 py-1.5 font-mono text-xs"
                            />
                            {rule.engine === 'regex' ? (
                              <input
                                aria-label={`${rule.label} regex flags`}
                                type="text"
                                value={rule.regexFlags ?? 'i'}
                                onChange={(e) => updateSanityRule(rule.id, { regexFlags: e.target.value })}
                                placeholder="flags (i)"
                                className="rounded border border-[var(--color-hairline-strong)] px-2 py-1.5 font-mono text-xs"
                              />
                            ) : (
                              <select
                                aria-label={`${rule.label} extract mode`}
                                value={rule.extractMode ?? 'innerHTML'}
                                onChange={(e) =>
                                  updateSanityRule(rule.id, { extractMode: e.target.value as ExtractMode })
                                }
                                className="rounded border border-[var(--color-hairline-strong)] px-2 py-1.5 text-xs"
                              >
                                <option value="innerHTML">innerHTML</option>
                                <option value="text">Text</option>
                                <option value="outerHTML">outerHTML</option>
                                <option value="attr">Attribute</option>
                              </select>
                            )}
                          </div>

                          <input
                            type="text"
                            aria-label={`${rule.label} alert message`}
                            value={rule.message}
                            onChange={(e) => updateSanityRule(rule.id, { message: e.target.value })}
                            placeholder="Message shown when triggered"
                            className="w-full rounded border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs"
                          />

                          <LayerStackEditor
                            ownerLabel={rule.label}
                            layers={rule.layers ?? []}
                            onChange={(nextLayers) => updateSanityRule(rule.id, { layers: nextLayers })}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {sectionTab === 'settings' && (
              <div className="space-y-4">
                <div>
                  <label htmlFor="psr-desc" className="block text-xs font-medium text-[var(--color-ink-muted)]">Description</label>
                  <textarea
                    id="psr-desc"
                    rows={2}
                    value={parser.description}
                    onChange={(e) => updateField('description', e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="psr-hosts" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      Host Patterns (comma-separated, supports *.domain)
                    </label>
                    <input
                      id="psr-hosts"
                      type="text"
                      value={parser.hostPatterns.join(', ')}
                      onChange={(e) =>
                        updateField(
                          'hostPatterns',
                          e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
                        )
                      }
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="psr-version" className="block text-xs font-medium text-[var(--color-ink-muted)]">Version</label>
                    <input
                      id="psr-version"
                      type="text"
                      value={parser.version}
                      onChange={(e) => updateField('version', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="psr-verify-sel" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      RelayBrowser Verify Selector
                    </label>
                    <input
                      id="psr-verify-sel"
                      type="text"
                      value={parser.verifySelector ?? ''}
                      onChange={(e) => updateField('verifySelector', e.target.value)}
                      placeholder=".chapter-prose"
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="psr-verify-txt" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                      RelayBrowser Expected Text (optional)
                    </label>
                    <input
                      id="psr-verify-txt"
                      type="text"
                      value={parser.verifyExpectedText ?? ''}
                      onChange={(e) => updateField('verifyExpectedText', e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="psr-cleanup" className="block text-xs font-medium text-[var(--color-ink-muted)]">
                    Global Content Cleanup Selectors (comma-separated CSS selectors removed from chapter prose)
                  </label>
                  <input
                    id="psr-cleanup"
                    type="text"
                    value={parser.globalContentRemoveSelectors.join(', ')}
                    onChange={(e) =>
                      updateField(
                        'globalContentRemoveSelectors',
                        e.target.value.split(',').map((s) => s.trim()).filter(Boolean)
                      )
                    }
                    className="mt-1 w-full rounded-md border border-[var(--color-hairline-strong)] px-3 py-2 font-mono text-xs"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-[var(--color-ink-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={parser.defaultSingleChapter}
                    onChange={(e) => updateField('defaultSingleChapter', e.target.checked)}
                    className="accent-[var(--color-accent)]"
                  />
                  Site defaults to single-chapter works / one-shots
                </label>
              </div>
            )}
          </section>

          {/* Live Test Output Panel */}
          <section className="rounded-lg border border-[var(--color-hairline)] bg-[var(--color-surface)] overflow-hidden lg:sticky lg:top-20">
            <div className="border-b border-[var(--color-hairline)] px-4 py-3 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[var(--color-ink)]">Live Test Output</h3>
                <label className="flex items-center gap-1.5 text-xs text-[var(--color-ink-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useAdHoc}
                    onChange={(e) => setUseAdHoc(e.target.checked)}
                    className="accent-[var(--color-accent)]"
                  />
                  Paste HTML
                </label>
              </div>
              {useAdHoc ? (
                <textarea
                  aria-label="Paste HTML snippet to test parser"
                  rows={4}
                  value={adHocHtml}
                  onChange={(e) => setAdHocHtml(e.target.value)}
                  placeholder="Paste HTML here to test selectors live…"
                  className="w-full rounded border border-[var(--color-hairline-strong)] p-2 font-mono text-[11px]"
                />
              ) : (
                <select
                  aria-label="Select cached page to test parser"
                  value={activeCachePage?.id ?? ''}
                  onChange={(e) => setTestCacheId(e.target.value)}
                  className="w-full rounded border border-[var(--color-hairline-strong)] px-2.5 py-1.5 text-xs"
                >
                  {cachedPages.length === 0 && <option value="">No cached pages</option>}
                  {cachedPages.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.role.toUpperCase()}] {p.title}{p.statusCode ? ` (HTTP ${p.statusCode})` : ''}
                    </option>
                  ))}
                </select>
              )}
              {!useAdHoc && testStatusCode !== null && (
                <p className="font-mono text-[11px] text-[var(--color-ink-faint)] tabular-nums">
                  Simulated status: HTTP {testStatusCode}
                </p>
              )}
            </div>

            <div className="max-h-[65vh] overflow-y-auto p-4 space-y-4 text-xs">
              {!liveResult ? (
                <p className="text-[var(--color-ink-muted)]">Select or paste HTML to preview extracted values.</p>
              ) : (
                <>
                  {/* Sanity Checks Summary */}
                  {liveResult.sanityIssues.length > 0 ? (
                    <div
                      role="alert"
                      className="rounded-md border border-[var(--color-danger)]/35 bg-[var(--color-danger-soft)] p-3 space-y-2"
                    >
                      <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--color-danger)]">
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Sanity Check Triggered ({liveResult.sanityIssues.length})
                      </p>
                      {liveResult.sanityIssues.map((issue) => (
                        <div key={issue.ruleId} className="space-y-0.5 border-t border-[var(--color-danger)]/15 pt-1.5 first:border-t-0 first:pt-0">
                          <p className="font-medium text-[var(--color-ink)]">
                            <span className="inline-flex items-center gap-1 mr-1.5 uppercase text-[10px] tracking-wide font-semibold text-[var(--color-danger)]">
                              {issue.severity === 'warn' && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
                              {issue.severity}
                            </span>
                            {issue.label}
                            {issue.statusCode ? ` (HTTP ${issue.statusCode})` : ''}
                          </p>
                          <p className="text-[var(--color-ink-muted)]">{issue.message}</p>
                          {issue.matchedText && (
                            <p className="font-mono text-[10px] text-[var(--color-ink-faint)] truncate">
                              Match: {issue.matchedText}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--color-ok)]">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Sanity checks passed ({(parser.sanityRules ?? []).filter((r) => r.enabled).length} active)
                    </p>
                  )}

                  {liveResult.warnings.length > 0 && (
                    <div className="rounded border border-[var(--color-danger)]/30 bg-[var(--color-danger-soft)] p-2.5 text-[var(--color-danger)] space-y-1">
                      {liveResult.warnings.map((w, i) => (
                        <p key={i}>{w}</p>
                      ))}
                    </div>
                  )}

                  <div>
                    <h4 className="font-semibold text-[var(--color-ink)] mb-1.5">Extracted Fields</h4>
                    <div className="divide-y divide-[var(--color-hairline)] border-t border-b border-[var(--color-hairline)]">
                      {liveResult.details.map((d) => (
                        <div key={d.ruleId} className="py-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[var(--color-ink)]">{d.label}</span>
                            <span className="font-mono text-[10px] text-[var(--color-ink-faint)]">
                              {d.engine} · {d.epubMapping}
                            </span>
                          </div>
                          {d.layerTraces && d.layerTraces.length > 1 && (
                            <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] text-[var(--color-accent)] tabular-nums">
                              <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
                              {d.layerTraces.map((t) => `L${t.layerIndex + 1}: ${t.matchCount}`).join(' → ')}
                            </p>
                          )}
                          {d.error ? (
                            <p className="mt-0.5 text-[var(--color-danger)]">{d.error}</p>
                          ) : d.values.length > 0 ? (
                            <p className="mt-0.5 line-clamp-2 text-[var(--color-ink-muted)]">
                              {d.fieldKey === 'chapterContent'
                                ? `${formatNumber(liveResult.chapterWordCount)} words extracted`
                                : d.values.join(' · ')}
                            </p>
                          ) : (
                            <p className="mt-0.5 italic text-[var(--color-ink-faint)]">No match</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <h4 className="font-semibold text-[var(--color-ink)] tabular-nums">
                        Discovered Chapter URLs ({liveResult.chapterLinks.length})
                      </h4>
                      {liveResult.chapterLayerTraces && liveResult.chapterLayerTraces.length > 1 && (
                        <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--color-accent)] tabular-nums">
                          <Layers className="h-3 w-3 shrink-0" aria-hidden="true" />
                          {liveResult.chapterLayerTraces
                            .map((t) => `L${t.layerIndex + 1}: ${t.matchCount}`)
                            .join(' → ')}
                        </span>
                      )}
                    </div>
                    {liveResult.chapterLinks.length === 0 ? (
                      <p className="italic text-[var(--color-ink-faint)]">No chapter links matched on this page.</p>
                    ) : (
                      <ul className="space-y-1 font-mono text-[11px] text-[var(--color-ink-muted)]">
                        {liveResult.chapterLinks.map((link) => (
                          <li key={link.url} className="truncate">
                            <span className="text-[var(--color-ink)] font-sans font-medium">{link.title}</span> — {link.url}
                          </li>
                        ))}
                      </ul>
                    )}
                    {liveResult.nextPageUrl && (
                      <p className="mt-2 font-mono text-[11px] text-[var(--color-accent)]">
                        Next link: {liveResult.nextPageUrl}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
