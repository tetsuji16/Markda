import type MarkdownIt from 'markdown-it';

type Token = ReturnType<MarkdownIt['parse']>[number];

const markerPrefix = /^((?:[ \t]|>|[-+*](?=[ \t])|\d{1,9}[.)](?=[ \t]))*)\[[ xX]\]/u;

/**
 * Tags every task checkbox that markdown-it-task-lists added with its source
 * offset. The offset points at the character between the brackets of `[ ]`.
 *
 * Each checkbox comes from the parser's own token, so tasks in block quotes,
 * ordered lists and nested lists are found, while `- [ ]` lines inside code
 * blocks, fences of any style, or HTML never are. A checkbox whose marker
 * cannot be found on its line is left untagged and stays read-only, rather than
 * being matched to an unrelated position.
 *
 * `source` must have the same lines as the text the tokens were parsed from.
 */
export function tagTaskMarkers(tokens: readonly Token[], source: string, attribute: string): number[] {
  const lineStarts = [0];
  for (let index = source.indexOf('\n'); index !== -1; index = source.indexOf('\n', index + 1)) lineStarts.push(index + 1);
  const offsets: number[] = [];
  for (const token of tokens) {
    if (token.type !== 'inline' || !token.map || !token.children) continue;
    const checkbox = token.children.find((child) => child.type === 'html_inline' && child.content.includes('task-list-item-checkbox'));
    if (!checkbox) continue;
    const line = token.map[0];
    const start = lineStarts[line];
    if (start === undefined) continue;
    const end = lineStarts[line + 1] ?? source.length + 1;
    const text = source.slice(start, end - 1).replace(/\r$/u, '');
    const prefix = markerPrefix.exec(text)?.[1];
    if (prefix === undefined) continue;
    const offset = start + prefix.length + 1;
    checkbox.content = checkbox.content.replace(/^<input\b/u, `<input ${attribute}="${offsets.length}"`);
    offsets.push(offset);
  }
  return offsets;
}
