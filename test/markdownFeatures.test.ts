import { describe, expect, it } from 'vitest';
import {
  collectMathReferences, headingAnchors, prepareMathExpression, slugifyHeading,
} from '../src/markdownFeatures.js';

describe('Typora-compatible document features', () => {
  it('creates stable Unicode heading anchors and suffixes duplicates', () => {
    const markdown = ['---', 'title: Hidden', '---', '# Hello, World!', '## 日本語 見出し', '# Hello World'].join('\n');
    expect(slugifyHeading('日本語 見出し')).toBe('日本語-見出し');
    expect(headingAnchors(markdown).map(({ slug }) => slug)).toEqual([
      'hello-world', '日本語-見出し', 'hello-world-1',
    ]);
  });

  it('preserves source offsets across CRLF and CR line endings', () => {
    for (const newline of ['\r\n', '\r', '\n']) {
      const markdown = ['Intro', '', '# Target', '', 'Setext', '======'].join(newline);
      expect(headingAnchors(markdown).map(({ from }) => from)).toEqual([
        markdown.indexOf('# Target'), markdown.indexOf('Setext'),
      ]);
    }
  });

  it('numbers headings in quotes and lists like the renderer does', async () => {
    const { createMarkdownRenderer } = await import('../src/markdown.js');
    const markdown = ['---', 'title: Meta', '---', '# Topic', '', '> # Topic', '', '   # Topic', '', '    # code', '', '# Topic', '', '- # Topic'].join('\n');
    const anchors = headingAnchors(markdown);
    expect(anchors.map(({ slug }) => slug)).toEqual(['topic', 'topic-1', 'topic-2', 'topic-3', 'topic-4']);
    const html = createMarkdownRenderer({ html: true }).render(markdown);
    expect([...html.matchAll(/<h\d id="([^"]+)"/gu)].map((match) => match[1])).toEqual(['topic', 'topic-1', 'topic-2', 'topic-3', 'topic-4']);
    expect(anchors.map(({ from }) => markdown.slice(from).split('\n', 1)[0])).toEqual(['# Topic', '> # Topic', '   # Topic', '# Topic', '- # Topic']);
  });

  it('keeps headings inside longer fences out of navigation', () => {
    const markdown = ['````js', '```', '# Hidden', '```` trailing', '# Also hidden', '````', '# Visible'].join('\n');
    expect(headingAnchors(markdown).map(({ text }) => text)).toEqual(['Visible']);
  });

  it('numbers labeled display math and resolves ref and eqref', () => {
    const markdown = [
      '$$',
      'a=b\\label{first}',
      '$$',
      '$$',
      'c=d\\tag{A}\\label{second}',
      '$$',
    ].join('\n');
    const references = collectMathReferences(markdown);
    expect(references.labels.get('first')).toBe('1');
    expect(references.labels.get('second')).toBe('A');
    expect(prepareMathExpression('a=b\\label{first}', references, true)).toContain('\\tag{1}');
    expect(prepareMathExpression('\\ref{first}+\\eqref{second}', references, false)).toBe('1+(A)');
  });
});

describe('inline math detection', () => {
  it('follows Pandoc rules for opening and closing dollars', async () => {
    const { inlineMathRanges } = await import('../src/markdownFeatures.js');
    const ranges = (text: string) => inlineMathRanges(text).map(({ from, to }) => text.slice(from, to));
    expect(ranges('$5 and $10')).toEqual([]);
    expect(ranges('price $ 5 $')).toEqual([]);
    expect(ranges('$x$ and $a+b$')).toEqual(['$x$', '$a+b$']);
    expect(ranges('escaped \\$x$ and $\\$5$')).toEqual(['$\\$5$']);
    expect(ranges('`$x$` code')).toEqual([]);
    expect(ranges('$$x$$')).toEqual([]);
  });

  it('keeps line breaks when rewriting display math', async () => {
    const { normalizeMathBlocks } = await import('../src/markdownFeatures.js');
    expect(normalizeMathBlocks('a\r\n$$\r\nx\r\n$$\r\nb')).toBe('a\r\n```math\r\nx\r\n```\r\nb');
    expect(normalizeMathBlocks('~~~\n$$\nx\n$$\n~~~')).toBe('~~~\n$$\nx\n$$\n~~~');
  });
});

describe('HTML anchors', () => {
  it('finds ids and named links outside code and front matter', async () => {
    const { htmlAnchors } = await import('../src/markdownFeatures.js');
    const text = '---\nid: meta\n---\n<div id="top">\n\nx\n</div>\n\n- item <a name="n1"></a> `<a id="code">`\n<p name="ignored">p</p>\n';
    expect(htmlAnchors(text).map((anchor) => anchor.id)).toEqual(['top', 'n1']);
    expect(htmlAnchors('# none').length).toBe(0);
  });
});
