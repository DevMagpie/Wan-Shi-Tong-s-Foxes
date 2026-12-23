import type {
  FieldRule,
  ParserExportBundle,
  ParserLayer,
  SanityCategory,
  SanityRule,
  SanitySeverity,
  SiteParser,
} from '../types/archiver';
import { createDefaultSanityRules } from './sanityDefaults';
import { extractHost } from './url';

export function exportParsersToJson(parsers: SiteParser[]): string {
  const bundle: ParserExportBundle = {
    schema: 'foliovault-parser-bundle',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    parsers,
  };
  return JSON.stringify(bundle, null, 2);
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateLayers(raw: unknown): ParserLayer[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: ParserLayer[] = [];
  for (const item of raw) {
    if (!isObject(item)) continue;
    const engine = item.engine;
    if (engine !== 'css' && engine !== 'xpath' && engine !== 'regex') continue;
    const extractMode =
      item.extractMode === 'text' ||
      item.extractMode === 'innerHTML' ||
      item.extractMode === 'outerHTML' ||
      item.extractMode === 'attr'
        ? item.extractMode
        : 'text';
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id : makeId('lyr'),
      engine,
      expression: typeof item.expression === 'string' ? item.expression : '',
      attrName: typeof item.attrName === 'string' ? item.attrName : undefined,
      extractMode,
      regexFlags: typeof item.regexFlags === 'string' ? item.regexFlags : undefined,
      regexGroup: typeof item.regexGroup === 'number' ? item.regexGroup : 1,
      multiple: item.multiple === undefined ? true : Boolean(item.multiple),
      removeSelectors: Array.isArray(item.removeSelectors)
        ? item.removeSelectors.filter((s): s is string => typeof s === 'string')
        : undefined,
    });
  }
  return out.length > 0 ? out : undefined;
}

function validateSanityRules(raw: unknown): SanityRule[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const validCategories: SanityCategory[] = ['captcha', 'login', 'deleted', 'paywall', 'rate-limit', 'custom'];
  const validSeverities: SanitySeverity[] = ['flag', 'error', 'warn'];
  const out: SanityRule[] = [];

  for (const item of raw) {
    if (!isObject(item)) continue;
    const engine = item.engine;
    if (engine !== 'css' && engine !== 'xpath' && engine !== 'regex') continue;
    const category = validCategories.includes(item.category as SanityCategory)
      ? (item.category as SanityCategory)
      : 'custom';
    const severity = validSeverities.includes(item.severity as SanitySeverity)
      ? (item.severity as SanitySeverity)
      : 'warn';
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id : makeId('san'),
      label: typeof item.label === 'string' && item.label.trim() ? item.label.trim() : 'Sanity Check',
      category,
      severity,
      statusCodes: Array.isArray(item.statusCodes)
        ? item.statusCodes.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
        : undefined,
      engine,
      expression: typeof item.expression === 'string' ? item.expression : '',
      extractMode:
        item.extractMode === 'text' ||
        item.extractMode === 'innerHTML' ||
        item.extractMode === 'outerHTML' ||
        item.extractMode === 'attr'
          ? item.extractMode
          : undefined,
      attrName: typeof item.attrName === 'string' ? item.attrName : undefined,
      regexFlags: typeof item.regexFlags === 'string' ? item.regexFlags : 'i',
      regexGroup: typeof item.regexGroup === 'number' ? item.regexGroup : 1,
      layers: validateLayers(item.layers),
      message: typeof item.message === 'string' ? item.message : 'Sanity check triggered.',
      enabled: item.enabled === undefined ? true : Boolean(item.enabled),
    });
  }
  return out;
}

function validateRule(raw: unknown, idx: number): { rule?: FieldRule; error?: string } {
  if (!isObject(raw)) {
    return { error: `Rule #${idx + 1} must be an object.` };
  }
  const engine = raw.engine;
  if (engine !== 'css' && engine !== 'xpath' && engine !== 'regex') {
    return { error: `Rule #${idx + 1} has invalid engine "${String(engine)}". Expected css, xpath, or regex.` };
  }
  if (typeof raw.fieldKey !== 'string' || !raw.fieldKey.trim()) {
    return { error: `Rule #${idx + 1} is missing a fieldKey.` };
  }
  const extractMode =
    raw.extractMode === 'text' ||
    raw.extractMode === 'innerHTML' ||
    raw.extractMode === 'outerHTML' ||
    raw.extractMode === 'attr'
      ? raw.extractMode
      : 'text';

  return {
    rule: {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : makeId('rule'),
      fieldKey: raw.fieldKey.trim(),
      label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : raw.fieldKey.trim(),
      epubMapping: typeof raw.epubMapping === 'string' && raw.epubMapping.trim() ? raw.epubMapping.trim() : `meta:${raw.fieldKey.trim()}`,
      engine,
      expression: typeof raw.expression === 'string' ? raw.expression : '',
      attrName: typeof raw.attrName === 'string' ? raw.attrName : undefined,
      extractMode,
      regexFlags: typeof raw.regexFlags === 'string' ? raw.regexFlags : undefined,
      regexGroup: typeof raw.regexGroup === 'number' ? raw.regexGroup : 1,
      multiple: Boolean(raw.multiple),
      layers: validateLayers(raw.layers),
      priority: typeof raw.priority === 'number' ? raw.priority : (idx + 1) * 10,
      append: Boolean(raw.append),
      removeSelectors: Array.isArray(raw.removeSelectors)
        ? raw.removeSelectors.filter((s): s is string => typeof s === 'string')
        : undefined,
      transforms: Array.isArray(raw.transforms)
        ? raw.transforms.filter(isObject).map((t) => ({
            id: typeof t.id === 'string' ? t.id : makeId('tr'),
            type: (typeof t.type === 'string' ? t.type : 'trim') as FieldRule['transforms'][number]['type'],
            value: typeof t.value === 'string' ? t.value : undefined,
            replacement: typeof t.replacement === 'string' ? t.replacement : undefined,
            flags: typeof t.flags === 'string' ? t.flags : undefined,
          }))
        : [],
      fallbackValue: typeof raw.fallbackValue === 'string' ? raw.fallbackValue : undefined,
      enabled: raw.enabled === undefined ? true : Boolean(raw.enabled),
    },
  };
}

function validateSingleParser(raw: unknown, idx: number): { parser?: SiteParser; error?: string } {
  if (!isObject(raw)) {
    return { error: `Parser #${idx + 1} must be a JSON object.` };
  }
  if (typeof raw.name !== 'string' || !raw.name.trim()) {
    return { error: `Parser #${idx + 1} is missing a required "name" string.` };
  }
  const chRule = isObject(raw.chapterUrlRule) ? raw.chapterUrlRule : {};
  const chEngine =
    chRule.engine === 'css' || chRule.engine === 'xpath' || chRule.engine === 'regex'
      ? chRule.engine
      : 'css';

  const rulesInput = Array.isArray(raw.rules) ? raw.rules : [];
  const rules: FieldRule[] = [];
  for (let i = 0; i < rulesInput.length; i += 1) {
    const res = validateRule(rulesInput[i], i);
    if (res.error) return { error: `Parser "${raw.name}": ${res.error}` };
    if (res.rule) rules.push(res.rule);
  }

  const now = new Date().toISOString();
  const sanityRules = validateSanityRules(raw.sanityRules);

  return {
    parser: {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : makeId('psr'),
      name: raw.name.trim(),
      description: typeof raw.description === 'string' ? raw.description : '',
      version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '1.0.0',
      author: typeof raw.author === 'string' ? raw.author : undefined,
      hostPatterns: Array.isArray(raw.hostPatterns)
        ? raw.hostPatterns.filter((h): h is string => typeof h === 'string' && h.trim().length > 0).map((h) => h.trim().toLowerCase())
        : [],
      exampleStoryUrl: typeof raw.exampleStoryUrl === 'string' ? raw.exampleStoryUrl : undefined,
      defaultSingleChapter: Boolean(raw.defaultSingleChapter),
      verifySelector: typeof raw.verifySelector === 'string' ? raw.verifySelector : undefined,
      verifyExpectedText: typeof raw.verifyExpectedText === 'string' ? raw.verifyExpectedText : undefined,
      globalContentRemoveSelectors: Array.isArray(raw.globalContentRemoveSelectors)
        ? raw.globalContentRemoveSelectors.filter((s): s is string => typeof s === 'string')
        : ['script', 'style', '.ads', '.share-buttons'],
      sanityRules: sanityRules ?? createDefaultSanityRules(),
      chapterUrlRule: {
        engine: chEngine,
        expression: typeof chRule.expression === 'string' ? chRule.expression : '',
        attrName: typeof chRule.attrName === 'string' ? chRule.attrName : 'href',
        regexFlags: typeof chRule.regexFlags === 'string' ? chRule.regexFlags : 'gi',
        urlGroup: typeof chRule.urlGroup === 'number' ? chRule.urlGroup : 1,
        titleGroup: typeof chRule.titleGroup === 'number' ? chRule.titleGroup : undefined,
        titleExpression: typeof chRule.titleExpression === 'string' ? chRule.titleExpression : undefined,
        baseUrlOverride: typeof chRule.baseUrlOverride === 'string' ? chRule.baseUrlOverride : undefined,
        includePattern: typeof chRule.includePattern === 'string' ? chRule.includePattern : undefined,
        excludePattern: typeof chRule.excludePattern === 'string' ? chRule.excludePattern : undefined,
        deduplicate: chRule.deduplicate === undefined ? true : Boolean(chRule.deduplicate),
        sortOrder:
          chRule.sortOrder === 'reverse' ||
          chRule.sortOrder === 'numeric-url' ||
          chRule.sortOrder === 'numeric-title'
            ? chRule.sortOrder
            : 'document',
        layers: validateLayers(chRule.layers),
        nextPageEngine:
          chRule.nextPageEngine === 'css' ||
          chRule.nextPageEngine === 'xpath' ||
          chRule.nextPageEngine === 'regex'
            ? chRule.nextPageEngine
            : undefined,
        nextPageExpression: typeof chRule.nextPageExpression === 'string' ? chRule.nextPageExpression : undefined,
        nextPageAttr: typeof chRule.nextPageAttr === 'string' ? chRule.nextPageAttr : undefined,
        tocNextPageExpression: typeof chRule.tocNextPageExpression === 'string' ? chRule.tocNextPageExpression : undefined,
      },
      rules,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
      updatedAt: now,
    },
  };
}

export function importParsersFromJson(jsonText: string): { parsers: SiteParser[]; error?: string } {
  const trimmed = jsonText.trim();
  if (!trimmed) {
    return { parsers: [], error: 'Paste parser JSON or upload a .json file first.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      parsers: [],
      error: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'could not parse'}`,
    };
  }

  let list: unknown[] = [];
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (isObject(parsed) && Array.isArray(parsed.parsers)) {
    list = parsed.parsers;
  } else if (isObject(parsed) && typeof parsed.name === 'string') {
    list = [parsed];
  } else {
    return {
      parsers: [],
      error: "Expected a Wan Shi Tong's Foxes parser bundle, an array of parsers, or a single parser object.",
    };
  }

  if (list.length === 0) {
    return { parsers: [], error: 'The JSON bundle contains no parsers.' };
  }

  const out: SiteParser[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const res = validateSingleParser(list[i], i);
    if (res.error) return { parsers: [], error: res.error };
    if (res.parser) out.push(res.parser);
  }
  return { parsers: out };
}

function cloneLayers(layers?: ParserLayer[]): ParserLayer[] | undefined {
  if (!layers || layers.length === 0) return undefined;
  return layers.map((l) => ({
    ...l,
    id: makeId('lyr'),
    removeSelectors: l.removeSelectors ? [...l.removeSelectors] : undefined,
  }));
}

export function cloneParserForSite(source: SiteParser, targetUrlOrHost: string): SiteParser {
  const host = targetUrlOrHost.includes('://')
    ? extractHost(targetUrlOrHost)
    : targetUrlOrHost.trim().toLowerCase().replace(/\/.*$/, '');
  const now = new Date().toISOString();
  const suffix = host ? ` (${host})` : ' (Copy)';
  return {
    ...source,
    id: makeId('psr'),
    name: `${source.name.replace(/\s*\([^)]*\)$/, '')}${suffix}`,
    description: host
      ? `Copied from ${source.name} for migrated chapters on ${host}.`
      : source.description,
    version: '1.0.0',
    hostPatterns: host ? [host] : [...source.hostPatterns],
    exampleStoryUrl: targetUrlOrHost.includes('://') ? targetUrlOrHost : source.exampleStoryUrl,
    globalContentRemoveSelectors: [...source.globalContentRemoveSelectors],
    sanityRules: (source.sanityRules ?? createDefaultSanityRules()).map((s) => ({
      ...s,
      id: makeId('san'),
      statusCodes: s.statusCodes ? [...s.statusCodes] : undefined,
      layers: cloneLayers(s.layers),
    })),
    chapterUrlRule: {
      ...source.chapterUrlRule,
      layers: cloneLayers(source.chapterUrlRule.layers),
    },
    rules: source.rules.map((r) => ({
      ...r,
      id: makeId('rule'),
      layers: cloneLayers(r.layers),
      removeSelectors: r.removeSelectors ? [...r.removeSelectors] : undefined,
      transforms: r.transforms.map((t) => ({ ...t, id: makeId('tr') })),
    })),
    createdAt: now,
    updatedAt: now,
  };
}

export function createBlankParserForSite(targetUrlOrHost = ''): SiteParser {
  const host = targetUrlOrHost.includes('://')
    ? extractHost(targetUrlOrHost)
    : targetUrlOrHost.trim().toLowerCase().replace(/\/.*$/, '');
  const now = new Date().toISOString();
  return {
    id: makeId('psr'),
    name: host ? `${host} Parser` : 'New Site Parser',
    description: host ? `Custom extraction rules for ${host}.` : 'Custom extraction rules.',
    version: '1.0.0',
    hostPatterns: host ? [host] : [],
    exampleStoryUrl: targetUrlOrHost.includes('://') ? targetUrlOrHost : '',
    defaultSingleChapter: false,
    verifySelector: 'article, main, .chapter-content',
    globalContentRemoveSelectors: ['script', 'style', 'nav', '.ads', '.share-buttons'],
    sanityRules: createDefaultSanityRules(),
    chapterUrlRule: {
      engine: 'css',
      expression: 'a.chapter-link',
      attrName: 'href',
      deduplicate: true,
      sortOrder: 'document',
    },
    rules: [
      {
        id: makeId('rule'),
        fieldKey: 'title',
        label: 'Story Title',
        epubMapping: 'dc:title',
        engine: 'css',
        expression: 'h1',
        extractMode: 'text',
        multiple: false,
        priority: 10,
        transforms: [{ id: makeId('tr'), type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: makeId('rule'),
        fieldKey: 'authors',
        label: 'Author(s)',
        epubMapping: 'dc:creator',
        engine: 'css',
        expression: '.author, [rel="author"]',
        extractMode: 'text',
        multiple: true,
        priority: 20,
        transforms: [{ id: makeId('tr'), type: 'collapseWhitespace' }, { id: makeId('tr'), type: 'unique' }],
        enabled: true,
      },
      {
        id: makeId('rule'),
        fieldKey: 'chapterTitle',
        label: 'Chapter Title',
        epubMapping: 'chapter:title',
        engine: 'css',
        expression: 'h2.chapter-title, h1',
        extractMode: 'text',
        multiple: false,
        priority: 30,
        transforms: [{ id: makeId('tr'), type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: makeId('rule'),
        fieldKey: 'chapterContent',
        label: 'Story / Chapter Content',
        epubMapping: 'chapter:content',
        engine: 'css',
        expression: '.chapter-content, article',
        extractMode: 'innerHTML',
        multiple: false,
        priority: 40,
        transforms: [],
        enabled: true,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}
