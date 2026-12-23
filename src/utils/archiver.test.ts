import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  extractHost,
  findMatchingParserId,
  hostMatchesPattern,
  isSafeHttpUrl,
  resolveChapterUrl,
  sanitizeFilename,
} from './url';
import {
  applyTransforms,
  evaluateSanityRules,
  executeRegexLayerStack,
  extractChapterLinksFromRegex,
  runRegexExtraction,
} from './parserEngine';
import { createDefaultSanityRules } from './sanityDefaults';
import { splitChaptersIntoVolumes } from './volumeSplitter';
import {
  cloneParserForSite,
  createBlankParserForSite,
  exportParsersToJson,
  importParsersFromJson,
} from './parserExchange';
import { buildContentOpf, generateVolumeEpub } from './epubBuilder';
import { countWords, escapeXml, normalizeToXhtmlFragment } from './xml';
import type { ChapterEntry, EpubMetadataValues, SanityRule, VolumeLimiter } from '../types/archiver';

function makeChapter(order: number, title: string, wordCount: number, host = 'press.example.org', volumeMarker?: string): ChapterEntry {
  return {
    id: `ch_${order}`,
    order,
    title,
    url: `https://${host}/story/ch-${order}`,
    host,
    parserId: 'psr_a',
    status: 'cached',
    wordCount,
    volumeMarker,
    included: true,
  };
}

test('url helpers block unsafe schemes and match wildcard hosts', () => {
  assert.equal(isSafeHttpUrl('https://press.example.org/work/1'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,hi'), false);
  assert.equal(resolveChapterUrl('/ch/2', 'https://press.example.org/ch/1'), 'https://press.example.org/ch/2');
  assert.equal(resolveChapterUrl('javascript:void(0)', 'https://press.example.org'), null);
  assert.equal(extractHost('https://SUB.Example.Net/a/b'), 'sub.example.net');
  assert.equal(hostMatchesPattern('sub.example.net', '*.example.net'), true);
  assert.equal(hostMatchesPattern('evil-example.net', '*.example.net'), false);
  assert.equal(sanitizeFilename('My Story: Vol 1/2?'), 'My-Story-Vol-12');
});

test('findMatchingParserId prefers siteParserMap override then exact then wildcard', () => {
  const parsers = [
    { id: 'p_wild', hostPatterns: ['*.example.net'] },
    { id: 'p_exact', hostPatterns: ['serials.example.net'] },
  ];
  assert.equal(findMatchingParserId('https://serials.example.net/c/1', parsers), 'p_exact');
  assert.equal(findMatchingParserId('https://other.example.net/c/1', parsers), 'p_wild');
  assert.equal(
    findMatchingParserId('https://serials.example.net/c/1', parsers, { 'serials.example.net': 'p_wild' }),
    'p_wild'
  );
});

test('regex extraction and transforms handle unstructured lists and prevent infinite loops', () => {
  const sample = `
    <script>
      window.__CHAPTERS__ = [
        {"url": "/s/10", "title": "Chapter 10: Echoes"},
        {"url": "/s/2", "title": "Chapter 2: Dawn"},
        {"url": "/s/2", "title": "Chapter 2: Dawn"}
      ];
    </script>
  `;
  const extracted = extractChapterLinksFromRegex(
    sample,
    {
      engine: 'regex',
      expression: '"url":\\s*"([^"]+)",\\s*"title":\\s*"([^"]+)"',
      urlGroup: 1,
      titleGroup: 2,
      deduplicate: true,
      sortOrder: 'numeric-url',
    },
    'https://press.example.org'
  );
  assert.equal(extracted.error, undefined);
  assert.equal(extracted.links.length, 2);
  assert.equal(extracted.links[0].url, 'https://press.example.org/s/2');
  assert.equal(extracted.links[0].title, 'Chapter 2: Dawn');
  assert.equal(extracted.links[1].url, 'https://press.example.org/s/10');

  // Zero-length regex must not hang
  const safe = runRegexExtraction('abc', '', 'g', 0, true);
  assert.deepEqual(safe.values, []);

  // Transforms chain
  const transformed = applyTransforms(['  Sci-Fi, Time Travel, sci-fi ,  Mystery  '], [
    { id: '1', type: 'splitDelimiter', value: ',' },
    { id: '2', type: 'trim' },
    { id: '3', type: 'unique' },
  ]);
  assert.deepEqual(transformed, ['Sci-Fi', 'Time Travel', 'Mystery']);
});

test('volume splitter supports chapter count, word count, ranges, markers, and trailing merge', () => {
  const chapters = [
    makeChapter(1, 'Arc I: Glass', 1200, 'press.example.org', 'Arc I'),
    makeChapter(2, 'Arc I: Mirror', 1500, 'press.example.org', 'Arc I'),
    makeChapter(3, 'Arc I: Lens', 1400, 'press.example.org', 'Arc I'),
    makeChapter(4, 'Arc II: Orbit', 1800, 'serials.example.net', 'Arc II'),
    makeChapter(5, 'Arc II: Signal', 1600, 'serials.example.net', 'Arc II'),
  ];

  const baseLimiter: VolumeLimiter = {
    mode: 'byChapters',
    maxChaptersPerVolume: 2,
    maxWordsPerVolume: 3000,
    markerPattern: 'Arc\\s+([IVX]+)',
    minTrailingChapters: 0,
    volumeTitleTemplate: '{title} — Vol {vol}',
    customRanges: [],
  };

  // Without trailing merge: 2, 2, 1
  const byCh = splitChaptersIntoVolumes(chapters, baseLimiter, 'Observatory');
  assert.equal(byCh.length, 3);
  assert.equal(byCh[2].chapters.length, 1);

  // With trailing merge (< 2): 2, 3
  const merged = splitChaptersIntoVolumes(chapters, { ...baseLimiter, minTrailingChapters: 2 }, 'Observatory');
  assert.equal(merged.length, 2);
  assert.equal(merged[1].chapters.length, 3);

  // By word count (max 3000): [1200+1500=2700], [1400], [1800], [1600] => 4 volumes
  const byWords = splitChaptersIntoVolumes(chapters, { ...baseLimiter, mode: 'byWords' }, 'Observatory');
  assert.equal(byWords.length, 4);
  assert.equal(byWords[0].wordCount, 2700);

  // By marker
  const byMarker = splitChaptersIntoVolumes(chapters, { ...baseLimiter, mode: 'byMarker', volumeTitleTemplate: '{title}: {marker}' }, 'Observatory');
  assert.equal(byMarker.length, 2);
  assert.equal(byMarker[0].title, 'Observatory: Arc I');
  assert.equal(byMarker[1].title, 'Observatory: Arc II');

  // By custom ranges
  const byRanges = splitChaptersIntoVolumes(
    chapters,
    {
      ...baseLimiter,
      mode: 'byRanges',
      customRanges: [
        { id: 'r1', label: 'Opening', startIndex: 1, endIndex: 2 },
        { id: 'r2', label: 'Rest', startIndex: 3, endIndex: null },
      ],
    },
    'Observatory'
  );
  assert.equal(byRanges.length, 2);
  assert.equal(byRanges[0].endOrder, 2);
  assert.equal(byRanges[1].endOrder, 5);
});

test('parser export/import round-trips and validates invalid payloads', () => {
  const parser = createBlankParserForSite('https://press.example.org/story/1');
  const cloned = cloneParserForSite(parser, 'https://serials.example.net/book/9');
  assert.deepEqual(cloned.hostPatterns, ['serials.example.net']);
  assert.notEqual(cloned.id, parser.id);

  const json = exportParsersToJson([parser, cloned]);
  const imported = importParsersFromJson(json);
  assert.equal(imported.error, undefined);
  assert.equal(imported.parsers.length, 2);
  assert.equal(imported.parsers[0].name, parser.name);

  const badJson = importParsersFromJson('{broken');
  assert.ok(badJson.error?.includes('Invalid JSON'));

  const badSchema = importParsersFromJson(JSON.stringify({ hello: 'world' }));
  assert.ok(badSchema.error);
});

test('epub builder generates valid EPUB 3 zip with uncompressed mimetype and complete Dublin Core metadata', async () => {
  const metadata: EpubMetadataValues = {
    title: 'The Glass Observatory',
    subtitle: 'Letters from the Outer Ring',
    authors: [{ name: 'Nora Vance', role: 'aut', fileAs: 'Vance, Nora' }],
    contributors: [{ name: 'Eliot Ward', role: 'edt' }],
    identifier: 'urn:foliovault:glass-observatory',
    language: 'en',
    description: 'An archivist traces signals across two orbiting libraries.',
    subjects: ['Mystery', 'Epistolary'],
    publishDate: '2025-02-14',
    modifiedDate: '2026-08-01T12:00:00Z',
    createdDate: '2025-01-20',
    publisher: 'Press Example',
    source: 'https://press.example.org/work/glass-observatory',
    rights: 'CC BY-NC 4.0',
    type: 'Original Work',
    format: 'application/epub+zip',
    relation: 'Companion to Mirror Index',
    coverage: '23rd Century',
    collectionName: 'Outer Ring Cycle',
    collectionType: 'series',
    collectionPosition: '1',
    genres: ['Sci-Fi', 'Literary'],
    fandoms: [],
    platforms: ['press.example.org', 'serials.example.net'],
    rating: 'General',
    status: 'Complete',
    storyNotes: 'Migrated after chapter 3.',
    custom: { 'Archive Edition': 'Annotated' },
  };

  const chapters = [makeChapter(1, 'Signals in Frost', 120)];
  const volumes = splitChaptersIntoVolumes(
    chapters,
    {
      mode: 'single',
      maxChaptersPerVolume: 10,
      maxWordsPerVolume: 50000,
      markerPattern: '',
      minTrailingChapters: 0,
      volumeTitleTemplate: '{title}',
      customRanges: [],
    },
    metadata.title
  );

  const built = await generateVolumeEpub({
    metadata,
    volume: volumes[0],
    totalVolumes: 1,
    chapters: [
      {
        id: 'ch_1',
        order: 1,
        title: 'Signals in Frost',
        url: 'https://press.example.org/work/ch-1',
        publishDate: '2025-02-14',
        html: '<p>The telescope turned toward the rim.</p><br><script>alert(1)</script><p>Silence answered.</p>',
      },
    ],
  });

  assert.equal(built.filename, 'The-Glass-Observatory.epub');
  const loaded = await JSZip.loadAsync(built.uint8Array);
  const mimetype = await loaded.file('mimetype')?.async('string');
  assert.equal(mimetype, 'application/epub+zip');

  const opf = await loaded.file('OEBPS/content.opf')?.async('string');
  assert.ok(opf);
  assert.ok(opf.includes('<dc:title id="main-title">The Glass Observatory</dc:title>'));
  assert.ok(opf.includes('property="file-as">Vance, Nora</meta>'));
  assert.ok(opf.includes('<dc:contributor id="contrib-1">Eliot Ward</dc:contributor>'));
  assert.ok(opf.includes('<dc:subject>Epistolary</dc:subject>'));
  assert.ok(opf.includes('<meta property="dcterms:modified">2026-08-01T12:00:00Z</meta>'));
  assert.ok(opf.includes('<meta property="foliovault:platform">serials.example.net</meta>'));
  assert.ok(opf.includes('<meta property="foliovault:custom-archive-edition">Annotated</meta>'));
  assert.ok(opf.includes('<meta property="belongs-to-collection" id="col-1">Outer Ring Cycle</meta>'));

  const chHtml = await loaded.file('OEBPS/chapter-001.xhtml')?.async('string');
  assert.ok(chHtml);
  assert.ok(!chHtml.includes('<script'));
  assert.ok(chHtml.includes('<br />'));

  assert.equal(escapeXml('A & B < C'), 'A &amp; B &lt; C');
  assert.equal(countWords('<p>One two <em>three</em> four.</p>'), 4);
  assert.ok(normalizeToXhtmlFragment('Line one\n\nLine two').includes('<p>Line one</p>'));
  assert.ok(buildContentOpf({ metadata, volume: volumes[0], totalVolumes: 1, chapters: [] }, []).includes('<package'));
});

test('stacked regex layers chain strictly within prior layer matches and trace counts', () => {
  const html = `
    <nav class="other"><a href="/ignore/1">Ignore</a></nav>
    <section id="toc-block">
      <a href="/ch/1">One</a>
      <a href="/ch/2">Two</a>
    </section>
    <footer><a href="/ignore/3">Footer</a></footer>
  `;

  const stacked = executeRegexLayerStack(html, [
    { expression: '<section id="toc-block">([\\s\\S]*?)</section>', regexFlags: 'is', regexGroup: 1, multiple: false },
    { expression: 'href="([^"]+)"', regexFlags: 'gi', regexGroup: 1, multiple: true },
  ]);

  assert.equal(stacked.error, undefined);
  assert.deepEqual(stacked.values, ['/ch/1', '/ch/2']);
  assert.equal(stacked.traces.length, 2);
  assert.equal(stacked.traces[0].matchCount, 1);
  assert.equal(stacked.traces[1].matchCount, 2);

  // Invalid regex reports error on the failing layer
  const bad = executeRegexLayerStack(html, [
    { expression: '<section id="toc-block">([\\s\\S]*?)</section>', regexFlags: 'is', regexGroup: 1, multiple: false },
    { expression: '[unclosed', regexFlags: 'gi', regexGroup: 1, multiple: true },
  ]);
  assert.ok(bad.error);
  assert.equal(bad.values.length, 0);
  assert.equal(bad.traces.length, 2);
  assert.ok(bad.traces[1].error);

  // Stacked chapter URL regex pipeline
  const chLinks = extractChapterLinksFromRegex(
    html,
    {
      engine: 'regex',
      expression: '<section id="toc-block">([\\s\\S]*?)</section>',
      regexFlags: 'is',
      urlGroup: 1,
      deduplicate: true,
      sortOrder: 'document',
      layers: [
        {
          id: 'l_href',
          engine: 'regex',
          expression: 'href="([^"]+)"',
          regexFlags: 'gi',
          regexGroup: 1,
          extractMode: 'text',
          multiple: true,
        },
      ],
    },
    'https://press.example.org'
  );
  assert.equal(chLinks.error, undefined);
  assert.deepEqual(
    chLinks.links.map((l) => l.url),
    ['https://press.example.org/ch/1', 'https://press.example.org/ch/2']
  );
  assert.equal(chLinks.layerTraces?.length, 2);
  assert.equal(chLinks.layerTraces?.[0].matchCount, 1);
  assert.equal(chLinks.layerTraces?.[1].matchCount, 2);
});

test('sanity rules detect captcha, login, deleted pages, HTTP codes, and stacked rules while passing clean HTML', () => {
  const defaults = createDefaultSanityRules();

  // Clean story page
  const cleanHtml = '<html><body><h1>Chapter 1</h1><p>Quiet morning in the observatory.</p></body></html>';
  assert.deepEqual(evaluateSanityRules(defaults, cleanHtml, 200), []);

  // CAPTCHA text on HTTP 200
  const captchaHtml = '<div class="cf-turnstile">Verify you are human</div>';
  const captchaIssues = evaluateSanityRules(defaults, captchaHtml, 200);
  assert.equal(captchaIssues.length, 1);
  assert.equal(captchaIssues[0].category, 'captcha');
  assert.equal(captchaIssues[0].severity, 'flag');

  // CAPTCHA status code with empty body
  const status403 = evaluateSanityRules(defaults, '', 403);
  assert.equal(status403.some((i) => i.category === 'captcha' && i.statusCode === 403), true);

  // Login wall via password input and HTTP 401
  const loginIssues = evaluateSanityRules(defaults, '<form><input type="password" /></form>', 200);
  assert.equal(loginIssues[0]?.category, 'login');
  assert.equal(loginIssues[0]?.severity, 'flag');
  const status401 = evaluateSanityRules(defaults, '<p>Unauthorized</p>', 401);
  assert.equal(status401.some((i) => i.category === 'login'), true);

  // Deleted page via body text and HTTP 404
  const deletedIssues = evaluateSanityRules(defaults, '<h1>404 Not Found</h1><p>This work has been deleted.</p>', 200);
  assert.equal(deletedIssues[0]?.category, 'deleted');
  assert.equal(deletedIssues[0]?.severity, 'error');
  const status404 = evaluateSanityRules(defaults, '', 404);
  assert.equal(status404.some((i) => i.category === 'deleted' && i.severity === 'error'), true);

  // Stacked sanity rule: only trigger if warning token sits inside #notice container
  const stackedSanity: SanityRule[] = [
    {
      id: 's_stack',
      label: 'Notice Maintenance Check',
      category: 'custom',
      severity: 'warn',
      engine: 'regex',
      expression: '<div id="notice">([\\s\\S]*?)</div>',
      regexFlags: 'is',
      regexGroup: 1,
      layers: [
        {
          id: 's_stack_l2',
          engine: 'regex',
          expression: '(scheduled maintenance)',
          regexFlags: 'i',
          regexGroup: 1,
          extractMode: 'text',
          multiple: false,
        },
      ],
      message: 'Site maintenance banner detected.',
      enabled: true,
    },
  ];
  assert.equal(
    evaluateSanityRules(stackedSanity, '<p>She wrote about scheduled maintenance in chapter 3.</p>', 200).length,
    0
  );
  assert.equal(
    evaluateSanityRules(stackedSanity, '<div id="notice">Site down for scheduled maintenance.</div>', 200).length,
    1
  );
});

test('parser export/import preserves stacked layers and sanityRules and backfills legacy bundles', () => {
  const parser = createBlankParserForSite('https://press.example.org/story/1');
  parser.chapterUrlRule.layers = [
    {
      id: 'lyr_1',
      engine: 'css',
      expression: 'li a',
      attrName: 'href',
      extractMode: 'attr',
      multiple: true,
    },
  ];
  parser.rules.push({
    id: 'r_stack',
    fieldKey: 'subjects',
    label: 'Tags',
    epubMapping: 'dc:subject',
    engine: 'css',
    expression: 'ul.tags',
    extractMode: 'innerHTML',
    multiple: false,
    layers: [
      {
        id: 'lyr_tag_li',
        engine: 'css',
        expression: 'li',
        extractMode: 'text',
        multiple: true,
      },
    ],
    priority: 10,
    transforms: [],
    enabled: true,
  });
  parser.sanityRules = [
    ...createDefaultSanityRules(),
    {
      id: 'san_custom',
      label: 'Custom Gate',
      category: 'custom',
      severity: 'warn',
      statusCodes: [418],
      engine: 'regex',
      expression: 'teapot',
      regexFlags: 'i',
      message: 'Custom gate hit.',
      enabled: true,
    },
  ];

  const json = exportParsersToJson([parser]);
  const reimported = importParsersFromJson(json);
  assert.equal(reimported.error, undefined);
  assert.equal(reimported.parsers[0].chapterUrlRule.layers?.length, 1);
  assert.equal(reimported.parsers[0].rules.find((r) => r.id === 'r_stack')?.layers?.length, 1);
  assert.equal(reimported.parsers[0].sanityRules?.length, 4);

  // Legacy parser without sanityRules receives defaults on import
  const legacyPayload = JSON.parse(json);
  delete legacyPayload.parsers[0].sanityRules;
  const legacyImported = importParsersFromJson(JSON.stringify(legacyPayload));
  assert.equal(legacyImported.error, undefined);
  assert.ok((legacyImported.parsers[0].sanityRules?.length ?? 0) >= 3);
});
