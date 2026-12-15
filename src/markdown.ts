import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import mark from 'markdown-it-mark';
import sub from 'markdown-it-sub';
import sup from 'markdown-it-sup';
import taskLists from 'markdown-it-task-lists';
import { full as emoji } from 'markdown-it-emoji';
import katex from 'katex';
import {
  collectMathReferences, headingAnchors, inlineMathEnd, installDocumentFeatures, normalizeMathBlocks, prepareMathExpression,
} from './markdownFeatures.js';

export interface RenderOptions {
  breaks?: boolean;
  /**
   * Allow raw HTML passthrough. Consistent with the live preview policy: raw HTML is
   * emitted only when both `markdown.html` is enabled and `security.allowUnsafeHtml`
   * is opted into. Otherwise HTML is stripped to avoid injecting untrusted markup.
   */
  html?: boolean;
  /** Render `$…$`, `$$…$$` and math fences with KaTeX, as `markda.markdown.math` does in the editor. */
  math?: boolean;
}

export function createMarkdownRenderer(options: RenderOptions = {}): MarkdownIt {
  const renderer = new MarkdownIt({
    breaks: options.breaks ?? false,
    html: options.html ?? false,
    linkify: true,
    typographer: false,
  });
  renderer.use(footnote).use(mark).use(sub).use(sup).use(taskLists, { enabled: true, label: true }).use(emoji);
  installDocumentFeatures(renderer);
  if (options.math ?? true) installMath(renderer);
  const defaultLinkOpen = renderer.renderer.rules.link_open
    ?? ((tokens, index, renderOptions, _env, self) => self.renderToken(tokens, index, renderOptions));
  renderer.renderer.rules.link_open = (tokens, index, renderOptions, env, self) => {
    const token = tokens[index];
    token?.attrSet('rel', 'noopener noreferrer');
    return defaultLinkOpen(tokens, index, renderOptions, env, self);
  };
  return renderer;
}

function installMath(renderer: MarkdownIt): void {
  let mathReferences = collectMathReferences('');
  renderer.inline.ruler.after('escape', 'markda_math_inline', (state, silent) => {
    const end = inlineMathEnd(state.src, state.pos, state.posMax);
    if (end < 0) return false;
    if (!silent) {
      const token = state.push('markda_math_inline', 'math', 0);
      token.content = state.src.slice(state.pos + 1, end);
    }
    state.pos = end + 1;
    return true;
  });
  renderer.renderer.rules.markda_math_inline = (tokens, index) => renderMath(tokens[index]?.content ?? '', false, mathReferences);
  const defaultFence = renderer.renderer.rules.fence;
  renderer.renderer.rules.fence = (tokens, index, renderOptions, env, self) => {
    const token = tokens[index];
    if (/^(?:math|latex)$/iu.test(token?.info.trim() ?? '')) {
      return `<div class="markda-math-block">${renderMath(token?.content ?? '', true, mathReferences)}</div>\n`;
    }
    return defaultFence
      ? defaultFence(tokens, index, renderOptions, env, self)
      : `<pre><code>${renderer.utils.escapeHtml(token?.content ?? '')}</code></pre>\n`;
  };
  const baseRender = renderer.render.bind(renderer);
  renderer.render = (source, env) => {
    mathReferences = collectMathReferences(source);
    return baseRender(normalizeMathBlocks(source), env);
  };
}

function renderMath(
  source: string,
  displayMode: boolean,
  references: ReturnType<typeof collectMathReferences>,
): string {
  return katex.renderToString(prepareMathExpression(source, references, displayMode), {
    displayMode,
    throwOnError: false,
    strict: 'warn',
    trust: false,
    output: 'htmlAndMathml',
  });
}

/**
 * The first level-1 heading as the reader sees it. Read from the parsed
 * document, so a `# comment` in a code block or in YAML front matter is not
 * taken for the title.
 */
export function extractTitle(markdown: string, fallback: string): string {
  const heading = headingAnchors(markdown).find((candidate) => candidate.level === 1)?.text.trim();
  return heading || fallback;
}
