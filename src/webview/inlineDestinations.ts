import parseDestination from 'markdown-it/lib/helpers/parse_link_destination.mjs';
import parseTitle from 'markdown-it/lib/helpers/parse_link_title.mjs';

/** Positions used by CodeMirror, with the same destination grammar as the Markdown preview. */
export function* inlineDestinations(line: string) {
  const opening = /(!?)\[((?:\\.|[^\]\\\n])*)\]\(/gu;
  for (let m = opening.exec(line); m; m = opening.exec(line)) {
    let prefix = m.index;
    while (prefix > 0 && line[prefix - 1] === '\\') prefix--;
    if ((m.index - prefix) % 2) continue;
    let cursor = opening.lastIndex;
    while (line[cursor] === ' ' || line[cursor] === '\t') cursor++;
    const dest = parseDestination(line, cursor, line.length);
    if (!dest.ok) continue;
    cursor = dest.pos;
    while (line[cursor] === ' ' || line[cursor] === '\t') cursor++;
    let title = '';
    if (cursor > dest.pos && line[cursor] !== ')') {
      const parsed = parseTitle(line, cursor, line.length);
      if (!parsed.ok) continue;
      title = parsed.str;
      cursor = parsed.pos;
      while (line[cursor] === ' ' || line[cursor] === '\t') cursor++;
    }
    if (line[cursor] !== ')') continue;
    opening.lastIndex = cursor + 1;
    yield { start: m.index, end: cursor + 1, image: m[1] === '!', label: m[2]!, href: dest.str, title };
  }
}

export function standaloneImage(line: string) {
  if (!line.trimStart().startsWith('![')) return undefined;
  const item = inlineDestinations(line).next().value;
  return item?.image && !line.slice(0, item.start).trim() && !line.slice(item.end).trim() ? item : undefined;
}
