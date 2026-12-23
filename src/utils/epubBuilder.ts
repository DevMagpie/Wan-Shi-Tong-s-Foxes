import JSZip from 'jszip';
import type { ComputedVolume, EpubMetadataValues } from '../types/archiver';
import { sanitizeFilename } from './url';
import { escapeXml, formatDateOnly, formatIsoDateForEpub, normalizeToXhtmlFragment } from './xml';

export interface ResolvedChapterContent {
  id: string;
  order: number;
  title: string;
  url: string;
  publishDate?: string;
  summary?: string;
  notesBefore?: string;
  notesAfter?: string;
  html: string;
}

export interface EpubBuildOptions {
  metadata: EpubMetadataValues;
  volume: ComputedVolume;
  totalVolumes: number;
  chapters: ResolvedChapterContent[];
  includeTitlePage?: boolean;
  includeNotes?: boolean;
}

const EPUB_CSS = `body {
  font-family: Georgia, "Times New Roman", serif;
  line-height: 1.65;
  color: #18181b;
  margin: 0 auto;
  padding: 1.2em;
  max-width: 40em;
}
h1, h2, h3 {
  font-family: Georgia, serif;
  font-weight: 600;
  line-height: 1.25;
  margin: 1.2em 0 0.6em;
}
.title-page {
  margin-top: 2em;
  text-align: left;
}
.title-page .subtitle {
  color: #52525b;
  font-style: italic;
  margin-top: -0.3em;
}
.title-page .meta-table {
  margin-top: 1.8em;
  border-top: 1px solid #d4d4d8;
  padding-top: 1em;
  font-size: 0.9em;
  color: #3f3f46;
}
.title-page .meta-row {
  margin: 0.35em 0;
}
.title-page .summary {
  margin-top: 1.4em;
  padding-top: 1em;
  border-top: 1px solid #d4d4d8;
  font-style: italic;
}
.chapter-header {
  margin-bottom: 1.8em;
  border-bottom: 1px solid #e4e4e7;
  padding-bottom: 0.7em;
}
.chapter-kicker {
  font-size: 0.8em;
  color: #71717a;
  margin: 0 0 0.25em;
}
.author-note {
  background: #f4f4f5;
  padding: 0.85em 1.1em;
  margin: 1.2em 0;
  font-size: 0.92em;
  color: #27272a;
}
p {
  margin: 0 0 1em;
  text-align: left;
}
blockquote {
  margin: 1.2em 1.5em;
  color: #3f3f46;
  font-style: italic;
}
hr {
  border: 0;
  border-top: 1px solid #d4d4d8;
  width: 40%;
  margin: 2em auto;
}
img {
  max-width: 100%;
  height: auto;
}
`;

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; mime: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const mime = match[1];
  const base64 = match[2];
  if (typeof atob === 'function') {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return { bytes, mime };
  }
  const buf = Buffer.from(base64, 'base64');
  return { bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), mime };
}

function mimeToExt(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('svg')) return 'svg';
  return 'jpg';
}

export function buildContentOpf(options: EpubBuildOptions, chapterFiles: Array<{ id: string; href: string; title: string }>, coverFile?: { href: string; mime: string }): string {
  const { metadata, volume, totalVolumes } = options;
  const baseId = metadata.identifier.trim() || `urn:foliovault:${sanitizeFilename(metadata.title)}`;
  const packageId = totalVolumes > 1 ? `${baseId}:vol-${volume.index}` : baseId;
  const titleText = volume.title || metadata.title || 'Untitled Story';
  const lang = metadata.language.trim() || 'en';
  const modifiedIso = formatIsoDateForEpub(metadata.modifiedDate);

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="' + escapeXml(lang) + '">',
    '  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">',
    `    <dc:identifier id="pub-id">${escapeXml(packageId)}</dc:identifier>`,
  ];

  if (metadata.identifierScheme?.trim()) {
    lines.push(
      `    <meta refines="#pub-id" property="identifier-type">${escapeXml(metadata.identifierScheme.trim())}</meta>`
    );
  }

  lines.push(`    <dc:title id="main-title">${escapeXml(titleText)}</dc:title>`);
  lines.push('    <meta refines="#main-title" property="title-type">main</meta>');

  if (metadata.subtitle?.trim()) {
    lines.push(`    <dc:title id="sub-title">${escapeXml(metadata.subtitle.trim())}</dc:title>`);
    lines.push('    <meta refines="#sub-title" property="title-type">subtitle</meta>');
  }

  lines.push(`    <dc:language>${escapeXml(lang)}</dc:language>`);

  metadata.authors.forEach((author, idx) => {
    if (!author.name.trim()) return;
    const id = `creator-${idx + 1}`;
    lines.push(`    <dc:creator id="${id}">${escapeXml(author.name.trim())}</dc:creator>`);
    lines.push(`    <meta refines="#${id}" property="role" scheme="marc:relators">${escapeXml(author.role || 'aut')}</meta>`);
    if (author.fileAs?.trim()) {
      lines.push(`    <meta refines="#${id}" property="file-as">${escapeXml(author.fileAs.trim())}</meta>`);
    }
  });

  metadata.contributors.forEach((c, idx) => {
    if (!c.name.trim()) return;
    const id = `contrib-${idx + 1}`;
    lines.push(`    <dc:contributor id="${id}">${escapeXml(c.name.trim())}</dc:contributor>`);
    lines.push(`    <meta refines="#${id}" property="role" scheme="marc:relators">${escapeXml(c.role || 'ctb')}</meta>`);
  });

  if (metadata.description?.trim()) {
    lines.push(`    <dc:description>${escapeXml(metadata.description.trim())}</dc:description>`);
  }

  for (const subject of metadata.subjects) {
    if (!subject.trim()) continue;
    lines.push(`    <dc:subject>${escapeXml(subject.trim())}</dc:subject>`);
  }

  if (metadata.publishDate?.trim()) {
    lines.push(`    <dc:date>${escapeXml(formatDateOnly(metadata.publishDate))}</dc:date>`);
  }

  lines.push(`    <meta property="dcterms:modified">${escapeXml(modifiedIso)}</meta>`);

  if (metadata.createdDate?.trim()) {
    lines.push(`    <meta property="dcterms:created">${escapeXml(formatDateOnly(metadata.createdDate))}</meta>`);
  }

  if (metadata.publisher?.trim()) {
    lines.push(`    <dc:publisher>${escapeXml(metadata.publisher.trim())}</dc:publisher>`);
  }
  if (metadata.source?.trim()) {
    lines.push(`    <dc:source>${escapeXml(metadata.source.trim())}</dc:source>`);
  }
  if (metadata.rights?.trim()) {
    lines.push(`    <dc:rights>${escapeXml(metadata.rights.trim())}</dc:rights>`);
  }
  if (metadata.type?.trim()) {
    lines.push(`    <dc:type>${escapeXml(metadata.type.trim())}</dc:type>`);
  }
  lines.push(`    <dc:format>${escapeXml(metadata.format?.trim() || 'application/epub+zip')}</dc:format>`);
  if (metadata.relation?.trim()) {
    lines.push(`    <dc:relation>${escapeXml(metadata.relation.trim())}</dc:relation>`);
  }
  if (metadata.coverage?.trim()) {
    lines.push(`    <dc:coverage>${escapeXml(metadata.coverage.trim())}</dc:coverage>`);
  }

  // EPUB 3 collection / series metadata
  const collectionTitle =
    metadata.collectionName?.trim() || (totalVolumes > 1 ? metadata.title.trim() : '');
  if (collectionTitle) {
    lines.push(`    <meta property="belongs-to-collection" id="col-1">${escapeXml(collectionTitle)}</meta>`);
    lines.push(`    <meta refines="#col-1" property="collection-type">${escapeXml(metadata.collectionType || 'series')}</meta>`);
    const pos = totalVolumes > 1 ? String(volume.index) : metadata.collectionPosition?.trim();
    if (pos) {
      lines.push(`    <meta refines="#col-1" property="group-position">${escapeXml(pos)}</meta>`);
    }
  }

  // Extended domain metadata properties
  for (const genre of metadata.genres) {
    if (genre.trim()) lines.push(`    <meta property="foliovault:genre">${escapeXml(genre.trim())}</meta>`);
  }
  for (const fandom of metadata.fandoms) {
    if (fandom.trim()) lines.push(`    <meta property="foliovault:fandom">${escapeXml(fandom.trim())}</meta>`);
  }
  for (const platform of metadata.platforms) {
    if (platform.trim()) lines.push(`    <meta property="foliovault:platform">${escapeXml(platform.trim())}</meta>`);
  }
  if (metadata.rating?.trim()) {
    lines.push(`    <meta property="foliovault:rating">${escapeXml(metadata.rating.trim())}</meta>`);
  }
  if (metadata.status?.trim()) {
    lines.push(`    <meta property="foliovault:status">${escapeXml(metadata.status.trim())}</meta>`);
  }
  if (metadata.storyNotes?.trim()) {
    lines.push(`    <meta property="foliovault:story-notes">${escapeXml(metadata.storyNotes.trim())}</meta>`);
  }

  for (const [key, val] of Object.entries(metadata.custom || {})) {
    const cleanKey = key.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();
    if (cleanKey && val.trim()) {
      lines.push(`    <meta property="foliovault:custom-${escapeXml(cleanKey)}">${escapeXml(val.trim())}</meta>`);
    }
  }

  if (coverFile) {
    lines.push('    <meta name="cover" content="cover-image" />');
  }

  lines.push('  </metadata>');
  lines.push('  <manifest>');
  lines.push('    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />');
  lines.push('    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />');
  lines.push('    <item id="style" href="style.css" media-type="text/css" />');
  if (coverFile) {
    lines.push(`    <item id="cover-image" href="${escapeXml(coverFile.href)}" media-type="${escapeXml(coverFile.mime)}" properties="cover-image" />`);
  }
  if (options.includeTitlePage !== false) {
    lines.push('    <item id="title-page" href="title.xhtml" media-type="application/xhtml+xml" />');
  }
  for (const ch of chapterFiles) {
    lines.push(`    <item id="${escapeXml(ch.id)}" href="${escapeXml(ch.href)}" media-type="application/xhtml+xml" />`);
  }
  lines.push('  </manifest>');
  lines.push('  <spine toc="ncx">');
  if (options.includeTitlePage !== false) {
    lines.push('    <itemref idref="title-page" />');
  }
  for (const ch of chapterFiles) {
    lines.push(`    <itemref idref="${escapeXml(ch.id)}" />`);
  }
  lines.push('  </spine>');
  lines.push('</package>');
  return lines.join('\n');
}

function buildTitlePageXhtml(options: EpubBuildOptions): string {
  const { metadata, volume, totalVolumes } = options;
  const titleText = volume.title || metadata.title || 'Untitled Story';
  const authorLine = metadata.authors.map((a) => a.name).filter(Boolean).join(', ');
  const metaRows: Array<[string, string]> = [];
  if (metadata.fandoms.length) metaRows.push(['Fandom', metadata.fandoms.join(', ')]);
  if (metadata.genres.length) metaRows.push(['Genre', metadata.genres.join(', ')]);
  if (metadata.platforms.length) metaRows.push(['Platform', metadata.platforms.join(', ')]);
  if (metadata.rating) metaRows.push(['Rating', metadata.rating]);
  if (metadata.status) metaRows.push(['Status', metadata.status]);
  if (metadata.publishDate) metaRows.push(['Published', formatDateOnly(metadata.publishDate)]);
  if (metadata.modifiedDate) metaRows.push(['Updated', formatDateOnly(metadata.modifiedDate)]);
  if (metadata.subjects.length) metaRows.push(['Tags', metadata.subjects.join(', ')]);
  if (totalVolumes > 1) {
    metaRows.push(['Volume', `${volume.index} of ${totalVolumes} (Chapters ${volume.startOrder}–${volume.endOrder})`]);
  }
  if (metadata.source) metaRows.push(['Source', metadata.source]);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(metadata.language || 'en')}">`,
    '<head>',
    '  <meta charset="utf-8" />',
    `  <title>${escapeXml(titleText)}</title>`,
    '  <link rel="stylesheet" type="text/css" href="style.css" />',
    '</head>',
    '<body>',
    '  <section class="title-page">',
    `    <h1>${escapeXml(titleText)}</h1>`,
    metadata.subtitle?.trim() ? `    <p class="subtitle">${escapeXml(metadata.subtitle.trim())}</p>` : '',
    authorLine ? `    <p><strong>${escapeXml(authorLine)}</strong></p>` : '',
    metadata.description?.trim() ? `    <div class="summary"><p>${escapeXml(metadata.description.trim())}</p></div>` : '',
    '    <div class="meta-table">',
    ...metaRows.map(([k, v]) => `      <p class="meta-row"><strong>${escapeXml(k)}:</strong> ${escapeXml(v)}</p>`),
    metadata.storyNotes?.trim() ? `      <p class="meta-row"><strong>Notes:</strong> ${escapeXml(metadata.storyNotes.trim())}</p>` : '',
    '    </div>',
    '  </section>',
    '</body>',
    '</html>',
  ].filter(Boolean).join('\n');
}

function buildNavXhtml(titleText: string, language: string, chapterFiles: Array<{ id: string; href: string; title: string }>, includeTitlePage: boolean): string {
  const items = [
    ...(includeTitlePage ? ['      <li><a href="title.xhtml">Title Page</a></li>'] : []),
    ...chapterFiles.map((ch) => `      <li><a href="${escapeXml(ch.href)}">${escapeXml(ch.title)}</a></li>`),
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${escapeXml(language || 'en')}">`,
    '<head>',
    '  <meta charset="utf-8" />',
    `  <title>${escapeXml(titleText)} — Contents</title>`,
    '  <link rel="stylesheet" type="text/css" href="style.css" />',
    '</head>',
    '<body>',
    '  <nav epub:type="toc" id="toc">',
    '    <h1>Table of Contents</h1>',
    '    <ol>',
    ...items,
    '    </ol>',
    '  </nav>',
    '</body>',
    '</html>',
  ].join('\n');
}

function buildTocNcx(uid: string, titleText: string, chapterFiles: Array<{ id: string; href: string; title: string }>, includeTitlePage: boolean): string {
  let playOrder = 1;
  const points: string[] = [];
  if (includeTitlePage) {
    points.push(
      `    <navPoint id="np-title" playOrder="${playOrder++}"><navLabel><text>Title Page</text></navLabel><content src="title.xhtml" /></navPoint>`
    );
  }
  for (const ch of chapterFiles) {
    points.push(
      `    <navPoint id="np-${escapeXml(ch.id)}" playOrder="${playOrder++}"><navLabel><text>${escapeXml(ch.title)}</text></navLabel><content src="${escapeXml(ch.href)}" /></navPoint>`
    );
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">',
    '  <head>',
    `    <meta name="dtb:uid" content="${escapeXml(uid)}" />`,
    '    <meta name="dtb:depth" content="1" />',
    '    <meta name="dtb:totalPageCount" content="0" />',
    '    <meta name="dtb:maxPageNumber" content="0" />',
    '  </head>',
    `  <docTitle><text>${escapeXml(titleText)}</text></docTitle>`,
    '  <navMap>',
    ...points,
    '  </navMap>',
    '</ncx>',
  ].join('\n');
}

function buildChapterXhtml(chapter: ResolvedChapterContent, language: string, includeNotes: boolean): string {
  const safeBody = normalizeToXhtmlFragment(chapter.html);
  const metaBits = [
    chapter.publishDate ? formatDateOnly(chapter.publishDate) : '',
    chapter.url ? chapter.url : '',
  ].filter(Boolean);

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE html>',
    `<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(language || 'en')}">`,
    '<head>',
    '  <meta charset="utf-8" />',
    `  <title>${escapeXml(chapter.title)}</title>`,
    '  <link rel="stylesheet" type="text/css" href="style.css" />',
    '</head>',
    '<body>',
    '  <section>',
    '    <header class="chapter-header">',
    `      <p class="chapter-kicker">Chapter ${chapter.order}</p>`,
    `      <h1>${escapeXml(chapter.title)}</h1>`,
    metaBits.length > 0 ? `      <p class="chapter-kicker">${escapeXml(metaBits[0])}</p>` : '',
    '    </header>',
    includeNotes && chapter.summary?.trim()
      ? `    <aside class="author-note"><strong>Summary:</strong> ${escapeXml(chapter.summary.trim())}</aside>`
      : '',
    includeNotes && chapter.notesBefore?.trim()
      ? `    <aside class="author-note"><strong>Author Note:</strong> ${escapeXml(chapter.notesBefore.trim())}</aside>`
      : '',
    `    ${safeBody}`,
    includeNotes && chapter.notesAfter?.trim()
      ? `    <aside class="author-note"><strong>End Note:</strong> ${escapeXml(chapter.notesAfter.trim())}</aside>`
      : '',
    '  </section>',
    '</body>',
    '</html>',
  ].filter(Boolean).join('\n');
}

export async function generateVolumeEpub(options: EpubBuildOptions): Promise<{ filename: string; blob: Blob; uint8Array: Uint8Array }> {
  const zip = new JSZip();

  // EPUB spec requires `mimetype` as the FIRST uncompressed entry.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  zip.file(
    'META-INF/container.xml',
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
      '  <rootfiles>',
      '    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />',
      '  </rootfiles>',
      '</container>',
    ].join('\n')
  );

  const oebps = zip.folder('OEBPS')!;
  oebps.file('style.css', EPUB_CSS);

  let coverFile: { href: string; mime: string } | undefined;
  if (options.metadata.coverDataUrl) {
    const decoded = decodeDataUrl(options.metadata.coverDataUrl);
    if (decoded) {
      const ext = mimeToExt(decoded.mime);
      const href = `cover.${ext}`;
      oebps.file(href, decoded.bytes);
      coverFile = { href, mime: decoded.mime };
    }
  }

  const includeTitlePage = options.includeTitlePage !== false;
  const includeNotes = options.includeNotes !== false;
  const chapterFiles = options.chapters.map((ch, idx) => ({
    id: `ch-${String(idx + 1).padStart(3, '0')}`,
    href: `chapter-${String(idx + 1).padStart(3, '0')}.xhtml`,
    title: ch.title || `Chapter ${ch.order}`,
  }));

  const titleText = options.volume.title || options.metadata.title || 'Untitled Story';
  const baseId = options.metadata.identifier.trim() || `urn:foliovault:${sanitizeFilename(options.metadata.title)}`;
  const packageId = options.totalVolumes > 1 ? `${baseId}:vol-${options.volume.index}` : baseId;

  if (includeTitlePage) {
    oebps.file('title.xhtml', buildTitlePageXhtml(options));
  }
  oebps.file('nav.xhtml', buildNavXhtml(titleText, options.metadata.language || 'en', chapterFiles, includeTitlePage));
  oebps.file('toc.ncx', buildTocNcx(packageId, titleText, chapterFiles, includeTitlePage));
  oebps.file('content.opf', buildContentOpf(options, chapterFiles, coverFile));

  options.chapters.forEach((ch, idx) => {
    oebps.file(chapterFiles[idx].href, buildChapterXhtml(ch, options.metadata.language || 'en', includeNotes));
  });

  const uint8Array = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const copy = new Uint8Array(uint8Array.byteLength);
  copy.set(uint8Array);
  const blob = new Blob([copy.buffer], { type: 'application/epub+zip' });
  const volSuffix = options.totalVolumes > 1 ? `-vol-${String(options.volume.index).padStart(2, '0')}` : '';
  const filename = `${sanitizeFilename(options.metadata.title || 'story')}${volSuffix}.epub`;

  return { filename, blob, uint8Array };
}

export async function bundleVolumesZip(
  storyTitle: string,
  epubs: Array<{ filename: string; uint8Array: Uint8Array }>
): Promise<{ filename: string; blob: Blob }> {
  const zip = new JSZip();
  for (const item of epubs) {
    zip.file(item.filename, item.uint8Array, { compression: 'STORE' });
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  return {
    filename: `${sanitizeFilename(storyTitle || 'story')}-all-volumes.zip`,
    blob,
  };
}

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
