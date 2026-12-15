import type { Heading } from './protocol.js';

export type HeadingOperation = 'rename' | 'promote' | 'demote';

export interface TextReplacement {
  from: number;
  to: number;
  insert: string;
}

const atxPattern = /^( {0,3})(#{1,6})(?:([ \t]+)(.*?))?((?:[ \t]+#+)?[ \t]*)$/u;
const setextUnderlinePattern = /^ {0,3}(?:=+|-+)[ \t]*$/u;

/**
 * Finds the heading in `current` (freshly parsed from the document text) that
 * corresponds to `target`, which may come from an outline snapshot taken before
 * the latest edit. The heading is identified by its level, its text, and its
 * ordinal among headings with the same level and text, so stale offsets or
 * offsets counted with normalized line breaks never select the wrong line.
 */
export function locateHeading(
  current: readonly Heading[],
  snapshot: readonly Heading[],
  target: Heading,
): Heading | undefined {
  const same = (a: Heading, b: Heading) => a.level === b.level && a.text === b.text;
  const snapshotIndex = snapshot.findIndex((candidate) => candidate.from === target.from && same(candidate, target));
  const ordinal = snapshotIndex < 0
    ? 0
    : snapshot.slice(0, snapshotIndex).filter((candidate) => same(candidate, target)).length;
  const matches = current.filter((candidate) => same(candidate, target));
  if (snapshotIndex < 0 && matches.length > 1) {
    // Without a snapshot position, only an exact offset match is unambiguous.
    return matches.find((candidate) => candidate.from === target.from);
  }
  return matches[ordinal];
}

/**
 * Computes the edit for renaming, promoting, or demoting the heading that
 * starts at `heading.from` in `text`. Returns `undefined` when the source at
 * that position is not a heading, so a stale command never rewrites prose.
 */
export function headingEdit(
  text: string,
  heading: Heading,
  operation: HeadingOperation,
  value?: string,
): TextReplacement | undefined {
  const lineStart = heading.from;
  const lineEnd = lineEndAt(text, lineStart);
  const line = text.slice(lineStart, lineEnd);
  const atx = line.match(atxPattern);
  if (atx) {
    const [, indent = '', marker = '', gap, content = '', closing = ''] = atx;
    const level = marker.length;
    if (operation === 'rename') {
      const title = value?.trim();
      if (!title || /[\r\n]/u.test(title)) return undefined;
      return { from: lineStart, to: lineEnd, insert: `${indent}${marker}${gap || ' '}${title}${closing}` };
    }
    const next = operation === 'promote' ? Math.max(1, level - 1) : Math.min(6, level + 1);
    if (next === level) return undefined;
    return { from: lineStart, to: lineEnd, insert: `${indent}${'#'.repeat(next)}${gap ?? ''}${content}${closing}` };
  }

  const underlineStart = nextLineStart(text, lineEnd);
  if (underlineStart === undefined || !line.trim()) return undefined;
  const underlineEnd = lineEndAt(text, underlineStart);
  const underline = text.slice(underlineStart, underlineEnd);
  if (!setextUnderlinePattern.test(underline)) return undefined;
  const indent = line.match(/^ {0,3}/u)?.[0] ?? '';
  if (operation === 'rename') {
    const title = value?.trim();
    if (!title || /[\r\n]/u.test(title)) return undefined;
    return { from: lineStart, to: lineEnd, insert: `${indent}${title}` };
  }
  const level = underline.trim().startsWith('=') ? 1 : 2;
  const next = operation === 'promote' ? Math.max(1, level - 1) : Math.min(6, level + 1);
  if (next === level) return undefined;
  // Setext headings can only express levels 1 and 2, so convert to ATX.
  return { from: lineStart, to: underlineEnd, insert: `${'#'.repeat(next)} ${line.trim()}` };
}

/**
 * Swaps the section that starts at `headings[index]` with its previous or next
 * sibling section. `headings` must be parsed from `text` itself.
 */
export function moveHeadingSectionEdit(
  text: string,
  headings: readonly Heading[],
  index: number,
  direction: -1 | 1,
): TextReplacement | undefined {
  const heading = headings[index];
  if (!heading) return undefined;
  const sectionEnd = (start: number, level: number) => {
    const end = headings.findIndex((candidate, candidateIndex) => candidateIndex > start && candidate.level <= level);
    return { index: end, offset: end < 0 ? text.length : headings[end]!.from };
  };
  let firstIndex: number;
  let secondIndex: number;
  if (direction < 0) {
    let sibling = index - 1;
    while (sibling >= 0 && headings[sibling]!.level > heading.level) sibling--;
    if (sibling < 0 || headings[sibling]!.level !== heading.level) return undefined;
    firstIndex = sibling;
    secondIndex = index;
  } else {
    const next = sectionEnd(index, heading.level).index;
    if (next < 0 || headings[next]!.level !== heading.level) return undefined;
    firstIndex = index;
    secondIndex = next;
  }
  const from = headings[firstIndex]!.from;
  const middle = headings[secondIndex]!.from;
  const to = sectionEnd(secondIndex, heading.level).offset;
  let first = text.slice(from, middle);
  let second = text.slice(middle, to);
  // The last section of a document may lack a trailing line break. Moving it
  // before another section must not glue the next heading onto its last line.
  if (second && !/[\r\n]$/u.test(second)) {
    const eol = first.match(/\r\n|\r|\n/u)?.[0] ?? '\n';
    second += eol;
    first = first.replace(/(?:\r\n|\r|\n)$/u, '');
  }
  return { from, to, insert: second + first };
}

function lineEndAt(text: string, offset: number): number {
  let end = offset;
  while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++;
  return end;
}

function nextLineStart(text: string, lineEnd: number): number | undefined {
  if (lineEnd >= text.length) return undefined;
  return lineEnd + (text[lineEnd] === '\r' && text[lineEnd + 1] === '\n' ? 2 : 1);
}
