/** Number of lines taken by YAML front matter at the very start, or 0. */
export function frontMatterLineCount(markdown: string): number {
  // Same rule as the editor's front matter block: `---` alone on the first
  // line, closed by `---` or `...` alone on a later line.
  const first = /^---[ \t]*(?:\r\n|\r|\n)/u.exec(markdown);
  if (!first) return 0;
  const closing = /^(?:---|\.\.\.)[ \t]*$/u;
  let line = 1;
  let start = first[0].length;
  while (start <= markdown.length) {
    let end = start;
    while (end < markdown.length && markdown[end] !== '\n' && markdown[end] !== '\r') end++;
    if (closing.test(markdown.slice(start, end))) return line + 1;
    if (end >= markdown.length) break;
    start = end + (markdown[end] === '\r' && markdown[end + 1] === '\n' ? 2 : 1);
    line++;
  }
  return 0;
}

