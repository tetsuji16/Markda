export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  cursor: number;
}

const baseMarkdownPairs: Readonly<Record<string, string>> = {
  '*': '*', '_': '_', '`': '`', '[': ']', '(': ')', '{': '}', '"': '"', "'": "'",
};

export function markdownPairEdit(
  source: string, from: number, to: number, input: string, math: boolean,
): TextEdit | undefined {
  if (input.length !== 1) return undefined;
  const pairs = math ? { ...baseMarkdownPairs, $: '$' } : baseMarkdownPairs;
  const selected = source.slice(from, to);
  if (!selected && Object.values(pairs).includes(input) && source.slice(to, to + 1) === input) {
    return { from: to, to, insert: '', cursor: to + 1 };
  }
  const closing = pairs[input];
  if (!closing) return undefined;
  const insert = `${input}${selected}${closing}`;
  return { from, to, insert, cursor: from + input.length + selected.length };
}

export function markdownPairDeletion(source: string, position: number, math: boolean): TextEdit | undefined {
  if (position <= 0 || position >= source.length) return undefined;
  const pairs = math ? { ...baseMarkdownPairs, $: '$' } : baseMarkdownPairs;
  if (pairs[source[position - 1] ?? ''] !== source[position]) return undefined;
  return { from: position - 1, to: position + 1, insert: '', cursor: position - 1 };
}

export type HistoryShortcut = 'undo' | 'redo';

export type DocumentLineSeparator = '\n' | '\r\n' | '\r';

/**
 * CodeMirror represents every line break as one logical `\n`, whereas VS Code
 * text-document offsets count the actual file separator (two UTF-16 code units
 * for CRLF). Keep that boundary explicit so edits do not drift after the first
 * line of a CRLF document.
 */
export function documentLineSeparator(text: string): DocumentLineSeparator {
  const match = text.match(/\r\n|\r|\n/u)?.[0];
  return match === '\r\n' || match === '\r' ? match : '\n';
}

export function normalizeDocumentText(text: string): string {
  return text.replace(/\r\n|\r/gu, '\n');
}

export function containsEmojiShortcode(text: string): boolean {
  return /(?:^|[\s([]):[a-z0-9][a-z0-9_+-]*:(?=$|[\s)\].,!?:;])/iu.test(text);
}

export function serializeDocumentText(text: string, separator: DocumentLineSeparator): string {
  return separator === '\n' ? text : text.replace(/\n/gu, separator);
}

export function serializedDocumentOffset(
  normalizedText: string, logicalOffset: number, separator: DocumentLineSeparator,
): number {
  const safeOffset = Math.max(0, Math.min(logicalOffset, normalizedText.length));
  if (separator.length === 1) return safeOffset;
  let lineBreaks = 0;
  for (let index = normalizedText.indexOf('\n'); index >= 0 && index < safeOffset; index = normalizedText.indexOf('\n', index + 1)) {
    lineBreaks++;
  }
  return safeOffset + lineBreaks * (separator.length - 1);
}

/**
 * Maps offsets in the editor's text (always `\n` line breaks) to offsets in the
 * host document's own text, which may mix `\r\n`, `\r` and `\n`. Each line
 * break keeps its own length, so edits land in the right place even when a
 * file's line endings are not uniform.
 */
export function createRawOffsetMapper(rawText: string): (logicalOffset: number) => number {
  const breakStarts: number[] = [];
  const extraBefore: number[] = [];
  let extra = 0;
  let logical = 0;
  for (let index = 0; index < rawText.length; index++) {
    const character = rawText[index];
    if (character === '\r' || character === '\n') {
      breakStarts.push(logical);
      if (character === '\r' && rawText[index + 1] === '\n') {
        index++;
        extra++;
      }
      extraBefore.push(extra);
    }
    logical++;
  }
  const length = logical;
  return (logicalOffset) => {
    const safe = Math.max(0, Math.min(logicalOffset, length));
    // Count the line breaks that end before this offset.
    let low = 0;
    let high = breakStarts.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (breakStarts[middle]! < safe) low = middle + 1;
      else high = middle;
    }
    return safe + (low ? extraBefore[low - 1]! : 0);
  };
}

/**
 * Serializes the editor's text against the host's current text: only the part
 * that differs is rewritten (with `separator` for new line breaks), so line
 * endings elsewhere in a mixed file are kept as they are.
 */
export function serializeAgainst(rawText: string, editorText: string, separator: DocumentLineSeparator): string {
  const normalized = normalizeDocumentText(rawText);
  if (normalized === editorText) return rawText;
  let from = 0;
  const limit = Math.min(normalized.length, editorText.length);
  while (from < limit && normalized.charCodeAt(from) === editorText.charCodeAt(from)) from++;
  let end = normalized.length;
  let editorEnd = editorText.length;
  while (end > from && editorEnd > from && normalized.charCodeAt(end - 1) === editorText.charCodeAt(editorEnd - 1)) {
    end--;
    editorEnd--;
  }
  const toRaw = createRawOffsetMapper(rawText);
  // A \r\n pair is one logical break; never split it at a boundary.
  const rawFrom = toRaw(from);
  const rawTo = toRaw(end);
  const text = rawText.slice(0, rawFrom) + serializeDocumentText(editorText.slice(from, editorEnd), separator) + rawText.slice(rawTo);
  // A lone \r next to an inserted \n (or the reverse) would join into one
  // \r\n and drop a line. Fall back to uniform line endings in that case.
  return normalizeDocumentText(text) === editorText ? text : serializeDocumentText(editorText, separator);
}

/**
 * Recognizes document-history shortcuts used while focus is inside one of the
 * live preview's contenteditable widgets. IME composition owns its keystrokes,
 * and Alt-modified shortcuts are deliberately left to the platform.
 */
export function historyShortcut(event: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'isComposing' | 'key' | 'metaKey' | 'shiftKey'>): HistoryShortcut | undefined {
  if (event.isComposing || event.altKey || (!event.ctrlKey && !event.metaKey)) return undefined;
  const key = event.key.toLocaleLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return undefined;
}

/**
 * Document-style live-mode line breaks. Source mode and structural Markdown
 * blocks keep CodeMirror's native behavior; prose gets a real paragraph break.
 */
export function liveEnterEdit(text: string, position: number, shiftKey: boolean, insideFence = false): TextEdit | undefined {
  const safePosition = Math.max(0, Math.min(position, text.length));
  const eol = text.match(/\r\n|\r|\n/u)?.[0] ?? '\n';
  const lineStart = Math.max(text.lastIndexOf('\n', safePosition - 1) + 1, text.lastIndexOf('\r', safePosition - 1) + 1);
  let lineEnd = text.indexOf('\n', safePosition);
  if (lineEnd < 0) lineEnd = text.length;
  if (lineEnd > lineStart && text[lineEnd - 1] === '\r') lineEnd--;
  const line = text.slice(lineStart, lineEnd);
  const before = text.slice(lineStart, safePosition);

  if (insideFence || isInsideFence(text, safePosition)) return undefined;
  if (shiftKey) {
    const insert = before.endsWith('  ') ? eol : `  ${eol}`;
    return { from: safePosition, to: safePosition, insert, cursor: safePosition + insert.length };
  }

  // Lists, quotes, fences, HTML blocks, headings and thematic rules have their
  // own Markdown continuation/termination behavior in CodeMirror.
  if (/^\s*(?:[-+*]\s|\d+[.)]\s|>\s?|```|~~~|#{1,6}\s|<|(?:[-*_]\s*){3,})/u.test(line)) return undefined;
  // Indented lines are code blocks or list continuations; keep native Enter.
  if (/^(?: {4}|\t)/u.test(line)) return undefined;
  if (!line.trim()) return undefined;

  const after = text.slice(safePosition, lineEnd);
  const atLineEnd = after.length === 0;
  const nextBreak = text.slice(lineEnd).match(/^(?:\r\n|\r|\n)/u)?.[0] ?? '';
  const followingIsBlank = nextBreak
    ? /^(?:\r\n|\r|\n)/u.test(text.slice(lineEnd + nextBreak.length))
    : false;
  const insert = atLineEnd && followingIsBlank ? nextBreak || eol : `${eol}${eol}`;
  return { from: safePosition, to: safePosition, insert, cursor: safePosition + insert.length };
}

/**
 * Follows CommonMark fence rules: a fence opens with at most three spaces of
 * indentation and three or more backticks or tildes (a backtick fence's info
 * string has no backticks), and closes only with the same character, at least
 * as long, and nothing else on the line.
 */
function isInsideFence(text: string, position: number): boolean {
  let fence: { character: string; length: number } | undefined;
  const lines = text.slice(0, position).split(/\r\n|\r|\n/u);
  // The cursor's own line is still being typed; only completed lines count.
  lines.pop();
  for (const line of lines) {
    if (!fence) {
      const open = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
      if (!open || (open[1]!.startsWith('`') && open[2]!.includes('`'))) continue;
      fence = { character: open[1]![0]!, length: open[1]!.length };
    } else {
      const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u.exec(line);
      if (close && close[1]![0] === fence.character && close[1]!.length >= fence.length) fence = undefined;
    }
  }
  return Boolean(fence);
}

/** Keeps contenteditable commits out of the IME composition window. */
export class CompositionCommitGate {
  private composing = false;
  private pending = false;

  start(): void { this.composing = true; }

  request(commit: () => void): boolean {
    if (this.composing) {
      this.pending = true;
      return false;
    }
    commit();
    return true;
  }

  end(commit: () => void): void {
    this.composing = false;
    if (!this.pending) return;
    this.pending = false;
    commit();
  }

  flush(commit: () => void): void {
    this.composing = false;
    this.pending = false;
    commit();
  }
}

/**
 * Reads a contenteditable as the plain text the user sees. Chromium represents
 * editing line breaks with a mixture of text nodes, <br>, and block elements;
 * textContent drops the implicit breaks between those blocks and can therefore
 * corrupt code when the value is committed to the Markdown document.
 */
export function editablePlainText(element: HTMLElement): string {
  const renderedText = element.innerText;
  return (typeof renderedText === 'string' ? renderedText : element.textContent ?? '').replace(/\r\n?/gu, '\n');
}

export function htmlFragmentToMarkdown(html: string): string {
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  return domFragmentToMarkdown(parsed.body);
}

export function domFragmentToMarkdown(parent: ParentNode): string {
  return childrenToMarkdown(parent).replace(/\n{3,}/gu, '\n\n').trim();
}

function childrenToMarkdown(parent: ParentNode): string {
  return Array.from(parent.childNodes).map((node) => nodeToMarkdown(node)).join('');
}

function nodeToMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/gu, ' ');
  if (!(node instanceof HTMLElement)) return '';
  const content = childrenToMarkdown(node);
  switch (node.tagName.toLowerCase()) {
    case 'p': case 'div': case 'section': case 'article': return `${content.trim()}\n\n`;
    case 'br': return '  \n';
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
      return `${'#'.repeat(Number(node.tagName[1]))} ${content.trim()}\n\n`;
    case 'strong': case 'b': return emphasis('**', content);
    case 'em': case 'i': return emphasis('*', content);
    case 'del': case 's': case 'strike': return emphasis('~~', content);
    case 'mark': return emphasis('==', content);
    case 'code': return node.parentElement?.tagName.toLowerCase() === 'pre' ? content : inlineCode(content);
    case 'pre': {
      const code = (node.textContent ?? '').replace(/\r\n?/gu, '\n').replace(/\n$/u, '');
      const fence = '`'.repeat(Math.max(3, longestRun(code, '`') + 1));
      return `${fence}\n${code}\n${fence}\n\n`;
    }
    case 'a': {
      const href = node.getAttribute('href') ?? '';
      return href ? `[${content || href}](${linkDestination(href)})` : content;
    }
    case 'img': {
      const source = node.getAttribute('src') ?? '';
      return source ? `![${node.getAttribute('alt') ?? ''}](${linkDestination(source)})` : '';
    }
    case 'blockquote': return `${content.trim().split('\n').map((line) => `> ${line}`).join('\n')}\n\n`;
    case 'ul': return listToMarkdown(node, false);
    case 'ol': return listToMarkdown(node, true);
    case 'table': return tableToMarkdown(node);
    case 'li': return content;
    default: return content;
  }
}

/**
 * Markdown emphasis cannot start or end with white space (`**bold **text`
 * stays literal), so edge spaces copied from a web page or word processor go
 * outside the markers, and empty formatting is dropped.
 */
function emphasis(marker: string, content: string): string {
  const leading = /^\s*/u.exec(content)?.[0] ?? '';
  const trailing = /\s*$/u.exec(content.slice(leading.length))?.[0] ?? '';
  const inner = content.slice(leading.length, content.length - trailing.length);
  return inner ? `${leading}${marker}${inner}${marker}${trailing}` : content;
}

function longestRun(text: string, character: string): number {
  let longest = 0;
  let current = 0;
  for (const value of text) {
    current = value === character ? current + 1 : 0;
    longest = Math.max(longest, current);
  }
  return longest;
}

/** Wraps code in enough backticks that backticks inside it stay literal. */
export function inlineCode(code: string): string {
  if (!code) return '';
  const fence = '`'.repeat(longestRun(code, '`') + 1);
  // CommonMark strips one space from each end when both ends have one, so add
  // a space on each side to keep edge backticks and edge spaces literal.
  const needsPadding = code.startsWith('`') || code.endsWith('`')
    || (code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '');
  const padding = needsPadding ? ' ' : '';
  return `${fence}${padding}${code}${padding}${fence}`;
}

/** Escapes characters that would end or break a Markdown link destination. */
function linkDestination(href: string): string {
  return href.trim().replace(/[\\()<>]/gu, (character) => `\\${character}`).replace(/\s/gu, (character) => encodeURIComponent(character));
}

function listToMarkdown(list: HTMLElement, ordered: boolean): string {
  const items = Array.from(list.children).filter((child) => child.tagName.toLowerCase() === 'li');
  // A nested list sits inside its parent item after the item's own text; it
  // must start on a new line (not `- Item- sub`), and lines after the first are
  // indented to the item's content column (three spaces after `1. `), or the
  // nesting is lost.
  const nested = list.parentElement?.tagName.toLowerCase() === 'li' ? '\n' : '';
  return `${nested}${items.map((item, index) => {
    const marker = ordered ? `${index + 1}.` : '-';
    const indent = ' '.repeat(marker.length + 1);
    const content = childrenToMarkdown(item).trim().replace(/\n{3,}/gu, '\n\n')
      .split('\n').map((line, lineIndex) => lineIndex === 0 || !line.trim() ? line.trimEnd() : `${indent}${line}`).join('\n');
    return `${marker} ${content}`;
  }).join('\n')}\n\n`;
}

function tableToMarkdown(table: HTMLElement): string {
  const rows = Array.from(table.querySelectorAll('tr')).map((row) =>
    Array.from(row.querySelectorAll(':scope > th, :scope > td')).map((cell) =>
      (cell.textContent ?? '').replaceAll('|', '\\|').replace(/\s+/gu, ' ').trim()));
  if (!rows.length) return '';
  const width = Math.max(...rows.map((row) => row.length), 1);
  const normalized = rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? ''));
  return `${formatTableRow(normalized[0] ?? [])}\n${formatTableRow(Array.from({ length: width }, () => '---'))}\n${normalized.slice(1).map(formatTableRow).join('\n')}\n\n`;
}

function formatTableRow(row: string[]): string { return `| ${row.join(' | ')} |`; }

/**
 * Finds `source` where it is a whole link or image destination: inside `(…)`
 * or `<…>` after a closing bracket, in a reference definition, or as an HTML
 * `src` value. Text that merely contains `source` is not matched.
 */
export function imageDestinationRanges(text: string, source: string): { from: number; to: number }[] {
  if (!source) return [];
  const escaped = source.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const pattern = new RegExp(`(?<=\\]\\(<?|^ {0,3}\\[[^\\]\\r\\n]+\\]:[ \\t]*<?|\\bsrc=["']?)${escaped}(?=[)>\\s"']|$)`, 'gmu');
  return [...text.matchAll(pattern)].map((match) => ({ from: match.index ?? 0, to: (match.index ?? 0) + source.length }));
}

export type ListKind = 'bullet' | 'task' | 'ordered';

const listMarkerPattern = /^([ \t]*)(?:([-+*])[ \t]+\[[ xX]\](?:[ \t]+|$)|([-+*])(?:[ \t]+|$)|(\d{1,9})([.)])(?:[ \t]+|$))/u;

/**
 * Toggles a list kind on the selected lines. When every non-blank line already
 * is that kind, the markers are removed; otherwise each line becomes that
 * kind, replacing any other list marker instead of stacking a second one
 * (`- - item`, `1. 1. item`, `- [ ] - item`). Indentation is kept, so nested
 * items stay nested, and blank lines between items stay blank.
 */
export function toggleListLines(lines: readonly string[], kind: ListKind): string[] {
  const parsed = lines.map((line) => {
    const match = listMarkerPattern.exec(line);
    const markerKind: ListKind | undefined = !match ? undefined
      : line.slice(match[1]!.length).match(/^[-+*][ \t]+\[[ xX]\]/u) ? 'task'
        : match[4] ? 'ordered' : 'bullet';
    return { line, indent: match?.[1] ?? /^[ \t]*/u.exec(line)![0], marker: match?.[0] ?? '', markerKind };
  });
  const content = parsed.filter((item) => item.line.trim() || item.marker);
  const isKind = (item: typeof parsed[number]) => item.markerKind === kind || (kind === 'bullet' && item.markerKind === 'task');
  const remove = content.length > 0 && content.every(isKind);
  const counters = new Map<string, number>();
  return parsed.map((item) => {
    if (remove) return item.marker ? item.indent + item.line.slice(item.marker.length) : item.line;
    if (!item.line.trim() && !item.marker && lines.length > 1) return item.line;
    if (item.markerKind === kind) {
      if (kind === 'ordered') counters.set(item.indent, (counters.get(item.indent) ?? 0) + 1);
      return item.line;
    }
    const text = item.marker ? item.line.slice(item.marker.length) : item.line.slice(item.indent.length);
    let marker = '- ';
    if (kind === 'task') marker = '- [ ] ';
    if (kind === 'ordered') {
      const number = (counters.get(item.indent) ?? 0) + 1;
      counters.set(item.indent, number);
      marker = `${number}. `;
    }
    return `${item.indent}${marker}${text}`;
  });
}

/**
 * Removes block markers and inline formatting from a selection. Markers are
 * matched within one line only, so clearing a selection never joins its
 * paragraphs or deletes the blank lines between them, and an image keeps its
 * syntax instead of turning into `!alt`.
 */
export function clearMarkdownFormatting(text: string): string {
  return text
    .replace(/^[ \t]*(?:#{1,6}|>|[-+*](?:[ \t]+\[[ xX]\])?|\d{1,9}[.)])[ \t]+/gmu, '')
    .replace(/(\*\*|__|~~|==)(\S(?:.*?\S)?)\1/gu, '$2')
    .replace(/(?<!\*)\*(\S(?:.*?\S)?)\*(?!\*)/gu, '$1')
    .replace(/`([^`\n]+)`/gu, '$1')
    .replace(/(?<!!)\[([^\]\n]+)\]\([^)\n]+\)/gu, '$1');
}
