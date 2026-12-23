import type {
  ChapterUrlRule,
  EpubAuthorEntry,
  EpubMetadataValues,
  ExtractedChapterLink,
  ExtractionResult,
  FieldRule,
  FieldTransform,
  LayerTrace,
  ParserLayer,
  RuleExtractionDetail,
  SanityIssue,
  SanityRule,
  SiteParser,
} from '../types/archiver';
import { extractHost, resolveChapterUrl } from './url';
import { countWords, formatDateOnly, normalizeToXhtmlFragment, stripHtmlTags } from './xml';

function safeRegExp(pattern: string, flags = ''): RegExp | null {
  try {
    if (!pattern) return null;
    const validFlags = Array.from(new Set(flags.split('').filter((f) => 'gimsuy'.includes(f)))).join('');
    return new RegExp(pattern, validFlags);
  } catch {
    return null;
  }
}

export function applyTransforms(values: string[], transforms: FieldTransform[]): string[] {
  let current = [...values];
  for (const t of transforms) {
    switch (t.type) {
      case 'trim':
        current = current.map((v) => v.trim());
        break;
      case 'collapseWhitespace':
        current = current.map((v) => v.replace(/\s+/g, ' ').trim());
        break;
      case 'stripHtml':
        current = current.map((v) => stripHtmlTags(v).trim());
        break;
      case 'splitDelimiter': {
        const delim = t.value ?? ',';
        const next: string[] = [];
        for (const v of current) {
          if (delim.startsWith('/') && delim.endsWith('/') && delim.length > 2) {
            const rx = safeRegExp(delim.slice(1, -1));
            if (rx) {
              next.push(...v.split(rx).map((s) => s.trim()).filter(Boolean));
              continue;
            }
          }
          next.push(...v.split(delim).map((s) => s.trim()).filter(Boolean));
        }
        current = next;
        break;
      }
      case 'regexReplace': {
        const rx = safeRegExp(t.value ?? '', t.flags ?? 'g');
        if (rx) {
          const replacement = t.replacement ?? '';
          current = current.map((v) => v.replace(rx, replacement));
        }
        break;
      }
      case 'normalizeDate':
        current = current.map((v) => formatDateOnly(v));
        break;
      case 'prefix':
        current = current.map((v) => (v ? `${t.value ?? ''}${v}` : v));
        break;
      case 'suffix':
        current = current.map((v) => (v ? `${v}${t.value ?? ''}` : v));
        break;
      case 'unique': {
        const seen = new Set<string>();
        current = current.filter((v) => {
          const key = v.trim().toLowerCase();
          if (!key || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        break;
      }
      default:
        break;
    }
  }
  return current.filter((v) => v.length > 0);
}

/**
 * Pure regex extractor usable in both browser and Node.js.
 * Guards against catastrophic empty-match loops.
 */
export function runRegexExtraction(
  source: string,
  pattern: string,
  flags = 'gi',
  group = 1,
  multiple = false
): { values: string[]; error?: string } {
  if (!pattern.trim()) return { values: [] };
  let rx: RegExp;
  try {
    const cleanFlags = Array.from(
      new Set((flags + (multiple ? 'g' : '')).split('').filter((f) => 'gimsuy'.includes(f)))
    ).join('');
    rx = new RegExp(pattern, cleanFlags);
  } catch (err) {
    return { values: [], error: err instanceof Error ? err.message : 'Invalid regular expression' };
  }

  const values: string[] = [];
  if (!multiple) {
    const match = rx.exec(source);
    if (match) {
      const picked = match[group] ?? match[0] ?? '';
      if (picked) values.push(picked);
    }
    return { values };
  }

  let safety = 0;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(source)) !== null && safety < 5000) {
    safety += 1;
    const picked = match[group] ?? match[0] ?? '';
    if (picked) values.push(picked);
    if (match[0].length === 0) {
      rx.lastIndex += 1;
    }
  }
  return { values };
}

/**
 * Pure Node-safe stacked regex layer execution for testing and non-DOM runtimes.
 */
export function executeRegexLayerStack(
  source: string,
  layers: Array<{ expression: string; regexFlags?: string; regexGroup?: number; multiple: boolean }>
): { values: string[]; traces: LayerTrace[]; error?: string } {
  let current = [source];
  const traces: LayerTrace[] = [];

  for (let i = 0; i < layers.length; i += 1) {
    const layer = layers[i];
    const next: string[] = [];
    let layerError: string | undefined;

    for (const chunk of current) {
      const res = runRegexExtraction(
        chunk,
        layer.expression,
        layer.regexFlags || 'is',
        layer.regexGroup ?? 1,
        layer.multiple
      );
      if (res.error) {
        layerError = res.error;
        break;
      }
      next.push(...res.values);
    }

    traces.push({
      layerIndex: i,
      engine: 'regex',
      expression: layer.expression,
      matchCount: next.length,
      error: layerError,
    });

    if (layerError) {
      return { values: [], traces, error: layerError };
    }
    current = next;
    if (current.length === 0) break;
  }

  return { values: current, traces };
}

interface PipelineItem {
  value: string;
  node?: Node;
}

function readNodeValue(
  node: Node,
  mode: FieldRule['extractMode'],
  attrName?: string,
  removeSelectors: string[] = []
): string {
  if (node.nodeType === 1) {
    const el = node as Element;
    if (mode === 'attr') {
      return el.getAttribute(attrName || 'href') ?? '';
    }
    if (mode === 'innerHTML' || mode === 'outerHTML') {
      const clone = el.cloneNode(true) as Element;
      for (const sel of removeSelectors) {
        if (!sel.trim()) continue;
        try {
          clone.querySelectorAll(sel).forEach((n) => n.remove());
        } catch {
          // ignore malformed cleanup selector
        }
      }
      return mode === 'innerHTML' ? clone.innerHTML : clone.outerHTML;
    }
    const clone = el.cloneNode(true) as Element;
    for (const sel of removeSelectors) {
      if (!sel.trim()) continue;
      try {
        clone.querySelectorAll(sel).forEach((n) => n.remove());
      } catch {
        // ignore
      }
    }
    return clone.textContent ?? '';
  }
  return node.nodeValue ?? node.textContent ?? '';
}

function queryNodesInScope(
  scope: Document | Element,
  engine: 'css' | 'xpath',
  expression: string,
  multiple: boolean
): { nodes: Node[]; error?: string } {
  if (!expression.trim()) return { nodes: [] };
  try {
    if (engine === 'css') {
      if (multiple) {
        return { nodes: Array.from(scope.querySelectorAll(expression)) };
      }
      const single = scope.querySelector(expression);
      return { nodes: single ? [single] : [] };
    }

    // For XPath inside a scoped Element, isolate into its own Document so absolute `//`
    // expressions stay strictly inside the parent layer's element and never leak outward.
    let targetDoc: Document;
    let contextNode: Node;
    if (scope.nodeType === 9) {
      targetDoc = scope as Document;
      contextNode = targetDoc;
    } else if (typeof DOMParser !== 'undefined' && expression.trim().startsWith('/')) {
      const htmlFragment = (scope as Element).outerHTML;
      targetDoc = new DOMParser().parseFromString(htmlFragment, 'text/html');
      contextNode = targetDoc;
    } else {
      targetDoc = scope.ownerDocument ?? document;
      contextNode = scope;
    }

    const result = targetDoc.evaluate(
      expression,
      contextNode,
      null,
      multiple ? XPathResult.ORDERED_NODE_SNAPSHOT_TYPE : XPathResult.FIRST_ORDERED_NODE_TYPE,
      null
    );
    if (!multiple) {
      return { nodes: result.singleNodeValue ? [result.singleNodeValue] : [] };
    }
    const nodes: Node[] = [];
    for (let i = 0; i < result.snapshotLength; i += 1) {
      const item = result.snapshotItem(i);
      if (item) nodes.push(item);
    }
    return { nodes };
  } catch (err) {
    return { nodes: [], error: err instanceof Error ? err.message : 'Invalid selector expression' };
  }
}

function executeStackedLayers(
  rootHtml: string,
  rootDoc: Document | null,
  layers: ParserLayer[],
  defaultRemoveSelectors: string[] = []
): { items: PipelineItem[]; traces: LayerTrace[]; error?: string } {
  if (layers.length === 0) {
    return { items: [], traces: [] };
  }

  let items: PipelineItem[] = [{ value: rootHtml, node: rootDoc ?? undefined }];
  const traces: LayerTrace[] = [];

  for (let i = 0; i < layers.length; i += 1) {
    const layer = layers[i];
    const nextItems: PipelineItem[] = [];
    let layerError: string | undefined;

    if (!layer.expression.trim()) {
      traces.push({
        layerIndex: i,
        engine: layer.engine,
        expression: layer.expression,
        matchCount: 0,
      });
      items = [];
      break;
    }

    const layerRemoves = [
      ...(i === layers.length - 1 ? defaultRemoveSelectors : []),
      ...(layer.removeSelectors ?? []),
    ];

    for (const item of items) {
      if (layer.engine === 'regex') {
        const res = runRegexExtraction(
          item.value,
          layer.expression,
          layer.regexFlags || 'is',
          layer.regexGroup ?? 1,
          layer.multiple
        );
        if (res.error) {
          layerError = res.error;
          break;
        }
        for (const v of res.values) {
          nextItems.push({ value: v });
        }
      } else {
        if (typeof DOMParser === 'undefined') {
          layerError = 'DOMParser unavailable for CSS/XPath layer in this runtime';
          break;
        }

        let scope: Document | Element | null = null;
        if (item.node && (item.node.nodeType === 9 || item.node.nodeType === 1)) {
          scope = item.node as Document | Element;
        } else if (item.value.trim()) {
          scope = new DOMParser().parseFromString(item.value, 'text/html');
        }
        if (!scope) continue;

        const queried = queryNodesInScope(scope, layer.engine, layer.expression, layer.multiple);
        if (queried.error) {
          layerError = queried.error;
          break;
        }
        for (const node of queried.nodes) {
          const val = readNodeValue(node, layer.extractMode, layer.attrName, layerRemoves);
          nextItems.push({ value: val, node });
        }
      }
    }

    traces.push({
      layerIndex: i,
      engine: layer.engine,
      expression: layer.expression,
      matchCount: nextItems.length,
      error: layerError,
    });

    if (layerError) {
      return { items: [], traces, error: layerError };
    }
    items = nextItems;
    if (items.length === 0) break;
  }

  return { items, traces };
}

function extractNumericOrder(text: string): number {
  const m = text.match(/(?:ch(?:apter)?[\s_\-/]*|p(?:art)?[\s_\-/]*|\/)(\d+)/i) || text.match(/(\d+)/);
  return m ? Number.parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
}

/**
 * Pure regex-based chapter URL extraction (works in Node.js without DOMParser).
 */
export function extractChapterLinksFromRegex(
  html: string,
  rule: ChapterUrlRule,
  baseUrl: string
): { links: ExtractedChapterLink[]; layerTraces?: LayerTrace[]; error?: string } {
  if (!rule.expression.trim()) return { links: [] };

  const effectiveBase = rule.baseUrlOverride?.trim() || baseUrl;
  const includeRx = rule.includePattern ? safeRegExp(rule.includePattern, 'i') : null;
  const excludeRx = rule.excludePattern ? safeRegExp(rule.excludePattern, 'i') : null;

  const extraLayers = (rule.layers ?? []).filter((l) => l.expression.trim().length > 0);
  const allLayers = [
    {
      expression: rule.expression,
      regexFlags: rule.regexFlags || 'gi',
      regexGroup: rule.urlGroup ?? 1,
      multiple: true,
    },
    ...extraLayers.map((l) => ({
      expression: l.expression,
      regexFlags: l.regexFlags || 'gi',
      regexGroup: l.regexGroup ?? 1,
      multiple: l.multiple,
    })),
  ];

  // If stacked regex layers exist, run them sequentially; otherwise use titleGroup directly.
  if (extraLayers.length > 0 && extraLayers.every((l) => l.engine === 'regex')) {
    const stacked = executeRegexLayerStack(html, allLayers);
    if (stacked.error) {
      return { links: [], layerTraces: stacked.traces, error: stacked.error };
    }
    const raw: ExtractedChapterLink[] = [];
    for (const candidate of stacked.values) {
      const resolved = resolveChapterUrl(candidate, effectiveBase);
      if (!resolved) continue;
      if (includeRx && !includeRx.test(resolved)) continue;
      if (excludeRx && excludeRx.test(resolved)) continue;
      raw.push({
        url: resolved,
        title: `Chapter ${raw.length + 1}`,
        host: extractHost(resolved),
        index: raw.length + 1,
      });
    }
    return { links: finalizeChapterLinks(raw, rule), layerTraces: stacked.traces };
  }

  let rx: RegExp;
  try {
    const flags = Array.from(
      new Set(((rule.regexFlags || 'gi') + 'g').split('').filter((f) => 'gimsuy'.includes(f)))
    ).join('');
    rx = new RegExp(rule.expression, flags);
  } catch (err) {
    return { links: [], error: err instanceof Error ? err.message : 'Invalid chapter URL regex' };
  }

  const raw: ExtractedChapterLink[] = [];
  let match: RegExpExecArray | null;
  let safety = 0;
  const urlGroup = rule.urlGroup ?? 1;
  const titleGroup = rule.titleGroup;

  while ((match = rx.exec(html)) !== null && safety < 5000) {
    safety += 1;
    if (match[0].length === 0) {
      rx.lastIndex += 1;
      continue;
    }
    const rawUrl = (match[urlGroup] ?? match[0] ?? '').trim();
    const resolved = resolveChapterUrl(rawUrl, effectiveBase);
    if (!resolved) continue;
    if (includeRx && !includeRx.test(resolved)) continue;
    if (excludeRx && excludeRx.test(resolved)) continue;

    const rawTitle =
      typeof titleGroup === 'number' && titleGroup >= 0
        ? stripHtmlTags(match[titleGroup] ?? '').replace(/\s+/g, ' ').trim()
        : '';

    raw.push({
      url: resolved,
      title: rawTitle || `Chapter ${raw.length + 1}`,
      host: extractHost(resolved),
      index: raw.length + 1,
    });
  }

  return {
    links: finalizeChapterLinks(raw, rule),
    layerTraces: [{ layerIndex: 0, engine: 'regex', expression: rule.expression, matchCount: raw.length }],
  };
}

function finalizeChapterLinks(
  raw: ExtractedChapterLink[],
  rule: ChapterUrlRule
): ExtractedChapterLink[] {
  let list = [...raw];
  if (rule.deduplicate) {
    const seen = new Set<string>();
    list = list.filter((item) => {
      if (seen.has(item.url)) return false;
      seen.add(item.url);
      return true;
    });
  }
  if (rule.sortOrder === 'reverse') {
    list.reverse();
  } else if (rule.sortOrder === 'numeric-url') {
    list.sort((a, b) => extractNumericOrder(a.url) - extractNumericOrder(b.url));
  } else if (rule.sortOrder === 'numeric-title') {
    list.sort((a, b) => extractNumericOrder(a.title) - extractNumericOrder(b.title));
  }
  return list.map((item, idx) => ({ ...item, index: idx + 1 }));
}

export function extractChapterLinksFromHtml(
  html: string,
  rule: ChapterUrlRule,
  baseUrl: string
): { links: ExtractedChapterLink[]; layerTraces?: LayerTrace[]; nextPageUrl?: string; error?: string } {
  if (!rule.expression.trim()) return { links: [] };

  const extraLayers = (rule.layers ?? []).filter((l) => l.expression.trim().length > 0);
  const effectiveBase = rule.baseUrlOverride?.trim() || baseUrl;
  const includeRx = rule.includePattern ? safeRegExp(rule.includePattern, 'i') : null;
  const excludeRx = rule.excludePattern ? safeRegExp(rule.excludePattern, 'i') : null;

  // Stacked chapter URL pipeline (e.g. CSS container -> CSS links, OR CSS container -> RegEx links!)
  if (extraLayers.length > 0) {
    if (typeof DOMParser === 'undefined' && (rule.engine !== 'regex' || extraLayers.some((l) => l.engine !== 'regex'))) {
      return { links: [], error: 'DOMParser unavailable for stacked CSS/XPath layers in this runtime.' };
    }
    if (rule.engine === 'regex' && extraLayers.every((l) => l.engine === 'regex')) {
      return extractChapterLinksFromRegex(html, rule, baseUrl);
    }

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const baseLayer: ParserLayer = {
      id: 'ch_base',
      engine: rule.engine,
      expression: rule.expression,
      attrName: rule.attrName,
      // When passing into downstream layers, extract innerHTML unless user asked for regex attr
      extractMode: rule.engine === 'regex' ? 'text' : 'innerHTML',
      regexFlags: rule.regexFlags,
      regexGroup: rule.urlGroup ?? 1,
      multiple: true,
    };

    const normalizedExtra: ParserLayer[] = extraLayers.map((l, idx) => {
      const isLast = idx === extraLayers.length - 1;
      if (isLast && l.engine !== 'regex') {
        return {
          ...l,
          extractMode: 'attr',
          attrName: l.attrName?.trim() || rule.attrName?.trim() || 'href',
          multiple: true,
        };
      }
      return l;
    });

    const stacked = executeStackedLayers(html, doc, [baseLayer, ...normalizedExtra]);
    if (stacked.error) {
      return { links: [], layerTraces: stacked.traces, error: stacked.error };
    }

    const raw: ExtractedChapterLink[] = [];
    for (const item of stacked.items) {
      const rawUrl = item.value.trim();
      const resolved = resolveChapterUrl(rawUrl, effectiveBase);
      if (!resolved) continue;
      if (includeRx && !includeRx.test(resolved)) continue;
      if (excludeRx && excludeRx.test(resolved)) continue;

      let rawTitle = '';
      if (item.node && item.node.nodeType === 1) {
        const el = item.node as Element;
        if (rule.titleExpression?.trim()) {
          try {
            rawTitle = (el.querySelector(rule.titleExpression.trim())?.textContent ?? '')
              .replace(/\s+/g, ' ')
              .trim();
          } catch {
            rawTitle = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
          }
        } else {
          rawTitle = (el.textContent ?? el.getAttribute('title') ?? '')
            .replace(/\s+/g, ' ')
            .trim();
        }
      }

      raw.push({
        url: resolved,
        title: rawTitle || `Chapter ${raw.length + 1}`,
        host: extractHost(resolved),
        index: raw.length + 1,
      });
    }

    return {
      links: finalizeChapterLinks(raw, rule),
      layerTraces: stacked.traces,
    };
  }

  // Single-layer chapter URL extraction
  if (rule.engine === 'regex') {
    const res = extractChapterLinksFromRegex(html, rule, baseUrl);
    let nextPageUrl: string | undefined;
    if (rule.nextPageEngine === 'regex' && rule.nextPageExpression) {
      const next = runRegexExtraction(html, rule.nextPageExpression, 'i', 1, false);
      if (next.values[0]) {
        nextPageUrl = resolveChapterUrl(next.values[0], effectiveBase) ?? undefined;
      }
    }
    return { ...res, nextPageUrl };
  }

  if (typeof DOMParser === 'undefined') {
    return { links: [], error: 'DOMParser unavailable in this runtime; use regex engine.' };
  }

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const queried = queryNodesInScope(doc, rule.engine, rule.expression, true);
  if (queried.error) {
    return { links: [], error: queried.error };
  }

  const attrName = rule.attrName?.trim() || 'href';
  const raw: ExtractedChapterLink[] = [];
  for (const node of queried.nodes) {
    let rawUrl = '';
    let rawTitle = '';

    if (node.nodeType === 1) {
      const el = node as Element;
      rawUrl = el.getAttribute(attrName) ?? '';
      if (rule.titleExpression?.trim()) {
        try {
          const titleEl = el.querySelector(rule.titleExpression.trim());
          rawTitle = (titleEl?.textContent ?? '').replace(/\s+/g, ' ').trim();
        } catch {
          rawTitle = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
        }
      } else {
        rawTitle = (el.textContent ?? el.getAttribute('title') ?? '').replace(/\s+/g, ' ').trim();
      }
    } else {
      rawUrl = (node.nodeValue ?? node.textContent ?? '').trim();
    }

    const resolved = resolveChapterUrl(rawUrl, effectiveBase);
    if (!resolved) continue;
    if (includeRx && !includeRx.test(resolved)) continue;
    if (excludeRx && excludeRx.test(resolved)) continue;

    raw.push({
      url: resolved,
      title: rawTitle || `Chapter ${raw.length + 1}`,
      host: extractHost(resolved),
      index: raw.length + 1,
    });
  }

  let nextPageUrl: string | undefined;
  if (rule.nextPageExpression?.trim()) {
    const nextEngine = rule.nextPageEngine || 'css';
    if (nextEngine === 'regex') {
      const r = runRegexExtraction(html, rule.nextPageExpression, 'i', 1, false);
      if (r.values[0]) {
        nextPageUrl = resolveChapterUrl(r.values[0], effectiveBase) ?? undefined;
      }
    } else {
      const nq = queryNodesInScope(doc, nextEngine, rule.nextPageExpression, false);
      const first = nq.nodes[0];
      if (first) {
        const href =
          first.nodeType === 1
            ? (first as Element).getAttribute(rule.nextPageAttr?.trim() || 'href') ?? ''
            : first.nodeValue ?? '';
        nextPageUrl = resolveChapterUrl(href, effectiveBase) ?? undefined;
      }
    }
  }

  return {
    links: finalizeChapterLinks(raw, rule),
    layerTraces: [{ layerIndex: 0, engine: rule.engine, expression: rule.expression, matchCount: queried.nodes.length }],
    nextPageUrl,
  };
}

/**
 * Evaluates sanity rules (CAPTCHA, login walls, deleted/404 pages, paywalls, rate limits)
 * against HTML content and optional HTTP status code. Safe to run in Node.js for regex rules.
 */
export function evaluateSanityRules(
  sanityRules: SanityRule[] | undefined,
  html: string,
  statusCode: number | null = null
): SanityIssue[] {
  if (!sanityRules || sanityRules.length === 0) return [];

  const needsDom = sanityRules.some(
    (r) => r.enabled && (r.engine !== 'regex' || (r.layers ?? []).some((l) => l.engine !== 'regex'))
  );
  const doc =
    typeof DOMParser !== 'undefined' && needsDom
      ? new DOMParser().parseFromString(html, 'text/html')
      : null;

  const issues: SanityIssue[] = [];

  for (const rule of sanityRules) {
    if (!rule.enabled) continue;

    // 1. Check HTTP status code trigger (if configured)
    if (
      statusCode !== null &&
      Array.isArray(rule.statusCodes) &&
      rule.statusCodes.includes(statusCode)
    ) {
      issues.push({
        ruleId: rule.id,
        label: rule.label,
        category: rule.category,
        severity: rule.severity,
        message: rule.message || `${rule.label} (HTTP ${statusCode})`,
        statusCode,
        matchedText: `HTTP ${statusCode}`,
      });
      continue;
    }

    if (!rule.expression.trim()) continue;

    const layers: ParserLayer[] = [
      {
        id: `${rule.id}_base`,
        engine: rule.engine,
        expression: rule.expression,
        attrName: rule.attrName,
        extractMode: rule.extractMode ?? (rule.engine === 'regex' ? 'text' : 'innerHTML'),
        regexFlags: rule.regexFlags ?? 'i',
        regexGroup: rule.regexGroup ?? 1,
        multiple: false,
      },
      ...(rule.layers ?? []).filter((l) => l.expression.trim().length > 0),
    ];

    if (rule.engine === 'regex' && layers.every((l) => l.engine === 'regex')) {
      const res = executeRegexLayerStack(html, layers);
      if (res.error) {
        issues.push({
          ruleId: rule.id,
          label: rule.label,
          category: rule.category,
          severity: 'warn',
          message: `Invalid sanity selector: ${res.error}`,
          error: res.error,
        });
      } else if (res.values.length > 0) {
        issues.push({
          ruleId: rule.id,
          label: rule.label,
          category: rule.category,
          severity: rule.severity,
          message: rule.message || rule.label,
          matchedText: stripHtmlTags(res.values[0]).replace(/\s+/g, ' ').trim().slice(0, 140),
          statusCode,
        });
      }
      continue;
    }

    if (!doc) continue;

    const res = executeStackedLayers(html, doc, layers);
    if (res.error) {
      issues.push({
        ruleId: rule.id,
        label: rule.label,
        category: rule.category,
        severity: 'warn',
        message: `Invalid sanity selector: ${res.error}`,
        error: res.error,
      });
    } else if (res.items.length > 0) {
      issues.push({
        ruleId: rule.id,
        label: rule.label,
        category: rule.category,
        severity: rule.severity,
        message: rule.message || rule.label,
        matchedText: stripHtmlTags(res.items[0].value).replace(/\s+/g, ' ').trim().slice(0, 140),
        statusCode,
      });
    }
  }

  return issues;
}

export function runParserOnHtml(
  parser: SiteParser,
  html: string,
  pageUrl: string,
  statusCode: number | null = null
): ExtractionResult {
  const fields: Record<string, string[]> = {};
  const details: RuleExtractionDetail[] = [];
  const warnings: string[] = [];

  const sanityIssues = evaluateSanityRules(parser.sanityRules, html, statusCode);
  for (const issue of sanityIssues) {
    if (issue.error) {
      warnings.push(`Sanity "${issue.label}": ${issue.error}`);
    }
  }

  const doc =
    typeof DOMParser !== 'undefined'
      ? new DOMParser().parseFromString(html, 'text/html')
      : null;

  const sortedRules = [...parser.rules]
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority);

  for (const rule of sortedRules) {
    const alreadyHas = (fields[rule.fieldKey]?.length ?? 0) > 0;
    if (alreadyHas && !rule.append) {
      continue;
    }

    const combinedRemove =
      rule.fieldKey === 'chapterContent'
        ? [...(parser.globalContentRemoveSelectors ?? []), ...(rule.removeSelectors ?? [])]
        : rule.removeSelectors ?? [];

    const extraLayers = (rule.layers ?? []).filter((l) => l.expression.trim().length > 0);
    const layers: ParserLayer[] = [
      {
        id: `${rule.id}_base`,
        engine: rule.engine,
        expression: rule.expression,
        attrName: rule.attrName,
        extractMode: rule.extractMode,
        regexFlags: rule.regexFlags,
        regexGroup: rule.regexGroup,
        multiple: rule.multiple,
        removeSelectors: extraLayers.length === 0 ? combinedRemove : undefined,
      },
      ...extraLayers,
    ];

    let rawValues: string[] = [];
    let layerTraces: LayerTrace[] = [];
    let error: string | undefined;

    if (layers.every((l) => l.engine === 'regex')) {
      const res = executeRegexLayerStack(html, layers);
      rawValues = res.values;
      layerTraces = res.traces;
      error = res.error;
    } else if (doc) {
      const res = executeStackedLayers(html, doc, layers, combinedRemove);
      rawValues = res.items.map((it) => it.value);
      layerTraces = res.traces;
      error = res.error;
    } else {
      error = 'DOMParser unavailable for CSS/XPath rule in this environment';
    }

    let transformed = applyTransforms(rawValues, rule.transforms ?? []);
    if (transformed.length === 0 && rule.fallbackValue?.trim()) {
      transformed = [rule.fallbackValue.trim()];
    }

    if (error) {
      warnings.push(`${rule.label}: ${error}`);
    }

    details.push({
      ruleId: rule.id,
      fieldKey: rule.fieldKey,
      label: rule.label,
      epubMapping: rule.epubMapping,
      engine: rule.engine,
      matchCount: transformed.length,
      values: transformed,
      layerTraces: extraLayers.length > 0 ? layerTraces : undefined,
      error,
    });

    if (transformed.length > 0) {
      if (rule.append && fields[rule.fieldKey]) {
        fields[rule.fieldKey] = [...fields[rule.fieldKey], ...transformed];
      } else {
        fields[rule.fieldKey] = transformed;
      }
    }
  }

  const singleValues: Record<string, string> = {};
  for (const [key, vals] of Object.entries(fields)) {
    if (vals.length > 0) {
      singleValues[key] = vals[0];
    }
  }

  const chapterExtract = extractChapterLinksFromHtml(html, parser.chapterUrlRule, pageUrl);
  if (chapterExtract.error) {
    warnings.push(`Chapter URLs: ${chapterExtract.error}`);
  }

  const rawContent = singleValues.chapterContent ?? '';
  const cleanedChapterHtml = rawContent ? normalizeToXhtmlFragment(rawContent) : '';
  const chapterWordCount = rawContent ? countWords(rawContent) : 0;

  return {
    fields,
    singleValues,
    details,
    chapterLinks: chapterExtract.links,
    chapterLayerTraces: chapterExtract.layerTraces,
    nextPageUrl: chapterExtract.nextPageUrl,
    chapterWordCount,
    cleanedChapterHtml,
    sanityIssues,
    warnings,
  };
}

function mergeUniqueStrings(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing.map((s) => s.trim().toLowerCase()).filter(Boolean));
  const merged = [...existing];
  for (const item of incoming) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!seen.has(trimmed.toLowerCase())) {
      seen.add(trimmed.toLowerCase());
      merged.push(trimmed);
    }
  }
  return merged;
}

function mergeAuthors(existing: EpubAuthorEntry[], names: string[], role: EpubAuthorEntry['role']): EpubAuthorEntry[] {
  const seen = new Set(existing.map((a) => a.name.trim().toLowerCase()));
  const out = [...existing];
  for (const n of names) {
    const trimmed = n.trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    out.push({ name: trimmed, role });
  }
  return out;
}

export function applyExtractedMetadata(
  current: EpubMetadataValues,
  result: ExtractionResult,
  overwrite = false
): EpubMetadataValues {
  const next: EpubMetadataValues = {
    ...current,
    authors: [...current.authors],
    contributors: [...current.contributors],
    subjects: [...current.subjects],
    genres: [...current.genres],
    fandoms: [...current.fandoms],
    platforms: [...current.platforms],
    custom: { ...current.custom },
  };

  const setSingle = (val: string | undefined, target: string): string => {
    if (!val || !val.trim()) return target;
    if (!overwrite && target.trim()) return target;
    return val.trim();
  };

  const sv = result.singleValues;
  next.title = setSingle(sv.title, next.title);
  next.subtitle = setSingle(sv.subtitle, next.subtitle ?? '');
  next.description = setSingle(sv.description ? stripHtmlTags(sv.description) : undefined, next.description);
  next.identifier = setSingle(sv.identifier, next.identifier);
  next.language = setSingle(sv.language, next.language);
  next.publisher = setSingle(sv.publisher, next.publisher);
  next.source = setSingle(sv.source, next.source);
  next.rights = setSingle(sv.rights, next.rights);
  next.type = setSingle(sv.type, next.type);
  next.format = setSingle(sv.format, next.format);
  next.relation = setSingle(sv.relation, next.relation);
  next.coverage = setSingle(sv.coverage, next.coverage);
  next.publishDate = setSingle(sv.publishDate ? formatDateOnly(sv.publishDate) : undefined, next.publishDate);
  next.createdDate = setSingle(sv.createdDate ? formatDateOnly(sv.createdDate) : undefined, next.createdDate ?? '');
  next.modifiedDate = setSingle(sv.modifiedDate ? formatDateOnly(sv.modifiedDate) : undefined, next.modifiedDate);
  next.rating = setSingle(sv.rating, next.rating);
  next.storyNotes = setSingle(sv.storyNotes ? stripHtmlTags(sv.storyNotes) : undefined, next.storyNotes);
  next.collectionName = setSingle(sv.collectionName, next.collectionName ?? '');
  next.collectionPosition = setSingle(sv.collectionPosition, next.collectionPosition ?? '');

  if (sv.status) {
    const normalized = sv.status.trim().toLowerCase();
    const mapped =
      normalized.includes('complete') ? 'Complete'
      : normalized.includes('hiatus') ? 'Hiatus'
      : normalized.includes('abandon') ? 'Abandoned'
      : normalized.includes('one') ? 'One-Shot'
      : normalized.includes('ongoing') || normalized.includes('progress') ? 'Ongoing'
      : '';
    if (mapped && (overwrite || !next.status)) {
      next.status = mapped;
    }
  }

  if (result.fields.authors?.length) {
    next.authors = overwrite
      ? result.fields.authors.map((name) => ({ name: name.trim(), role: 'aut' as const })).filter((a) => a.name)
      : mergeAuthors(next.authors, result.fields.authors, 'aut');
  }
  if (result.fields.contributors?.length) {
    next.contributors = overwrite
      ? result.fields.contributors.map((name) => ({ name: name.trim(), role: 'ctb' as const })).filter((a) => a.name)
      : mergeAuthors(next.contributors, result.fields.contributors, 'ctb');
  }
  if (result.fields.subjects?.length) {
    next.subjects = overwrite ? result.fields.subjects : mergeUniqueStrings(next.subjects, result.fields.subjects);
  }
  if (result.fields.genres?.length) {
    next.genres = overwrite ? result.fields.genres : mergeUniqueStrings(next.genres, result.fields.genres);
  }
  if (result.fields.fandoms?.length) {
    next.fandoms = overwrite ? result.fields.fandoms : mergeUniqueStrings(next.fandoms, result.fields.fandoms);
  }
  if (result.fields.platforms?.length) {
    next.platforms = overwrite ? result.fields.platforms : mergeUniqueStrings(next.platforms, result.fields.platforms);
  }

  for (const [key, vals] of Object.entries(result.fields)) {
    if (key.startsWith('custom.') && vals.length > 0) {
      const customName = key.slice('custom.'.length).trim();
      if (customName && (overwrite || !next.custom[customName])) {
        next.custom[customName] = vals.join(', ');
      }
    }
  }

  return next;
}
