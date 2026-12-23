import type { CachedPage, SiteParser, StoryProfile } from '../types/archiver';
import { createDefaultSanityRules } from './sanityDefaults';

export const SEED_PARSERS: SiteParser[] = [
  {
    id: 'psr_press_archive',
    name: 'Press Archive (Semantic HTML)',
    description: 'Standard CSS/XPath parser for clean multi-chapter fiction archives with semantic <article> markup and structured metadata headers.',
    version: '1.2.0',
    author: "Wan Shi Tong's Foxes",
    hostPatterns: ['press.example.org'],
    exampleStoryUrl: 'https://press.example.org/works/glass-observatory',
    defaultSingleChapter: false,
    verifySelector: '.story-header, .chapter-prose',
    verifyExpectedText: '',
    globalContentRemoveSelectors: ['script', 'style', '.share-bar', '.ad-slot', '.nav-footer'],
    sanityRules: createDefaultSanityRules(),
    chapterUrlRule: {
      engine: 'css',
      expression: 'main ol.toc-list',
      attrName: 'href',
      deduplicate: true,
      sortOrder: 'document',
      layers: [
        {
          id: 'lyr_toc_links',
          engine: 'css',
          expression: 'li a',
          attrName: 'href',
          extractMode: 'attr',
          multiple: true,
        },
      ],
      nextPageEngine: 'css',
      nextPageExpression: 'a[rel="next"]',
      nextPageAttr: 'href',
    },
    rules: [
      {
        id: 'r_title',
        fieldKey: 'title',
        label: 'Story Title',
        epubMapping: 'dc:title',
        engine: 'css',
        expression: 'h1.work-title',
        extractMode: 'text',
        multiple: false,
        priority: 10,
        transforms: [{ id: 't1', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'r_subtitle',
        fieldKey: 'subtitle',
        label: 'Subtitle',
        epubMapping: 'dc:title#subtitle',
        engine: 'css',
        expression: 'p.work-subtitle',
        extractMode: 'text',
        multiple: false,
        priority: 15,
        transforms: [{ id: 't1b', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'r_authors',
        fieldKey: 'authors',
        label: 'Author(s)',
        epubMapping: 'dc:creator',
        engine: 'css',
        expression: '.work-authors a[rel="author"]',
        extractMode: 'text',
        multiple: true,
        priority: 20,
        transforms: [{ id: 't2', type: 'collapseWhitespace' }, { id: 't3', type: 'unique' }],
        enabled: true,
      },
      {
        id: 'r_desc',
        fieldKey: 'description',
        label: 'Summary / Synopsis',
        epubMapping: 'dc:description',
        engine: 'css',
        expression: 'div.work-summary',
        extractMode: 'text',
        multiple: false,
        priority: 25,
        transforms: [{ id: 't4', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'r_tags',
        fieldKey: 'subjects',
        label: 'Tags',
        epubMapping: 'dc:subject',
        engine: 'css',
        expression: 'ul.tag-list li',
        extractMode: 'text',
        multiple: true,
        priority: 30,
        transforms: [{ id: 't5', type: 'collapseWhitespace' }, { id: 't6', type: 'unique' }],
        enabled: true,
      },
      {
        id: 'r_genres',
        fieldKey: 'genres',
        label: 'Genre(s)',
        epubMapping: 'meta:genre',
        engine: 'xpath',
        expression: '//dd[@data-meta="genres"]/text()',
        extractMode: 'text',
        multiple: false,
        priority: 35,
        transforms: [{ id: 't7', type: 'splitDelimiter', value: ',' }, { id: 't8', type: 'unique' }],
        enabled: true,
      },
      {
        id: 'r_pub',
        fieldKey: 'publishDate',
        label: 'Publish Date',
        epubMapping: 'dc:date',
        engine: 'css',
        expression: 'time.published-at',
        extractMode: 'attr',
        attrName: 'datetime',
        multiple: false,
        priority: 40,
        transforms: [{ id: 't9', type: 'normalizeDate' }],
        enabled: true,
      },
      {
        id: 'r_upd',
        fieldKey: 'modifiedDate',
        label: 'Update / Modified Date',
        epubMapping: 'dcterms:modified',
        engine: 'css',
        expression: 'time.updated-at',
        extractMode: 'attr',
        attrName: 'datetime',
        multiple: false,
        priority: 45,
        transforms: [{ id: 't10', type: 'normalizeDate' }],
        enabled: true,
      },
      {
        id: 'r_platform',
        fieldKey: 'platforms',
        label: 'Platform(s)',
        epubMapping: 'meta:platform',
        engine: 'css',
        expression: 'meta[name="generator"]',
        extractMode: 'attr',
        attrName: 'content',
        multiple: false,
        priority: 50,
        fallbackValue: 'Press Archive',
        transforms: [{ id: 't11', type: 'trim' }],
        enabled: true,
      },
      {
        id: 'r_rating',
        fieldKey: 'rating',
        label: 'Rating',
        epubMapping: 'meta:rating',
        engine: 'xpath',
        expression: '//dd[@data-meta="rating"]',
        extractMode: 'text',
        multiple: false,
        priority: 55,
        transforms: [{ id: 't12', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'r_ch_title',
        fieldKey: 'chapterTitle',
        label: 'Chapter Title',
        epubMapping: 'chapter:title',
        engine: 'css',
        expression: 'h2.chapter-heading',
        extractMode: 'text',
        multiple: false,
        priority: 60,
        transforms: [{ id: 't13', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'r_ch_note_before',
        fieldKey: 'chapterNotesBefore',
        label: 'Author Note (Start)',
        epubMapping: 'chapter:notes-before',
        engine: 'css',
        expression: 'aside.note-before',
        extractMode: 'text',
        multiple: false,
        priority: 65,
        transforms: [{ id: 't14', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'r_ch_content',
        fieldKey: 'chapterContent',
        label: 'Story / Chapter Content',
        epubMapping: 'chapter:content',
        engine: 'css',
        expression: 'div.chapter-prose',
        extractMode: 'innerHTML',
        multiple: false,
        priority: 70,
        removeSelectors: ['.share-bar', '.ad-slot'],
        transforms: [],
        enabled: true,
      },
      {
        id: 'r_marker',
        fieldKey: 'volumeMarker',
        label: 'Arc / Volume Marker',
        epubMapping: 'chapter:volume-marker',
        engine: 'css',
        expression: 'span.arc-label',
        extractMode: 'text',
        multiple: false,
        priority: 75,
        transforms: [{ id: 't15', type: 'collapseWhitespace' }],
        enabled: true,
      },
    ],
    createdAt: '2026-01-10T09:00:00Z',
    updatedAt: '2026-10-14T15:30:00Z',
  },
  {
    id: 'psr_serials_net',
    name: 'Serials Network (Post-Migration)',
    description: 'Parser tailored for migrated chapters hosted on serials.example.net with XPath metadata and embedded chapter body.',
    version: '1.0.4',
    author: "Wan Shi Tong's Foxes",
    hostPatterns: ['serials.example.net'],
    exampleStoryUrl: 'https://serials.example.net/series/glass-observatory/ch-4',
    defaultSingleChapter: false,
    verifySelector: '#episode-body',
    globalContentRemoveSelectors: ['script', '.promo-box', '.support-banner', 'nav'],
    sanityRules: createDefaultSanityRules(),
    chapterUrlRule: {
      engine: 'css',
      expression: 'script[type="application/json"]',
      attrName: 'href',
      regexFlags: 'gi',
      urlGroup: 1,
      titleGroup: 2,
      deduplicate: true,
      sortOrder: 'numeric-url',
      layers: [
        {
          id: 'lyr_serials_json_rx',
          engine: 'regex',
          expression: '"href"\\s*:\\s*"([^"]+)"',
          regexFlags: 'gi',
          regexGroup: 1,
          extractMode: 'text',
          multiple: true,
        },
      ],
      nextPageEngine: 'css',
      nextPageExpression: 'a.btn-next-episode',
      nextPageAttr: 'href',
    },
    rules: [
      {
        id: 'sr_title',
        fieldKey: 'title',
        label: 'Story Title',
        epubMapping: 'dc:title',
        engine: 'css',
        expression: 'a.series-crumb',
        extractMode: 'text',
        multiple: false,
        priority: 10,
        transforms: [{ id: 'st1', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'sr_authors',
        fieldKey: 'authors',
        label: 'Author(s)',
        epubMapping: 'dc:creator',
        engine: 'css',
        expression: 'span.creator-name',
        extractMode: 'text',
        multiple: true,
        priority: 20,
        transforms: [{ id: 'st2', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'sr_ch_title',
        fieldKey: 'chapterTitle',
        label: 'Chapter Title',
        epubMapping: 'chapter:title',
        engine: 'css',
        expression: 'h1.episode-title',
        extractMode: 'text',
        multiple: false,
        priority: 30,
        transforms: [{ id: 'st3', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'sr_ch_date',
        fieldKey: 'chapterPublishDate',
        label: 'Chapter Publish Date',
        epubMapping: 'chapter:date',
        engine: 'css',
        expression: 'time.episode-date',
        extractMode: 'attr',
        attrName: 'datetime',
        multiple: false,
        priority: 35,
        transforms: [{ id: 'st4', type: 'normalizeDate' }],
        enabled: true,
      },
      {
        id: 'sr_platform',
        fieldKey: 'platforms',
        label: 'Platform(s)',
        epubMapping: 'meta:platform',
        engine: 'regex',
        extractMode: 'text',
        expression: '"platform"\\s*:\\s*"([^"]+)"',
        regexFlags: 'i',
        regexGroup: 1,
        multiple: false,
        priority: 40,
        fallbackValue: 'Serials Network',
        transforms: [{ id: 'st5', type: 'trim' }],
        enabled: true,
      },
      {
        id: 'sr_marker',
        fieldKey: 'volumeMarker',
        label: 'Arc / Volume Marker',
        epubMapping: 'chapter:volume-marker',
        engine: 'css',
        expression: '.episode-arc',
        extractMode: 'text',
        multiple: false,
        priority: 45,
        transforms: [{ id: 'st6', type: 'collapseWhitespace' }],
        enabled: true,
      },
      {
        id: 'sr_ch_content',
        fieldKey: 'chapterContent',
        label: 'Story / Chapter Content',
        epubMapping: 'chapter:content',
        engine: 'css',
        expression: '#episode-body',
        extractMode: 'innerHTML',
        multiple: false,
        priority: 50,
        removeSelectors: ['.promo-box', '.support-banner'],
        transforms: [],
        enabled: true,
      },
    ],
    createdAt: '2026-04-02T11:20:00Z',
    updatedAt: '2026-11-01T18:10:00Z',
  },
  {
    id: 'psr_oneshot_regex',
    name: 'Zine Index (RegEx + Single-Chapter)',
    description: 'Extracts unstructured inline metadata and chapter lists from JSON script blocks or raw HTML comments.',
    version: '1.0.0',
    author: "Wan Shi Tong's Foxes",
    hostPatterns: ['zine.example.io'],
    exampleStoryUrl: 'https://zine.example.io/issues/lantern-harbor',
    defaultSingleChapter: true,
    verifySelector: 'main',
    globalContentRemoveSelectors: ['script', 'style'],
    sanityRules: createDefaultSanityRules(),
    chapterUrlRule: {
      engine: 'regex',
      expression: 'ENTRY:\\s*(https?://[^\\s|]+)\\s*\\|\\s*([^\\n<]+)',
      regexFlags: 'gi',
      urlGroup: 1,
      titleGroup: 2,
      deduplicate: true,
      sortOrder: 'document',
    },
    rules: [
      {
        id: 'zr_title',
        fieldKey: 'title',
        label: 'Story Title',
        epubMapping: 'dc:title',
        engine: 'regex',
        extractMode: 'text',
        expression: 'data-story-title="([^"]+)"',
        regexFlags: 'i',
        regexGroup: 1,
        multiple: false,
        priority: 10,
        transforms: [{ id: 'zt1', type: 'trim' }],
        enabled: true,
      },
      {
        id: 'zr_author',
        fieldKey: 'authors',
        label: 'Author(s)',
        epubMapping: 'dc:creator',
        engine: 'regex',
        extractMode: 'text',
        expression: 'BYLINE:\\s*([^<\\n]+)',
        regexFlags: 'i',
        regexGroup: 1,
        multiple: false,
        priority: 20,
        transforms: [{ id: 'zt2', type: 'splitDelimiter', value: '&' }, { id: 'zt3', type: 'trim' }],
        enabled: true,
      },
      {
        id: 'zr_tags',
        fieldKey: 'subjects',
        label: 'Tags',
        epubMapping: 'dc:subject',
        engine: 'regex',
        extractMode: 'text',
        expression: 'TAGS:\\s*([^<\\n]+)',
        regexFlags: 'i',
        regexGroup: 1,
        multiple: false,
        priority: 30,
        transforms: [{ id: 'zt4', type: 'splitDelimiter', value: ',' }, { id: 'zt5', type: 'unique' }],
        enabled: true,
      },
      {
        id: 'zr_content',
        fieldKey: 'chapterContent',
        label: 'Story / Chapter Content',
        epubMapping: 'chapter:content',
        engine: 'css',
        expression: 'article.oneshot-body',
        extractMode: 'innerHTML',
        multiple: false,
        priority: 40,
        transforms: [],
        enabled: true,
      },
    ],
    createdAt: '2026-06-15T10:00:00Z',
    updatedAt: '2026-09-20T08:45:00Z',
  },
];

const tocHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="generator" content="Press Archive" />
  <title>The Glass Observatory — Table of Contents</title>
</head>
<body>
  <header class="story-header">
    <h1 class="work-title">The Glass Observatory</h1>
    <p class="work-subtitle">Letters from the Outer Ring</p>
    <p class="work-authors">By <a rel="author" href="/u/nora-vance">Nora Vance</a></p>
    <div class="work-summary">When a decommissioned orbital library begins transmitting pages from books that were never written, archivist Mara Lind follows the signal across two rival stations before the winter blackout seals both vaults forever.</div>
    <dl>
      <dt>Genres</dt><dd data-meta="genres">Science Fiction, Mystery, Epistolary</dd>
      <dt>Rating</dt><dd data-meta="rating">General Audiences</dd>
      <dt>Published</dt><dd><time class="published-at" datetime="2025-02-14">Feb 14, 2025</time></dd>
      <dt>Updated</dt><dd><time class="updated-at" datetime="2026-08-22T14:30:00Z">Aug 22, 2026</time></dd>
    </dl>
    <ul class="tag-list">
      <li>Orbital Libraries</li>
      <li>Found Manuscripts</li>
      <li>Slow Burn Mystery</li>
      <li>Archival Fiction</li>
    </ul>
  </header>
  <main>
    <ol class="toc-list">
      <li><a href="https://press.example.org/works/glass-observatory/ch-1">Chapter 1: Brass Meridians</a></li>
      <li><a href="https://press.example.org/works/glass-observatory/ch-2">Chapter 2: The Uncatalogued Folio</a></li>
      <li><a href="https://press.example.org/works/glass-observatory/ch-3">Chapter 3: Frost on the Prism</a></li>
      <li><a href="https://serials.example.net/series/glass-observatory/ch-4">Chapter 4: Second Frequency (Site Migration)</a></li>
      <li><a href="https://serials.example.net/series/glass-observatory/ch-5">Chapter 5: Ledger of Mirrors</a></li>
      <li><a href="https://serials.example.net/series/glass-observatory/ch-6">Chapter 6: Winter Signal</a></li>
    </ol>
  </main>
</body>
</html>`;

const ch1Html = `<!doctype html>
<html>
<head><meta name="generator" content="Press Archive" /><title>Chapter 1: Brass Meridians</title></head>
<body>
  <article>
    <span class="arc-label">Volume I: Meridian Station</span>
    <h2 class="chapter-heading">Chapter 1: Brass Meridians</h2>
    <aside class="note-before">Thanks for picking up this serial. Chapters 1–3 were originally posted here before the migration to Serials Network.</aside>
    <div class="chapter-prose">
      <div class="ad-slot">Sponsored Notice — Remove on Export</div>
      <p>Every morning at zero-six hundred, Mara Lind calibrated the north heliostat before the radiator louvers began to click awake. Inside the Glass Observatory, silence had weight and temperature: a dry cedar smell borrowed from crated bindings, cooled by the thin skin of aluminum between the reading deck and the dark belt of debris beyond Mars.</p>
      <p>The transmission arrived inside the weather telemetry buffer, disguised as three hundred lines of barometric drift. When she ran the checksum through the catalog terminal, the machine rejected it as prose.</p>
      <blockquote>“Do not file the third ledger under astronomy. The stars were drawn from memory.”</blockquote>
      <p>She copied the string onto a fresh index card and set it beside her coffee cup. Outside the curved viewport, a tug drone blinked amber as it towed an ice canister past the lower dome. No courier ship had docked in nineteen days. No one on Meridian Station had clearance to write inside the telemetry header.</p>
      <hr />
      <p>By noon she had printed every line across seventeen sheets of narrow thermal paper. Pinned edge to edge along the oak chart table, they formed the opening pages of a diary dated twelve months after the station’s scheduled decommissioning. The ink smelled faintly of ozone. The handwriting belonged unmistakably to her former mentor, Tomas Bell, who had vanished during the dust storm relay failure three winters earlier.</p>
      <p>At the bottom of the seventeenth strip sat a single coordinate string—not a sky chart, not a dock berth, but a shelf mark buried four tiers below the reading room in the locked glass annex.</p>
      <div class="share-bar">Share this chapter</div>
    </div>
    <a rel="next" href="https://press.example.org/works/glass-observatory/ch-2">Next Chapter</a>
  </article>
</body>
</html>`;

const ch2Html = `<!doctype html>
<html>
<head><meta name="generator" content="Press Archive" /><title>Chapter 2: The Uncatalogued Folio</title></head>
<body>
  <article>
    <span class="arc-label">Volume I: Meridian Station</span>
    <h2 class="chapter-heading">Chapter 2: The Uncatalogued Folio</h2>
    <div class="chapter-prose">
      <p>The key to the glass annex had not left the curator’s safe since the referendum closed the upper museum wing. Mara carried a cold lantern down the spiral service stair, counting the rusted bolts along each landing. Below the main ring’s counterweight, gravity softened to a gentle suggestion, tugging the hem of her wool coat outward as she stepped onto the grated catwalk.</p>
      <p>Shelf four bore no brass tag at all. Between two bound volumes of orbital almanacs rested a grey linen folio tied with unbleached tape. When she lifted it free, fine frost sheared from the fore-edge and drifted upward into the lantern beam like powdered mica.</p>
      <p>Inside were forty loose plates of translucent vellum, each etched with architectural elevations of an observatory she did not recognize—twin domes linked by a cantilevered bridge, anchored directly to a crater rim bathed in flat silver light.</p>
      <p>Her pocket slate buzzed once against her ribs. A second packet had dropped into the telemetry queue: <em>Turn plate nine toward the north lamp. Do not read it aloud near the intercom.</em></p>
      <p>Mara angled the vellum between the warm glass chimney and the painted bulkhead. Tiny pinpricks along the border aligned into a sequence of frequencies, spaced in exact harmonic intervals used only by the old deep-range mirror relay.</p>
    </div>
    <a rel="next" href="https://press.example.org/works/glass-observatory/ch-3">Next Chapter</a>
  </article>
</body>
</html>`;

const ch3Html = `<!doctype html>
<html>
<head><meta name="generator" content="Press Archive" /><title>Chapter 3: Frost on the Prism</title></head>
<body>
  <article>
    <span class="arc-label">Volume I: Meridian Station</span>
    <h2 class="chapter-heading">Chapter 3: Frost on the Prism</h2>
    <div class="chapter-prose">
      <p>The mirror relay had been mothballed when tightbeam laser arrays replaced optical dishes along the outer belt. Getting power to the third deck meant pulling the red bypass pin on the auxiliary battery bank and praying the duty engineer did not check the load graph until shift change.</p>
      <p>Mara crouched behind the velvet baffle and threaded Tomas’s frequency sequence into the brass dial wheels. One after another, the counter drums settled with quiet mechanical authority. Then the prism carriage groaned awake, rotating slowly until the cold starfield above Meridian poured straight across the floor in pale violet ribbons.</p>
      <p>The receiver bell chimed twice—not a synthesized chime, but the real phosphor-bronze hammer clicking against its dome.</p>
      <p>Words began to print across the glass phosphor screen in slow, deliberate strokes: <em>Signal locked. Meridian Archive confirmed. Switching mirror route to Serials Relay for the remaining transmission.</em></p>
      <p>Across the curved viewport, a second flash answered from the rim of a distant ridge, steady as a lighthouse beam. Mara zipped the linen folio inside her satchel and climbed back toward the airlock before the corridor heaters cycled on.</p>
    </div>
  </article>
</body>
</html>`;

const ch4Html = `<!doctype html>
<html>
<head><title>Chapter 4: Second Frequency</title></head>
<body>
  <script type="application/json">{"platform": "Serials Network", "chapters": [{"href": "https://serials.example.net/series/glass-observatory/ch-4", "label": "Chapter 4: Second Frequency"}, {"href": "https://serials.example.net/series/glass-observatory/ch-5", "label": "Chapter 5: Ledger of Mirrors"}, {"href": "https://serials.example.net/series/glass-observatory/ch-6", "label": "Chapter 6: Winter Signal"}]}</script>
  <main>
    <a class="series-crumb" href="https://serials.example.net/series/glass-observatory">The Glass Observatory</a>
    <span class="creator-name">Nora Vance</span>
    <span class="episode-arc">Volume II: Mirror Relay</span>
    <h1 class="episode-title">Chapter 4: Second Frequency</h1>
    <time class="episode-date" datetime="2026-02-09">February 9, 2026</time>
    <div id="episode-body">
      <div class="promo-box">Migrated notice: Chapters 4 onward continue on Serials Network.</div>
      <p>The transfer shuttle smelled of recycled mint and hot wire insulation. For six days Mara watched the outer transit chart shrink Meridian to a pinhole while the twin domes from the vellum plate drifted closer on the approach monitor.</p>
      <p>Serials Relay had no wooden tables and no velvet curtains. Its corridors were cast basalt painted flat slate, lit by recessed strips that hummed softly whenever the thermal pumps reversed. Yet the moment the dock seal equalized, a young archivist named Eliot Ward stepped forward carrying a battered brass lantern identical to the one left behind in Mara’s locker.</p>
      <p>“You brought the uncatalogued folio,” he said quietly, without asking her name.</p>
      <p>“Tomas sent the coordinates,” Mara replied, tightening her grip on the satchel strap.</p>
      <p>Eliot smiled without looking away from the bulkhead clock. “Then we have exactly forty-eight hours before the winter blackout cuts the optical line. Come see the ledger hall.”</p>
    </div>
    <a class="btn-next-episode" href="https://serials.example.net/series/glass-observatory/ch-5">Next Episode</a>
  </main>
</body>
</html>`;

const ch5Html = `<!doctype html>
<html>
<head><title>Chapter 5: Ledger of Mirrors</title></head>
<body>
  <script type="application/json">{"platform": "Serials Network"}</script>
  <main>
    <a class="series-crumb" href="https://serials.example.net/series/glass-observatory">The Glass Observatory</a>
    <span class="creator-name">Nora Vance</span>
    <span class="episode-arc">Volume II: Mirror Relay</span>
    <h1 class="episode-title">Chapter 5: Ledger of Mirrors</h1>
    <time class="episode-date" datetime="2026-05-18">May 18, 2026</time>
    <div id="episode-body">
      <p>Three stories beneath the crater lip, the ledger hall held not books but panes of dark silvered glass suspended from overhead tracks. Each pane had been etched with a date and a complete shelf inventory, cross-referenced against messages bounced from stations that no longer appeared on the Ministry’s public registry.</p>
      <p>Eliot slid pane fourteen beneath the inspection hood. Mara recognized her own handwriting immediately—notes she had written just three weeks earlier about the dust storm relay, mirrored back beside marginal corrections in Tomas’s unmistakable block capitals.</p>
      <p>“We don’t archive books to keep them still,” Eliot said, resting one gloved hand along the brass track. “We keep them moving so a single shutdown can never erase both copies at once.”</p>
      <p>That explained the missing courier flights, the telemetry headers, the sudden migration of every working draft onto the mirror frequency. Whenever a station risked isolation, its catalog jumped across the gap to whoever still held an unobstructed sky.</p>
    </div>
    <a class="btn-next-episode" href="https://serials.example.net/series/glass-observatory/ch-6">Next Episode</a>
  </main>
</body>
</html>`;

const ch6Html = `<!doctype html>
<html>
<head><title>Chapter 6: Winter Signal</title></head>
<body>
  <script type="application/json">{"platform": "Serials Network"}</script>
  <main>
    <a class="series-crumb" href="https://serials.example.net/series/glass-observatory">The Glass Observatory</a>
    <span class="creator-name">Nora Vance</span>
    <span class="episode-arc">Volume II: Mirror Relay</span>
    <h1 class="episode-title">Chapter 6: Winter Signal</h1>
    <time class="episode-date" datetime="2026-08-22">August 22, 2026</time>
    <div id="episode-body">
      <p>On the final night before the blackout window closed, Mara climbed to the upper observation dome while snow-fine regolith ticked softly against the double-glazed collar. Below her, both stations glowed dimly across the flat silver monitor feed—two quiet lamps held steady across a vast distance.</p>
      <p>Together with Eliot she bound the six verified transcripts into one stitched volume, sealing the linen cover with wax stamped simply with the observatory’s meridian mark. Inside the flyleaf she recorded both station names, the exact date of migration, and the frequency dial settings required to reopen the channel next spring.</p>
      <p>When the shutter eased down over the north glass, the phosphor screen flared once with a clean closing acknowledgement from Tomas’s own console:</p>
      <blockquote>“Received in full. Keep the lanterns lit until equinox.”</blockquote>
      <p>Mara switched off the desk lamp, folded the key beside the bound ledger, and listened to the crater settle into its long, patient winter.</p>
    </div>
  </main>
</body>
</html>`;

const oneshotHtml = `<!doctype html>
<html>
<head><title>Lanterns at Low Tide</title></head>
<body data-story-title="Lanterns at Low Tide">
  <!--
    BYLINE: Claire Okafor
    TAGS: Coastal, Short Fiction, Quiet Fantasy, One-Shot
    ENTRY: https://zine.example.io/issues/lantern-harbor | Lanterns at Low Tide
  -->
  <main>
    <article class="oneshot-body">
      <p>At the third bell after sunset, the harbormaster’s daughter walked the basalt breakwater carrying four paper lanterns wrapped in beeswax. Below her boots, the retreating tide uncovered rows of green glass buoys left behind by ships that had docked before her grandfather learned to read a compass.</p>
      <p>She set the first lantern in the hollow beside the north bollard. A gull shifted along the wet ledge, ruffling salt from its wing, and watched the warm orange square reflect twice in the still harbor basin.</p>
      <p>The old fishermen claimed the lanterns kept stray voices from mistaking the channel rocks for the quay. She preferred a simpler reason: anyone rowing home through autumn fog deserved to see where the warm kitchens began before the bell stopped ringing.</p>
      <p>By midnight the tide turned silver against the pier pilings, lifting every paper flame slightly upward as the boats slid quietly home along the marked water.</p>
    </article>
  </main>
</body>
</html>`;

export const SEED_CACHED_PAGES: CachedPage[] = [
  {
    id: 'cache_toc_observatory',
    profileId: 'prof_glass_observatory',
    url: 'https://press.example.org/works/glass-observatory',
    host: 'press.example.org',
    title: 'The Glass Observatory — Table of Contents',
    role: 'toc',
    statusCode: 200,
    html: tocHtml,
    byteSize: tocHtml.length,
    cachedAt: '2026-10-14T15:35:00Z',
    notes: 'Original TOC listing chapters 1–3 on press.example.org and chapters 4–6 migrated to serials.example.net.',
  },
  {
    id: 'cache_ch1',
    profileId: 'prof_glass_observatory',
    url: 'https://press.example.org/works/glass-observatory/ch-1',
    host: 'press.example.org',
    title: 'Chapter 1: Brass Meridians',
    role: 'chapter',
    statusCode: 200,
    html: ch1Html,
    byteSize: ch1Html.length,
    cachedAt: '2026-10-14T15:36:00Z',
  },
  {
    id: 'cache_ch2',
    profileId: 'prof_glass_observatory',
    url: 'https://press.example.org/works/glass-observatory/ch-2',
    host: 'press.example.org',
    title: 'Chapter 2: The Uncatalogued Folio',
    role: 'chapter',
    statusCode: 200,
    html: ch2Html,
    byteSize: ch2Html.length,
    cachedAt: '2026-10-14T15:37:00Z',
  },
  {
    id: 'cache_ch3',
    profileId: 'prof_glass_observatory',
    url: 'https://press.example.org/works/glass-observatory/ch-3',
    host: 'press.example.org',
    title: 'Chapter 3: Frost on the Prism',
    role: 'chapter',
    statusCode: 200,
    html: ch3Html,
    byteSize: ch3Html.length,
    cachedAt: '2026-10-14T15:38:00Z',
  },
  {
    id: 'cache_ch4',
    profileId: 'prof_glass_observatory',
    url: 'https://serials.example.net/series/glass-observatory/ch-4',
    host: 'serials.example.net',
    title: 'Chapter 4: Second Frequency',
    role: 'chapter',
    statusCode: 200,
    html: ch4Html,
    byteSize: ch4Html.length,
    cachedAt: '2026-11-01T18:15:00Z',
    notes: 'Migrated host chapter containing JSON chapter index for regex URL extraction testing.',
  },
  {
    id: 'cache_ch5',
    profileId: 'prof_glass_observatory',
    url: 'https://serials.example.net/series/glass-observatory/ch-5',
    host: 'serials.example.net',
    title: 'Chapter 5: Ledger of Mirrors',
    role: 'chapter',
    statusCode: 200,
    html: ch5Html,
    byteSize: ch5Html.length,
    cachedAt: '2026-11-01T18:16:00Z',
  },
  {
    id: 'cache_ch6',
    profileId: 'prof_glass_observatory',
    url: 'https://serials.example.net/series/glass-observatory/ch-6',
    host: 'serials.example.net',
    title: 'Chapter 6: Winter Signal',
    role: 'chapter',
    statusCode: 200,
    html: ch6Html,
    byteSize: ch6Html.length,
    cachedAt: '2026-11-01T18:17:00Z',
  },
  {
    id: 'cache_oneshot',
    profileId: 'prof_lantern_harbor',
    url: 'https://zine.example.io/issues/lantern-harbor',
    host: 'zine.example.io',
    title: 'Lanterns at Low Tide',
    role: 'story',
    statusCode: 200,
    html: oneshotHtml,
    byteSize: oneshotHtml.length,
    cachedAt: '2026-09-20T08:50:00Z',
    notes: 'Single-chapter work using inline HTML comments for RegEx rule demonstration.',
  },
  {
    id: 'cache_sample_captcha',
    url: 'https://press.example.org/challenge/verify',
    host: 'press.example.org',
    title: 'Sample: CAPTCHA Challenge Page',
    role: 'snippet',
    statusCode: 403,
    html: '<!doctype html><html><head><title>Just a moment...</title></head><body><div class="cf-turnstile"><h1>Verify you are human</h1><p>Checking your browser before accessing the story archive.</p></div></body></html>',
    byteSize: 206,
    cachedAt: '2026-12-01T10:00:00Z',
    notes: 'Test fixture for verifying the CAPTCHA / anti-bot sanity parser rule.',
  },
  {
    id: 'cache_sample_login',
    url: 'https://serials.example.net/account/login',
    host: 'serials.example.net',
    title: 'Sample: Sign-In Required Wall',
    role: 'snippet',
    statusCode: 401,
    html: '<!doctype html><html><head><title>Sign In Required</title></head><body><main><h1>Please sign in to continue</h1><form><input type="email" name="email" /><input type="password" name="password" /><button>Sign In</button></form></main></body></html>',
    byteSize: 245,
    cachedAt: '2026-12-01T10:01:00Z',
    notes: 'Test fixture for verifying the Login Wall sanity parser rule.',
  },
  {
    id: 'cache_sample_deleted',
    url: 'https://press.example.org/works/removed-story',
    host: 'press.example.org',
    title: 'Sample: Deleted / 404 Story Page',
    role: 'snippet',
    statusCode: 404,
    html: '<!doctype html><html><head><title>404 Not Found</title></head><body><main class="error-box"><h1>404 Not Found</h1><p>This work has been deleted by the author and is no longer available.</p></main></body></html>',
    byteSize: 203,
    cachedAt: '2026-12-01T10:02:00Z',
    notes: 'Test fixture for verifying the Deleted / Missing Page sanity rule.',
  },
];

export const SEED_PROFILES: StoryProfile[] = [
  {
    id: 'prof_glass_observatory',
    name: 'The Glass Observatory',
    storyUrl: 'https://press.example.org/works/glass-observatory',
    tocUrl: 'https://press.example.org/works/glass-observatory',
    defaultParserId: 'psr_press_archive',
    singleChapter: false,
    siteParserMap: {
      'press.example.org': 'psr_press_archive',
      'serials.example.net': 'psr_serials_net',
    },
    autoFillMetadataFromParser: true,
    metadata: {
      title: 'The Glass Observatory',
      subtitle: 'Letters from the Outer Ring',
      authors: [{ name: 'Nora Vance', role: 'aut', fileAs: 'Vance, Nora' }],
      contributors: [{ name: 'Eliot Ward', role: 'edt' }],
      identifier: 'urn:foliovault:glass-observatory',
      identifierScheme: 'uuid',
      language: 'en',
      description:
        'When a decommissioned orbital library begins transmitting pages from books that were never written, archivist Mara Lind follows the signal across two rival stations before the winter blackout seals both vaults forever.',
      subjects: ['Orbital Libraries', 'Found Manuscripts', 'Slow Burn Mystery', 'Archival Fiction'],
      publishDate: '2025-02-14',
      createdDate: '2025-01-20',
      modifiedDate: '2026-08-22T14:30:00Z',
      publisher: 'Press Archive / Serials Network',
      source: 'https://press.example.org/works/glass-observatory',
      rights: 'All Rights Reserved (Personal Archive)',
      type: 'Original Work',
      format: 'application/epub+zip',
      relation: 'Mirrored on serials.example.net after Chapter 3',
      coverage: 'Outer Ring, 23rd Century',
      collectionName: 'Outer Ring Cycle',
      collectionType: 'series',
      collectionPosition: '1',
      genres: ['Science Fiction', 'Mystery', 'Epistolary'],
      fandoms: [],
      platforms: ['Press Archive', 'Serials Network'],
      rating: 'General Audiences',
      status: 'Complete',
      storyNotes: 'Chapters 1–3 archived from press.example.org; Chapters 4–6 migrated to serials.example.net.',
      custom: {
        'Archive Source': 'Multi-site sample bundle',
      },
    },
    volumeLimiter: {
      mode: 'byMarker',
      maxChaptersPerVolume: 3,
      maxWordsPerVolume: 1500,
      markerPattern: 'Volume\\s+([IVX]+[^\\n]*)',
      minTrailingChapters: 0,
      volumeTitleTemplate: '{title} — {marker}',
      customRanges: [
        { id: 'rng_1', label: 'Volume I', startIndex: 1, endIndex: 3 },
        { id: 'rng_2', label: 'Volume II', startIndex: 4, endIndex: null },
      ],
    },
    chapters: [
      {
        id: 'ch_obs_1',
        order: 1,
        title: 'Chapter 1: Brass Meridians',
        url: 'https://press.example.org/works/glass-observatory/ch-1',
        host: 'press.example.org',
        parserId: 'psr_press_archive',
        status: 'cached',
        cachedPageId: 'cache_ch1',
        wordCount: 258,
        publishDate: '2025-02-14',
        volumeMarker: 'Volume I: Meridian Station',
        included: true,
      },
      {
        id: 'ch_obs_2',
        order: 2,
        title: 'Chapter 2: The Uncatalogued Folio',
        url: 'https://press.example.org/works/glass-observatory/ch-2',
        host: 'press.example.org',
        parserId: 'psr_press_archive',
        status: 'cached',
        cachedPageId: 'cache_ch2',
        wordCount: 204,
        publishDate: '2025-06-03',
        volumeMarker: 'Volume I: Meridian Station',
        included: true,
      },
      {
        id: 'ch_obs_3',
        order: 3,
        title: 'Chapter 3: Frost on the Prism',
        url: 'https://press.example.org/works/glass-observatory/ch-3',
        host: 'press.example.org',
        parserId: 'psr_press_archive',
        status: 'cached',
        cachedPageId: 'cache_ch3',
        wordCount: 194,
        publishDate: '2025-10-19',
        volumeMarker: 'Volume I: Meridian Station',
        included: true,
      },
      {
        id: 'ch_obs_4',
        order: 4,
        title: 'Chapter 4: Second Frequency',
        url: 'https://serials.example.net/series/glass-observatory/ch-4',
        host: 'serials.example.net',
        parserId: 'psr_serials_net',
        status: 'cached',
        cachedPageId: 'cache_ch4',
        wordCount: 171,
        publishDate: '2026-02-09',
        volumeMarker: 'Volume II: Mirror Relay',
        included: true,
      },
      {
        id: 'ch_obs_5',
        order: 5,
        title: 'Chapter 5: Ledger of Mirrors',
        url: 'https://serials.example.net/series/glass-observatory/ch-5',
        host: 'serials.example.net',
        parserId: 'psr_serials_net',
        status: 'cached',
        cachedPageId: 'cache_ch5',
        wordCount: 156,
        publishDate: '2026-05-18',
        volumeMarker: 'Volume II: Mirror Relay',
        included: true,
      },
      {
        id: 'ch_obs_6',
        order: 6,
        title: 'Chapter 6: Winter Signal',
        url: 'https://serials.example.net/series/glass-observatory/ch-6',
        host: 'serials.example.net',
        parserId: 'psr_serials_net',
        status: 'cached',
        cachedPageId: 'cache_ch6',
        wordCount: 160,
        publishDate: '2026-08-22',
        volumeMarker: 'Volume II: Mirror Relay',
        included: true,
      },
    ],
    archiveHistory: [],
    createdAt: '2026-01-12T08:00:00Z',
    updatedAt: '2026-11-01T18:20:00Z',
  },
  {
    id: 'prof_lantern_harbor',
    name: 'Lanterns at Low Tide',
    storyUrl: 'https://zine.example.io/issues/lantern-harbor',
    tocUrl: 'https://zine.example.io/issues/lantern-harbor',
    defaultParserId: 'psr_oneshot_regex',
    singleChapter: true,
    siteParserMap: {
      'zine.example.io': 'psr_oneshot_regex',
    },
    autoFillMetadataFromParser: true,
    metadata: {
      title: 'Lanterns at Low Tide',
      subtitle: '',
      authors: [{ name: 'Claire Okafor', role: 'aut', fileAs: 'Okafor, Claire' }],
      contributors: [],
      identifier: 'urn:foliovault:lanterns-low-tide',
      identifierScheme: 'uuid',
      language: 'en',
      description: 'On a foggy autumn evening, the harbormaster’s daughter sets four paper lanterns along the basalt breakwater.',
      subjects: ['Coastal', 'Short Fiction', 'Quiet Fantasy', 'One-Shot'],
      publishDate: '2026-09-18',
      createdDate: '2026-09-01',
      modifiedDate: '2026-09-20T08:50:00Z',
      publisher: 'Zine Index',
      source: 'https://zine.example.io/issues/lantern-harbor',
      rights: 'CC BY-NC-ND 4.0',
      type: 'Original Work',
      format: 'application/epub+zip',
      relation: '',
      coverage: 'Autumn Harbor',
      collectionName: '',
      collectionType: 'series',
      collectionPosition: '',
      genres: ['Fantasy', 'Short Story'],
      fandoms: [],
      platforms: ['Zine Index'],
      rating: 'General Audiences',
      status: 'One-Shot',
      storyNotes: 'Single-chapter work extracted using RegEx metadata comments.',
      custom: {},
    },
    volumeLimiter: {
      mode: 'single',
      maxChaptersPerVolume: 20,
      maxWordsPerVolume: 50000,
      markerPattern: '',
      minTrailingChapters: 0,
      volumeTitleTemplate: '{title}',
      customRanges: [],
    },
    chapters: [
      {
        id: 'ch_lan_1',
        order: 1,
        title: 'Lanterns at Low Tide',
        url: 'https://zine.example.io/issues/lantern-harbor',
        host: 'zine.example.io',
        parserId: 'psr_oneshot_regex',
        status: 'cached',
        cachedPageId: 'cache_oneshot',
        wordCount: 158,
        publishDate: '2026-09-18',
        included: true,
      },
    ],
    archiveHistory: [],
    createdAt: '2026-09-20T08:45:00Z',
    updatedAt: '2026-09-20T08:55:00Z',
  },
];
