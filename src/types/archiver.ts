export type SelectorEngine = 'css' | 'xpath' | 'regex';

export type ExtractMode = 'text' | 'innerHTML' | 'outerHTML' | 'attr';

export type TransformType =
  | 'trim'
  | 'collapseWhitespace'
  | 'stripHtml'
  | 'splitDelimiter'
  | 'regexReplace'
  | 'normalizeDate'
  | 'prefix'
  | 'suffix'
  | 'unique';

export interface FieldTransform {
  id: string;
  type: TransformType;
  value?: string;
  replacement?: string;
  flags?: string;
}

export interface ParserLayer {
  id: string;
  engine: SelectorEngine;
  expression: string;
  attrName?: string;
  extractMode: ExtractMode;
  regexFlags?: string;
  regexGroup?: number;
  multiple: boolean;
  /** CSS selectors stripped inside this layer's matched element(s) before passing downstream */
  removeSelectors?: string[];
}

export interface LayerTrace {
  layerIndex: number; // 0 = base rule, 1+ = stacked sub-layers
  engine: SelectorEngine;
  expression: string;
  matchCount: number;
  error?: string;
}

export type SanityCategory = 'captcha' | 'login' | 'deleted' | 'paywall' | 'rate-limit' | 'custom';

export type SanitySeverity = 'flag' | 'error' | 'warn';

export interface SanityRule {
  id: string;
  label: string;
  category: SanityCategory;
  /** 'flag' pauses & signals RelayBrowser human intervention; 'error' marks page failed/deleted; 'warn' alerts only */
  severity: SanitySeverity;
  /** Optional comma-separated HTTP status codes (e.g. [404, 410]) that trigger this rule */
  statusCodes?: number[];
  engine: SelectorEngine;
  expression: string;
  extractMode?: ExtractMode;
  attrName?: string;
  regexFlags?: string;
  regexGroup?: number;
  /** Optional additional stacked layers narrowing the match before confirming the issue */
  layers?: ParserLayer[];
  /** Human-readable message shown when this sanity rule triggers */
  message: string;
  enabled: boolean;
}

export interface SanityIssue {
  ruleId: string;
  label: string;
  category: SanityCategory;
  severity: SanitySeverity;
  message: string;
  matchedText?: string;
  statusCode?: number | null;
  error?: string;
}

export interface FieldRule {
  id: string;
  /** Semantic target key, e.g. 'title', 'authors', 'chapterContent', or 'custom.foo' */
  fieldKey: string;
  label: string;
  /** Which EPUB metadata item this maps to (e.g. 'dc:title', 'dc:subject', 'meta:platform', 'chapter:content') */
  epubMapping: string;
  engine: SelectorEngine;
  expression: string;
  /** Attribute name when engine !== 'regex' and extractMode === 'attr' */
  attrName?: string;
  extractMode: ExtractMode;
  /** Regex flags when engine === 'regex' */
  regexFlags?: string;
  /** Capture group index when engine === 'regex' (0 = whole match, 1+ = group) */
  regexGroup?: number;
  /** Collect all matches instead of only the first */
  multiple: boolean;
  /** Optional chained layers executed sequentially on the output of the preceding layer */
  layers?: ParserLayer[];
  /** Optional priority order for fallback chains on the same fieldKey (lower runs first) */
  priority: number;
  /** If true, combine with prior matching rules instead of stopping at first match */
  append?: boolean;
  /** CSS selectors to remove inside matched element before reading (ads, share bars, etc.) */
  removeSelectors?: string[];
  transforms: FieldTransform[];
  /** Optional static fallback if selector finds nothing */
  fallbackValue?: string;
  enabled: boolean;
}

export type ChapterSortOrder = 'document' | 'reverse' | 'numeric-url' | 'numeric-title';

export interface ChapterUrlRule {
  engine: SelectorEngine;
  expression: string;
  /** Attribute name when engine !== 'regex' (defaults to 'href') */
  attrName?: string;
  regexFlags?: string;
  /** Capture group for the chapter URL */
  urlGroup?: number;
  /** Optional capture group for the chapter title (when using regex) */
  titleGroup?: number;
  /** CSS selector or regex to locate title inside matched element */
  titleExpression?: string;
  /** Optional base URL to resolve relative links */
  baseUrlOverride?: string;
  /** Only keep URLs matching this regex */
  includePattern?: string;
  /** Drop URLs matching this regex */
  excludePattern?: string;
  deduplicate: boolean;
  sortOrder: ChapterSortOrder;
  /** Optional chained layers executed after the base selector (e.g., CSS container -> CSS items or RegEx) */
  layers?: ParserLayer[];
  /** Optional pagination / next-chapter link selector for sequential crawling */
  nextPageEngine?: SelectorEngine;
  nextPageExpression?: string;
  nextPageAttr?: string;
  /** Optional TOC next-page selector for multi-page indexes */
  tocNextPageExpression?: string;
}

export interface SiteParser {
  id: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  /** Hostname patterns matched against target URLs, e.g. ['press.example.org', '*.example.net'] */
  hostPatterns: string[];
  /** Default sample URL pattern for reference */
  exampleStoryUrl?: string;
  /** True if site typically hosts single-chapter works / one-shots */
  defaultSingleChapter: boolean;
  /** CSS selector expected when verifying scrape succeeded (sent to RelayBrowser) */
  verifySelector?: string;
  /** Expected text snippet for RelayBrowser anti-bot check */
  verifyExpectedText?: string;
  /** Global CSS selectors stripped from chapter content before EPUB export */
  globalContentRemoveSelectors: string[];
  /** Sanity checks detecting CAPTCHAs, login walls, deleted pages, paywalls, or rate limits */
  sanityRules?: SanityRule[];
  chapterUrlRule: ChapterUrlRule;
  rules: FieldRule[];
  createdAt: string;
  updatedAt: string;
}

export interface ParserExportBundle {
  schema: 'foliovault-parser-bundle';
  schemaVersion: 1;
  exportedAt: string;
  parsers: SiteParser[];
}

export type VolumeMode = 'single' | 'byChapters' | 'byWords' | 'byRanges' | 'byMarker';

export interface VolumeRangeSpec {
  id: string;
  label: string;
  startIndex: number; // 1-based inclusive
  endIndex: number | null; // 1-based inclusive, null means end
}

export interface VolumeLimiter {
  mode: VolumeMode;
  maxChaptersPerVolume: number;
  maxWordsPerVolume: number;
  /** Regex matched against chapter title or volumeMarker to start a new volume */
  markerPattern: string;
  /** Merge trailing volume into previous if below this chapter count */
  minTrailingChapters: number;
  /** Template supporting {title}, {vol}, {total}, {startChapter}, {endChapter}, {marker} */
  volumeTitleTemplate: string;
  customRanges: VolumeRangeSpec[];
}

export interface EpubAuthorEntry {
  name: string;
  role: 'aut' | 'ill' | 'edt' | 'trl' | 'ctb' | 'pbl';
  fileAs?: string;
}

export interface EpubMetadataValues {
  // Core Dublin Core (dc:)
  title: string;
  subtitle?: string;
  authors: EpubAuthorEntry[];
  identifier: string;
  identifierScheme?: string;
  language: string;
  description: string;
  subjects: string[]; // tags
  publishDate: string; // dc:date
  modifiedDate: string; // dcterms:modified
  createdDate?: string; // dcterms:created
  publisher: string; // platform / publisher
  contributors: EpubAuthorEntry[];
  source: string; // canonical URL
  rights: string;
  type: string; // Fanfiction / Original Work / Series / Anthology
  format: string; // application/epub+zip
  relation: string;
  coverage: string;
  // EPUB 3 Collection / Series refinements
  collectionName?: string;
  collectionType?: 'series' | 'set';
  collectionPosition?: string;
  // Story-specific metadata mapped to EPUB 3 <meta property="...">
  genres: string[];
  fandoms: string[];
  platforms: string[];
  rating: string;
  status: 'Complete' | 'Ongoing' | 'Hiatus' | 'Abandoned' | 'One-Shot' | '';
  storyNotes: string;
  /** Additional user-defined dynamic metadata entries */
  custom: Record<string, string>;
  /** Optional base64 data URL for embedded cover image */
  coverDataUrl?: string;
  coverMediaType?: string;
}

export type ChapterStatus = 'pending' | 'cached' | 'flagged' | 'error';

export interface ChapterEntry {
  id: string;
  order: number;
  title: string;
  url: string;
  host: string;
  /** Specific parser assigned to this chapter (supports multi-site migrations!) */
  parserId: string;
  status: ChapterStatus;
  cachedPageId?: string;
  wordCount: number;
  publishDate?: string;
  volumeMarker?: string;
  lastError?: string;
  activeFlagId?: string;
  included: boolean;
}

export interface ArchiveRecord {
  id: string;
  exportedAt: string;
  volumeCount: number;
  chapterCount: number;
  totalWords: number;
  filenames: string[];
}

export interface StoryProfile {
  id: string;
  name: string;
  storyUrl: string;
  tocUrl: string;
  defaultParserId: string;
  singleChapter: boolean;
  /** Map host -> parserId override for seamless multi-site switching */
  siteParserMap: Record<string, string>;
  metadata: EpubMetadataValues;
  /** When true, metadata fields extracted by parser fill blank profile fields */
  autoFillMetadataFromParser: boolean;
  volumeLimiter: VolumeLimiter;
  chapters: ChapterEntry[];
  archiveHistory: ArchiveRecord[];
  createdAt: string;
  updatedAt: string;
}

export type CachedPageRole = 'toc' | 'story' | 'chapter' | 'snippet';

export interface CachedPage {
  id: string;
  profileId?: string;
  url: string;
  host: string;
  title: string;
  role: CachedPageRole;
  statusCode: number | null;
  html: string;
  byteSize: number;
  cachedAt: string;
  notes?: string;
}

export interface ExtractedChapterLink {
  url: string;
  title: string;
  host: string;
  index: number;
}

export interface RuleExtractionDetail {
  ruleId: string;
  fieldKey: string;
  label: string;
  epubMapping: string;
  engine: SelectorEngine;
  matchCount: number;
  values: string[];
  layerTraces?: LayerTrace[];
  error?: string;
}

export interface ExtractionResult {
  fields: Record<string, string[]>;
  singleValues: Record<string, string>;
  details: RuleExtractionDetail[];
  chapterLinks: ExtractedChapterLink[];
  chapterLayerTraces?: LayerTrace[];
  nextPageUrl?: string;
  chapterWordCount: number;
  cleanedChapterHtml: string;
  sanityIssues: SanityIssue[];
  warnings: string[];
}

export interface ComputedVolume {
  index: number;
  title: string;
  marker?: string;
  chapters: ChapterEntry[];
  startOrder: number;
  endOrder: number;
  wordCount: number;
}

/* ---------------- RelayBrowser OpenAPI 3.1.0 Types ---------------- */

export type RelayAppStatus = 'idle' | 'active' | 'flagged' | 'resolved' | 'error';
export type RelayFlagStatus = 'open' | 'resolved' | 'dismissed';
export type RelayUserAgentPreset = 'chrome-mac' | 'chrome-win' | 'chrome-linux';

export interface RelayBrowserApp {
  id: string;
  name: string;
  description: string;
  initialUrl: string;
  userAgentPreset: RelayUserAgentPreset;
  apiKeyPrefix: string;
  status: RelayAppStatus;
  currentUrl: string;
  pageTitle: string;
  activeFlagId: string | null;
  cookiesCount: number;
  lastFrameUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RelayScrapeRequest {
  url?: string;
  waitForSelector?: string;
  extractSelector?: string;
  expectedText?: string;
  timeoutMs?: number;
  autoFlagOnMissing?: boolean;
  flagReason?: string;
}

export interface RelayScrapeResult {
  ok: boolean;
  flagged?: boolean;
  flagId?: string;
  url: string;
  title: string;
  statusCode: number | null;
  extractedText: string;
  extractedHtml: string;
  cookiesCount: number;
  durationMs: number;
  error?: string;
}

export interface RelayFlagRequest {
  reason?: string;
  expectedSelector?: string;
  expectedText?: string;
  url?: string;
  snapshotText?: string;
}

export interface RelayFlagCreatedResponse {
  flagId: string;
  status: RelayFlagStatus;
  waitUrl: string;
}

export interface RelayInterventionFlag {
  id: string;
  appId: string;
  appName?: string;
  reason: string;
  expectedSelector: string;
  expectedText: string;
  targetUrl: string;
  snapshotText: string;
  screenshotDataUrl: string | null;
  status: RelayFlagStatus;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface RelayFlagWaitResult {
  status: 'resolved' | 'dismissed' | 'timeout';
  flag: RelayInterventionFlag | null;
}

export interface RelayConnectionConfig {
  baseUrl: string;
  appId: string;
  authHeaderMode: 'bearer' | 'x-app-key';
  apiKeyPrefix?: string;
  lastApp?: RelayBrowserApp | null;
  timeoutMs: number;
}

/* ---------------- Complete EPUB 3 Metadata Field Catalog ---------------- */

export interface EpubFieldSpec {
  fieldKey: string;
  epubMapping: string;
  label: string;
  group: 'core' | 'dates' | 'classification' | 'chapter' | 'collection';
  multiple: boolean;
  description: string;
}

export const EPUB_FIELD_CATALOG: EpubFieldSpec[] = [
  { fieldKey: 'title', epubMapping: 'dc:title', label: 'Story Title', group: 'core', multiple: false, description: 'Primary publication title.' },
  { fieldKey: 'subtitle', epubMapping: 'dc:title#subtitle', label: 'Subtitle', group: 'core', multiple: false, description: 'Secondary title refinement.' },
  { fieldKey: 'authors', epubMapping: 'dc:creator', label: 'Author(s)', group: 'core', multiple: true, description: 'Primary creator(s) with MARC relator role.' },
  { fieldKey: 'contributors', epubMapping: 'dc:contributor', label: 'Contributor(s)', group: 'core', multiple: true, description: 'Editors, beta readers, translators, illustrators.' },
  { fieldKey: 'description', epubMapping: 'dc:description', label: 'Summary / Synopsis', group: 'core', multiple: false, description: 'Work summary shown on bookshelves.' },
  { fieldKey: 'identifier', epubMapping: 'dc:identifier', label: 'Identifier (URI / ID)', group: 'core', multiple: false, description: 'Unique EPUB package identifier.' },
  { fieldKey: 'language', epubMapping: 'dc:language', label: 'Language (BCP-47)', group: 'core', multiple: false, description: 'Language code such as en, ja, fr.' },
  { fieldKey: 'publisher', epubMapping: 'dc:publisher', label: 'Publisher / Platform', group: 'core', multiple: false, description: 'Originating archive or imprint.' },
  { fieldKey: 'source', epubMapping: 'dc:source', label: 'Source URL', group: 'core', multiple: false, description: 'Canonical URL where the work was published.' },
  { fieldKey: 'rights', epubMapping: 'dc:rights', label: 'Rights / License', group: 'core', multiple: false, description: 'Copyright statement or content license.' },
  { fieldKey: 'type', epubMapping: 'dc:type', label: 'Work Type', group: 'core', multiple: false, description: 'Fanfiction, Original Work, Series, Anthology.' },
  { fieldKey: 'format', epubMapping: 'dc:format', label: 'Format', group: 'core', multiple: false, description: 'MIME type or physical/digital format.' },
  { fieldKey: 'relation', epubMapping: 'dc:relation', label: 'Related Work', group: 'core', multiple: false, description: 'Prequel, sequel, remix, or companion work.' },
  { fieldKey: 'coverage', epubMapping: 'dc:coverage', label: 'Coverage / Era', group: 'core', multiple: false, description: 'Setting, timeline, or spatial coverage.' },
  { fieldKey: 'publishDate', epubMapping: 'dc:date', label: 'Publish Date', group: 'dates', multiple: false, description: 'Initial publication date (ISO 8601 recommended).' },
  { fieldKey: 'createdDate', epubMapping: 'dcterms:created', label: 'Created Date', group: 'dates', multiple: false, description: 'Original creation timestamp.' },
  { fieldKey: 'modifiedDate', epubMapping: 'dcterms:modified', label: 'Update / Modified Date', group: 'dates', multiple: false, description: 'Required EPUB 3 last-modified timestamp.' },
  { fieldKey: 'subjects', epubMapping: 'dc:subject', label: 'Tags', group: 'classification', multiple: true, description: 'Freeform tags, tropes, and content warnings.' },
  { fieldKey: 'genres', epubMapping: 'meta:genre', label: 'Genre(s)', group: 'classification', multiple: true, description: 'Literary genres stored in EPUB meta properties.' },
  { fieldKey: 'fandoms', epubMapping: 'meta:fandom', label: 'Fandom(s)', group: 'classification', multiple: true, description: 'Source fandoms for fanfiction works.' },
  { fieldKey: 'platforms', epubMapping: 'meta:platform', label: 'Platform(s)', group: 'classification', multiple: true, description: 'Publishing platforms across migrations.' },
  { fieldKey: 'rating', epubMapping: 'meta:rating', label: 'Rating', group: 'classification', multiple: false, description: 'Content rating (General, Teen, Mature, etc.).' },
  { fieldKey: 'status', epubMapping: 'meta:status', label: 'Completion Status', group: 'classification', multiple: false, description: 'Complete, Ongoing, Hiatus, or One-Shot.' },
  { fieldKey: 'storyNotes', epubMapping: 'meta:story-notes', label: 'Story Notes', group: 'classification', multiple: false, description: 'Front-matter author or archivist notes.' },
  { fieldKey: 'collectionName', epubMapping: 'meta:belongs-to-collection', label: 'Series / Collection', group: 'collection', multiple: false, description: 'EPUB 3 series collection title.' },
  { fieldKey: 'collectionPosition', epubMapping: 'meta:group-position', label: 'Series Position', group: 'collection', multiple: false, description: 'Position index within the collection.' },
  { fieldKey: 'chapterTitle', epubMapping: 'chapter:title', label: 'Chapter Title', group: 'chapter', multiple: false, description: 'Heading used in spine and table of contents.' },
  { fieldKey: 'chapterNumber', epubMapping: 'chapter:number', label: 'Chapter Number', group: 'chapter', multiple: false, description: 'Explicit sequence number if available.' },
  { fieldKey: 'chapterPublishDate', epubMapping: 'chapter:date', label: 'Chapter Publish Date', group: 'chapter', multiple: false, description: 'Per-chapter publication or update date.' },
  { fieldKey: 'chapterSummary', epubMapping: 'chapter:summary', label: 'Chapter Summary', group: 'chapter', multiple: false, description: 'Optional epigraph or summary block.' },
  { fieldKey: 'chapterNotesBefore', epubMapping: 'chapter:notes-before', label: 'Author Note (Start)', group: 'chapter', multiple: false, description: 'Opening chapter note.' },
  { fieldKey: 'chapterNotesAfter', epubMapping: 'chapter:notes-after', label: 'Author Note (End)', group: 'chapter', multiple: false, description: 'Closing chapter note.' },
  { fieldKey: 'chapterContent', epubMapping: 'chapter:content', label: 'Story / Chapter Content', group: 'chapter', multiple: false, description: 'Main HTML body prose (single or multi-chapter).' },
  { fieldKey: 'volumeMarker', epubMapping: 'chapter:volume-marker', label: 'Arc / Volume Marker', group: 'chapter', multiple: false, description: 'Marker used to split longer works into volumes.' },
  { fieldKey: 'coverUrl', epubMapping: 'meta:cover-url', label: 'Cover Image URL', group: 'core', multiple: false, description: 'Optional cover image source URL.' },
];

export type WorkspaceTab = 'library' | 'chapters' | 'parsers' | 'cache' | 'browser';
