import type MarkdownIt from 'markdown-it';

export interface HeadingAnchor {
  readonly level: number;
  readonly text: string;
  readonly slug: string;
  readonly from: number;
}

export interface MathReferences {
  readonly labels: ReadonlyMap<string, string>;
}

export function slugifyHeading(value: string): string {
  return value
    .trim()
    .toLocaleLowerCase()
    .replace(/<[^>]*>/gu, '')
    .replace(/[`*_~=[\]{}()<>#!.,:;?'"\\/+|]/gu, '')
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^-|-$/gu, '') || 'section';
}

export function headingAnchors(markdown: string): readonly HeadingAnchor[] {
  const anchors: HeadingAnchor[] = [];
  const counts = new Map<string, number>();
  const lines = markdown.match(/[^\r\n]*(?:\r\n|\r|\n|$)/gu)?.filter(Boolean) ?? [];
  const lineTexts = lines.map((line) => line.replace(/[\r\n]+$/u, ''));
  let offset = 0;
  let fence: { marker: string; length: number } | undefined;
  let frontMatter = lines[0]?.trim() === '---';
  for (let index = 0; index < lines.length; index++) {
    const line = lineTexts[index] ?? '';
    const advance = lines[index]?.length ?? 0;
    if (frontMatter) {
      if (index > 0 && /^(?:---|\.\.\.)\s*$/u.test(line)) frontMatter = false;
      offset += advance;
      continue;
    }
    const fenceMatch = line.match(/^[ \t]{0,3}(`{3,}|~{3,})(.*)$/u);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (!fence && !(marker[0] === '`' && fenceMatch[2]?.includes('`'))) {
        fence = { marker: marker[0]!, length: marker.length };
      } else if (fence && marker[0] === fence.marker && marker.length >= fence.length
        && /^[ \t]*$/u.test(fenceMatch[2] ?? '')) fence = undefined;
      offset += advance;
      continue;
    }
    if (fence) {
      offset += advance;
      continue;
    }
    const atx = line.match(/^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/u);
    const setext = index + 1 < lines.length && line.trim()
      ? (lineTexts[index + 1] ?? '').match(/^\s{0,3}(=+|-+)\s*$/u)
      : undefined;
    const text = atx?.[2] ?? (setext ? line.trim() : undefined);
    if (text) {
      const level = atx ? atx[1]!.length : setext![1]!.startsWith('=') ? 1 : 2;
      const base = slugifyHeading(stripInlineMarkdown(text));
      const occurrence = counts.get(base) ?? 0;
      counts.set(base, occurrence + 1);
      anchors.push({ level, text: stripInlineMarkdown(text), slug: occurrence ? `${base}-${occurrence}` : base, from: offset });
    }
    offset += advance;
  }
  return anchors;
}

export function installDocumentFeatures(renderer: MarkdownIt): void {
  renderer.core.ruler.after('inline', 'markda-document-features', (state) => {
    const headingCounts = new Map<string, number>();
    const headings: HeadingAnchor[] = [];
    for (let index = 0; index < state.tokens.length; index++) {
      const token = state.tokens[index];
      if (token?.type !== 'heading_open') continue;
      const inline = state.tokens[index + 1];
      const text = inline?.type === 'inline' ? stripInlineMarkdown(inline.content) : '';
      const base = slugifyHeading(text);
      const occurrence = headingCounts.get(base) ?? 0;
      headingCounts.set(base, occurrence + 1);
      const slug = occurrence ? `${base}-${occurrence}` : base;
      token.attrSet('id', slug);
      headings.push({ level: Number(token.tag.slice(1)) || 1, text, slug, from: token.map?.[0] ?? 0 });
    }
    for (let index = 0; index < state.tokens.length - 2; index++) {
      const open = state.tokens[index];
      const inline = state.tokens[index + 1];
      const close = state.tokens[index + 2];
      if (open?.type !== 'paragraph_open' || inline?.type !== 'inline'
        || close?.type !== 'paragraph_close' || !/^\s*\[toc\]\s*$/iu.test(inline.content)) continue;
      const token = new state.Token('html_block', '', 0);
      token.block = true;
      token.content = tocHtml(headings, renderer);
      state.tokens.splice(index, 3, token);
    }
  });
}

/**
 * Finds the closing `$` of inline math that opens at `start`, using Pandoc's
 * rules so currency such as "$5 and $10" stays text: the opening `$` must be
 * followed by a non-space character, and the closing `$` must follow a
 * non-space character and must not be followed by a digit. Backslash escapes
 * and code spans inside the candidate are skipped. Returns -1 when there is
 * no inline math at `start`.
 */
export function inlineMathEnd(source: string, start: number, end = source.length): number {
  if (source[start] !== '$' || source[start + 1] === '$') return -1;
  const first = source[start + 1];
  if (first === undefined || start + 1 >= end || /\s/u.test(first)) return -1;
  for (let index = start + 1; index < end; index++) {
    const character = source[index];
    if (character === '\\') {
      index++;
      continue;
    }
    if (character === '`') {
      let run = 1;
      while (source[index + run] === '`') run++;
      const fence = '`'.repeat(run);
      let close = source.indexOf(fence, index + run);
      while (close >= 0 && close < end && source[close + run] === '`') {
        let next = close;
        while (source[next] === '`') next++;
        close = source.indexOf(fence, next);
      }
      if (close >= 0 && close < end) index = close + run - 1;
      else index += run - 1;
      continue;
    }
    if (character !== '$') continue;
    if (/\s/u.test(source[index - 1] ?? '') || /\d/u.test(source[index + 1] ?? '')) continue;
    return index;
  }
  return -1;
}

/** Inline math ranges (including both `$` delimiters) in one line of Markdown. */
export function inlineMathRanges(text: string): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '\\') {
      index++;
      continue;
    }
    if (character === '`') {
      let run = 1;
      while (text[index + run] === '`') run++;
      const fence = '`'.repeat(run);
      let close = text.indexOf(fence, index + run);
      while (close >= 0 && text[close + run] === '`') {
        let next = close;
        while (text[next] === '`') next++;
        close = text.indexOf(fence, next);
      }
      index = close >= 0 ? close + run - 1 : index + run - 1;
      continue;
    }
    if (character !== '$') continue;
    if (text[index + 1] === '$') {
      // Display math delimiters are handled by the block-level logic.
      while (text[index + 1] === '$') index++;
      continue;
    }
    const end = inlineMathEnd(text, index);
    if (end < 0) continue;
    ranges.push({ from: index, to: end + 1 });
    index = end;
  }
  return ranges;
}

/**
 * Rewrites multi-line `$$` display math into ```math fences for markdown-it.
 * Line counts are preserved, and `$$` lines inside fenced code blocks are left
 * alone so code samples about math render as code.
 */
export function normalizeMathBlocks(source: string): string {
  const parts = source.split(/(\r\n|\r|\n)/u);
  const lines: string[] = [];
  const breaks: string[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    lines.push(parts[index] ?? '');
    breaks.push(parts[index + 1] ?? '');
  }
  const isMathDelimiter = (line: string) => /^\$\$[ \t]*$/u.test(line);
  let fence: { marker: string; length: number } | undefined;
  let changed = false;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const fenceMatch = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/u);
    if (fence) {
      if (fenceMatch && fenceMatch[1]![0] === fence.marker && fenceMatch[1]!.length >= fence.length
        && /^[ \t]*$/u.test(fenceMatch[2] ?? '')) fence = undefined;
      continue;
    }
    if (fenceMatch) {
      if (!(fenceMatch[1]![0] === '`' && fenceMatch[2]?.includes('`'))) {
        fence = { marker: fenceMatch[1]![0]!, length: fenceMatch[1]!.length };
      }
      continue;
    }
    if (!isMathDelimiter(line)) continue;
    let close = index + 2;
    while (close < lines.length && !isMathDelimiter(lines[close]!)) close++;
    if (close >= lines.length) continue;
    const body = lines.slice(index + 1, close);
    const longestRun = Math.max(2, ...body.map((value) => Math.max(0, ...(value.match(/`+/gu) ?? []).map((run) => run.length))));
    const marker = '`'.repeat(longestRun + 1);
    lines[index] = `${marker}math`;
    lines[close] = marker;
    changed = true;
    index = close;
  }
  if (!changed) return source;
  return lines.map((line, index) => line + breaks[index]).join('');
}

export function collectMathReferences(markdown: string): MathReferences {
  const labels = new Map<string, string>();
  let ordinal = 0;
  for (const expression of displayMathExpressions(markdown)) {
    const label = expression.match(/\\label\{([^{}]+)\}/u)?.[1];
    if (!label || labels.has(label)) continue;
    ordinal++;
    labels.set(label, expression.match(/\\tag\{([^{}]+)\}/u)?.[1] ?? String(ordinal));
  }
  return { labels };
}

export function prepareMathExpression(
  expression: string,
  references: MathReferences,
  displayMode: boolean,
): string {
  const ownLabel = expression.match(/\\label\{([^{}]+)\}/u)?.[1];
  let prepared = expression
    .replace(/\\label\{[^{}]+\}/gu, '')
    .replace(/\\(?:eq)?ref\{([^{}]+)\}/gu, (match, label: string) => {
      const value = references.labels.get(label);
      return value ? (String(match).startsWith('\\eqref') ? `(${value})` : value) : '??';
    });
  if (displayMode && ownLabel && !/\\tag\{[^{}]+\}/u.test(prepared)) {
    prepared = `${prepared.trimEnd()}\\tag{${references.labels.get(ownLabel) ?? '?'}}`;
  }
  return prepared;
}

function tocHtml(headings: readonly HeadingAnchor[], renderer: MarkdownIt): string {
  if (!headings.length) return '<nav class="markda-toc" aria-label="Table of contents"></nav>\n';
  const minimum = Math.min(...headings.map((heading) => heading.level));
  const items = headings.map((heading) => {
    const depth = Math.max(0, heading.level - minimum);
    return `<li class="markda-toc-level-${depth}"><a href="#${renderer.utils.escapeHtml(heading.slug)}">${renderer.utils.escapeHtml(heading.text)}</a></li>`;
  }).join('');
  return `<nav class="markda-toc" aria-label="Table of contents"><ul>${items}</ul></nav>\n`;
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/!\[([^\]]*)\]\([^)]+\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1')
    .replace(/[`*_~^=]/gu, '')
    .trim();
}

function displayMathExpressions(markdown: string): readonly string[] {
  const expressions: string[] = [];
  for (const match of markdown.matchAll(/\$\$\s*([\s\S]*?)\s*\$\$/gu)) expressions.push(match[1] ?? '');
  for (const match of markdown.matchAll(/^(?:```|~~~)(?:math|latex)\s*\r?\n([\s\S]*?)\r?\n(?:```|~~~)\s*$/gimu)) {
    expressions.push(match[1] ?? '');
  }
  return expressions;
}
