import type { ChapterEntry, ComputedVolume, VolumeLimiter } from '../types/archiver';

function applyTitleTemplate(
  template: string,
  storyTitle: string,
  volIndex: number,
  totalVols: number,
  chapters: ChapterEntry[],
  marker?: string
): string {
  const startCh = chapters[0]?.order ?? 1;
  const endCh = chapters[chapters.length - 1]?.order ?? startCh;
  if (totalVols <= 1 && !template.includes('{vol}')) {
    return storyTitle;
  }
  return template
    .replace(/\{title\}/g, storyTitle || 'Untitled Story')
    .replace(/\{vol\}/g, String(volIndex))
    .replace(/\{total\}/g, String(totalVols))
    .replace(/\{startChapter\}/g, String(startCh))
    .replace(/\{endChapter\}/g, String(endCh))
    .replace(/\{marker\}/g, marker || `Part ${volIndex}`)
    .replace(/\s+—\s*$/g, '')
    .trim();
}

function finalizeVolumes(
  groups: Array<{ chapters: ChapterEntry[]; marker?: string }>,
  storyTitle: string,
  limiter: VolumeLimiter
): ComputedVolume[] {
  const nonEmpty = groups.filter((g) => g.chapters.length > 0);
  if (nonEmpty.length === 0) return [];

  // Optional trailing remainder merge
  if (
    limiter.minTrailingChapters > 0 &&
    nonEmpty.length > 1 &&
    nonEmpty[nonEmpty.length - 1].chapters.length < limiter.minTrailingChapters
  ) {
    const tail = nonEmpty.pop()!;
    nonEmpty[nonEmpty.length - 1].chapters.push(...tail.chapters);
  }

  const total = nonEmpty.length;
  const template =
    limiter.volumeTitleTemplate.trim() ||
    (total > 1 ? '{title} — Volume {vol}' : '{title}');

  return nonEmpty.map((g, i) => {
    const wordCount = g.chapters.reduce((sum, ch) => sum + (ch.wordCount || 0), 0);
    return {
      index: i + 1,
      title:
        total === 1 && limiter.mode === 'single'
          ? storyTitle || 'Untitled Story'
          : applyTitleTemplate(template, storyTitle, i + 1, total, g.chapters, g.marker),
      marker: g.marker,
      chapters: g.chapters,
      startOrder: g.chapters[0].order,
      endOrder: g.chapters[g.chapters.length - 1].order,
      wordCount,
    };
  });
}

export function splitChaptersIntoVolumes(
  chapters: ChapterEntry[],
  limiter: VolumeLimiter,
  storyTitle: string
): ComputedVolume[] {
  const included = [...chapters]
    .filter((c) => c.included)
    .sort((a, b) => a.order - b.order);

  if (included.length === 0) return [];

  if (limiter.mode === 'single') {
    return finalizeVolumes([{ chapters: included }], storyTitle, {
      ...limiter,
      minTrailingChapters: 0,
    });
  }

  if (limiter.mode === 'byChapters') {
    const limit = Math.max(1, Math.floor(limiter.maxChaptersPerVolume || 1));
    const groups: Array<{ chapters: ChapterEntry[] }> = [];
    for (let i = 0; i < included.length; i += limit) {
      groups.push({ chapters: included.slice(i, i + limit) });
    }
    return finalizeVolumes(groups, storyTitle, limiter);
  }

  if (limiter.mode === 'byWords') {
    const limit = Math.max(100, Math.floor(limiter.maxWordsPerVolume || 50000));
    const groups: Array<{ chapters: ChapterEntry[] }> = [];
    let current: ChapterEntry[] = [];
    let runningWords = 0;

    for (const ch of included) {
      const chWords = Math.max(0, ch.wordCount || 0);
      if (current.length > 0 && runningWords + chWords > limit) {
        groups.push({ chapters: current });
        current = [];
        runningWords = 0;
      }
      current.push(ch);
      runningWords += chWords;
    }
    if (current.length > 0) groups.push({ chapters: current });
    return finalizeVolumes(groups, storyTitle, limiter);
  }

  if (limiter.mode === 'byRanges') {
    const sortedRanges = [...(limiter.customRanges ?? [])].sort(
      (a, b) => a.startIndex - b.startIndex
    );
    if (sortedRanges.length === 0) {
      return finalizeVolumes([{ chapters: included }], storyTitle, limiter);
    }
    const groups: Array<{ chapters: ChapterEntry[]; marker?: string }> = [];
    for (const r of sortedRanges) {
      const start = Math.max(1, r.startIndex);
      const end = r.endIndex === null ? Number.POSITIVE_INFINITY : Math.max(start, r.endIndex);
      const slice = included.filter((ch) => ch.order >= start && ch.order <= end);
      if (slice.length > 0) {
        groups.push({ chapters: slice, marker: r.label || `${start}-${r.endIndex ?? 'end'}` });
      }
    }
    if (groups.length === 0) {
      return finalizeVolumes([{ chapters: included }], storyTitle, limiter);
    }
    return finalizeVolumes(groups, storyTitle, { ...limiter, minTrailingChapters: 0 });
  }

  if (limiter.mode === 'byMarker') {
    let regex: RegExp | null = null;
    try {
      if (limiter.markerPattern.trim()) {
        regex = new RegExp(limiter.markerPattern.trim(), 'i');
      }
    } catch {
      regex = null;
    }
    const groups: Array<{ chapters: ChapterEntry[]; marker?: string }> = [];
    let current: ChapterEntry[] = [];
    let currentMarker = '';

    for (const ch of included) {
      const explicitMarker = (ch.volumeMarker ?? '').trim();
      let matchedMarker = '';
      if (explicitMarker) {
        matchedMarker = explicitMarker;
      } else if (regex) {
        const m = ch.title.match(regex);
        if (m) {
          matchedMarker = (m[1] || m[0] || '').trim();
        }
      }

      if (matchedMarker && current.length > 0 && matchedMarker !== currentMarker) {
        groups.push({ chapters: current, marker: currentMarker || undefined });
        current = [];
      }
      if (matchedMarker) {
        currentMarker = matchedMarker;
      }
      current.push(ch);
    }
    if (current.length > 0) {
      groups.push({ chapters: current, marker: currentMarker || undefined });
    }
    return finalizeVolumes(groups, storyTitle, limiter);
  }

  return finalizeVolumes([{ chapters: included }], storyTitle, limiter);
}
