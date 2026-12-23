export type DocumentLinkTarget =
  | { kind: 'anchor'; fragment: string }
  | { kind: 'external'; href: string }
  | { kind: 'local'; path: string; fragment?: string }
  | { kind: 'unsupported' };

const externalSchemes = new Set(['http', 'https', 'mailto']);

/**
 * Parses an href emitted by the Markdown renderer without treating URI syntax as
 * a filesystem path. Local link paths are decoded here so `%20` and non-ASCII
 * filenames work when the extension host resolves them.
 */
export function parseDocumentLink(href: string): DocumentLinkTarget {
  const value = href.trim();
  if (!value || value.includes('\0')) return { kind: 'unsupported' };

  const scheme = value.match(/^([a-z][a-z0-9+.-]*):/iu)?.[1]?.toLocaleLowerCase();
  if (scheme) {
    return externalSchemes.has(scheme)
      ? { kind: 'external', href: value }
      : { kind: 'unsupported' };
  }

  const hash = value.indexOf('#');
  const pathAndQuery = hash < 0 ? value : value.slice(0, hash);
  const fragment = hash < 0 ? undefined : value.slice(hash + 1);
  if (!pathAndQuery) return fragment === undefined
    ? { kind: 'unsupported' }
    : { kind: 'anchor', fragment };

  const query = pathAndQuery.indexOf('?');
  const encodedPath = query < 0 ? pathAndQuery : pathAndQuery.slice(0, query);
  if (!encodedPath) return { kind: 'unsupported' };
  try {
    const decodedPath = decodeURIComponent(encodedPath);
    return decodedPath && !decodedPath.includes('\0')
      ? { kind: 'local', path: decodedPath, ...(fragment === undefined ? {} : { fragment }) }
      : { kind: 'unsupported' };
  } catch {
    return { kind: 'unsupported' };
  }
}

export function isMarkdownDocumentPath(value: string): boolean {
  return /\.(?:md|markdown|mdown|mkd|mkdn|mdwn|txt)$/iu.test(value);
}

/**
 * Files that a link opens in Markda. Plain `.txt` files open in Markda only when
 * the user chooses it, so a link to one opens it in the default editor.
 */
export function opensInMarkdaByDefault(value: string): boolean {
  return /\.(?:md|markdown|mdown|mkd|mkdn|mdwn)$/iu.test(value);
}

/**
 * Writes a file path as a Markdown link destination. Only characters that
 * would end or change the destination are percent-encoded (spaces and other
 * white space, `%`, `#`, `?`, angle brackets, and control characters), so
 * names in Japanese or any other script stay readable in the source. With
 * `encodeAll`, every segment is fully percent-encoded instead, which keeps the
 * style of a link that was already written that way. Parentheses that cannot
 * form balanced Markdown delimiters are encoded even in readable paths.
 */
export function encodeLinkPath(value: string, encodeAll = false): string {
  // encodeURIComponent leaves parentheses literal; an unmatched one either
  // truncates the rendered destination or makes the entire link plain text.
  let depth = 0;
  for (const ch of value) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    // markdown-it rejects nesting beyond 32 even when all parentheses match.
    if (depth < 0 || depth > 32) break;
  }
  return value.split('/').map((segment, index) => {
    if (index === 0 && (segment === '..' || segment === '.' || /^[A-Za-z]:$/u.test(segment))) return segment;
    const encoded = encodeAll
      ? encodeURIComponent(segment)
      : segment.replace(/[\s%#?:<>&\\\u0000-\u001f\u007f]/gu, (character) => encodeURIComponent(character));
    return depth === 0 ? encoded : encoded.replace(/[()]/gu, ch => ch === '(' ? '%28' : '%29');
  }).join('/');
}

/** Whether a link destination spells non-ASCII characters as percent-encoded UTF-8. */
export function hasPercentEncodedText(value: string): boolean {
  return /%[89A-Fa-f][0-9A-Fa-f]/u.test(value);
}
