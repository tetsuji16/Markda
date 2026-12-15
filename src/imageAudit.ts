import MarkdownIt from 'markdown-it';
import { decodeHTML } from 'entities';

type Token = ReturnType<MarkdownIt['parse']>[number];

const imageParser = new MarkdownIt({ html: true });

/**
 * Lists the local image paths a Markdown document uses: inline images,
 * reference-style images, and `<img src>` in raw HTML. Code is skipped because
 * the parser never turns it into image tokens. Remote, data and fragment
 * addresses are left out, and each path is percent-decoded.
 */
export function localImageSources(text: string): string[] {
  const sources: string[] = [];
  const visit = (tokens: readonly Token[]) => {
    for (const token of tokens) {
      if (token.type === 'image') {
        const source = token.attrGet('src');
        if (source) sources.push(source);
      } else if (token.type === 'html_block' || token.type === 'html_inline') {
        for (const match of token.content.matchAll(/<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/giu)) {
          const source = match[1] ?? match[2] ?? match[3];
          if (source) sources.push(decodeHTML(source));
        }
      }
      if (token.children) visit(token.children);
    }
  };
  visit(imageParser.parse(text, {}));
  return sources
    .map((source) => source.trim())
    .filter((source) => source && !/^(?:[a-z][a-z0-9+.-]*:|[\\/]{2}|#)/iu.test(source))
    .map((source) => {
      const withoutSuffix = source.replace(/[?#].*$/u, '');
      try { return decodeURIComponent(withoutSuffix); } catch { return withoutSuffix; }
    });
}

/**
 * Returns the file names that appear in any of the given texts, plainly or
 * percent-encoded. This is a deliberately broad test used before offering to
 * delete files: a name that merely appears in another document keeps its file.
 */
export function namesMentioned(names: readonly string[], texts: Iterable<string>): Set<string> {
  const pending = new Map<string, string[]>();
  for (const name of names) {
    const variants = new Set([name, encodeURI(name), encodeURIComponent(name), name.replaceAll(' ', '%20')]);
    pending.set(name, [...variants].map((variant) => variant.toLocaleLowerCase()));
  }
  const found = new Set<string>();
  for (const text of texts) {
    const lower = text.toLocaleLowerCase();
    for (const [name, variants] of pending) {
      if (variants.some((variant) => lower.includes(variant))) {
        found.add(name);
        pending.delete(name);
      }
    }
    if (!pending.size) break;
  }
  return found;
}
