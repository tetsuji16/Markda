import { describe, expect, it } from 'vitest';
import { createMarkdownRenderer, extractTitle } from '../src/markdown.js';

describe('Markdown renderer', () => {
  it('renders GFM-style tables and links safely', () => {
    const renderer = createMarkdownRenderer();
    const output = renderer.render('| A | B |\n| - | - |\n| 1 | 2 |\n\n[link](https://example.com)');
    expect(output).toContain('<table>');
    expect(output).toContain('rel="noopener noreferrer"');
  });

  it('does not render raw HTML by default', () => {
    const output = createMarkdownRenderer().render('<script>alert(1)</script>');
    expect(output).not.toContain('<script>');
    expect(output).toContain('&lt;script&gt;');
  });

  it('extracts the first level-one title', () => {
    expect(extractTitle('text\n# Project\n', 'fallback')).toBe('Project');
    expect(extractTitle('text', 'fallback')).toBe('fallback');
  });

  it('renders heading anchors, a live TOC, emoji, and numbered math', () => {
    const output = createMarkdownRenderer().render([
      '# Start',
      '',
      '[toc]',
      '',
      'Ready :rocket: and $\\ref{energy}$.',
      '',
      '$$',
      'E=mc^2\\label{energy}',
      '$$',
    ].join('\n'));
    expect(output).toContain('<h1 id="start">');
    expect(output).toContain('class="markda-toc"');
    expect(output).toContain('href="#start"');
    expect(output).toContain('🚀');
    expect(output).toContain('tag');
    expect(output).not.toContain('\\label{energy}');
  });
});

describe('Math delimiters', () => {
  it('keeps currency amounts as text', () => {
    const output = createMarkdownRenderer().render('It costs $5 and $10, or $20.');
    expect(output).not.toContain('katex');
    expect(output).toContain('$5 and $10');
  });

  it('still renders ordinary inline math', () => {
    const output = createMarkdownRenderer().render('Let $x+1$ be $y$.');
    expect(output.match(/class="katex"/gu)?.length).toBe(2);
  });

  it('leaves $$ lines inside fenced code blocks as code', () => {
    const output = createMarkdownRenderer().render(['```markdown', '$$', 'E=mc^2', '$$', '```', '', '$$', 'a=b', '$$'].join('\n'));
    expect(output).toContain('<code class="language-markdown">$$\nE=mc^2\n$$\n</code>');
    expect(output).toContain('markda-math-block');
    expect(output.match(/markda-math-block/gu)?.length).toBe(1);
  });

  it('keeps YAML front matter out of rendered output and the export title', () => {
    const source = '---\ntitle: Notes\n# owner: me\n---\n\n```sh\n# install\n```\n\n# Real title\n';
    const output = createMarkdownRenderer().render(source);
    expect(output).not.toContain('<hr>');
    expect(output).not.toContain('title: Notes');
    expect(output).toContain('<h1 id="real-title">Real title</h1>');
    expect(extractTitle(source, 'fallback')).toBe('Real title');
    // A thematic break that opens the document without a closing line stays one.
    expect(createMarkdownRenderer().render('---\ntext\n')).toBe('<hr>\n<p>text</p>\n');
  });
});

describe('math setting', () => {
  it('leaves dollar signs and math fences as written when math is turned off', () => {
    const source = 'Price $5 and $x$\n\n$$\ny = 1\n$$\n\n```math\nz\n```\n';
    const off = createMarkdownRenderer({ math: false }).render(source);
    expect(off).not.toContain('katex');
    expect(off).toContain('$x$');
    expect(off).toContain('<code class="language-math">z\n</code>');
    expect(createMarkdownRenderer().render(source)).toContain('katex');
  });
});
