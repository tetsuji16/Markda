// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  clearMarkdownFormatting, htmlFragmentToMarkdown, imageDestinationRanges, toggleListLines,
} from '../src/webview/editorLogic.js';

describe('pasting HTML as Markdown', () => {
  it('keeps nested lists nested and on their own lines', () => {
    expect(htmlFragmentToMarkdown('<ul><li>Item<ul><li>sub</li></ul></li><li>Two</li></ul>')).toBe('- Item\n  - sub\n- Two');
    expect(htmlFragmentToMarkdown('<ol><li>First<ul><li>nested</li></ul></li></ol>')).toBe('1. First\n   - nested');
    expect(htmlFragmentToMarkdown('<ul><li><p>one</p><p>two</p></li></ul>')).toBe('- one\n\n  two');
  });

  it('moves edge spaces outside emphasis and drops empty formatting', () => {
    expect(htmlFragmentToMarkdown('<p><b>bold </b>text <i>it</i> <s> gone </s></p>')).toBe('**bold** text *it*  ~~gone~~');
    expect(htmlFragmentToMarkdown('<p>a<b></b>b<strong> </strong>c</p>')).toBe('ab c');
  });
});

describe('list toggles', () => {
  it('replaces another list marker instead of stacking a second one', () => {
    expect(toggleListLines(['- one', 'two'], 'bullet')).toEqual(['- one', '- two']);
    expect(toggleListLines(['1. one', 'two'], 'ordered')).toEqual(['1. one', '2. two']);
    expect(toggleListLines(['- item', '* other'], 'task')).toEqual(['- [ ] item', '- [ ] other']);
    expect(toggleListLines(['1. one', '2. two'], 'bullet')).toEqual(['- one', '- two']);
  });

  it('removes the marker when every line already has it, keeping indentation', () => {
    expect(toggleListLines(['- one', '  - nested'], 'bullet')).toEqual(['one', '  nested']);
    expect(toggleListLines(['- [x] done', '- [ ] open'], 'task')).toEqual(['done', 'open']);
    expect(toggleListLines(['- [x] done'], 'bullet')).toEqual(['done']);
  });

  it('keeps nesting and blank lines and numbers each level on its own', () => {
    expect(toggleListLines(['one', '  sub a', '  sub b', '', 'two'], 'ordered'))
      .toEqual(['1. one', '  1. sub a', '  2. sub b', '', '2. two']);
    expect(toggleListLines(['- [x] done', 'new'], 'task')).toEqual(['- [x] done', '- [ ] new']);
    expect(toggleListLines([''], 'bullet')).toEqual(['- ']);
  });
});

describe('clear formatting', () => {
  it('never joins paragraphs or breaks images', () => {
    expect(clearMarkdownFormatting('a\n\n# b\n\n**c** and [d](x.md) ![e](e.png)'))
      .toBe('a\n\nb\n\nc and d ![e](e.png)');
    expect(clearMarkdownFormatting('*a* b **c**')).toBe('a b c');
    expect(clearMarkdownFormatting('- [ ] task\n> quote\n1. item')).toBe('task\nquote\nitem');
  });
});

describe('image destinations', () => {
  it('matches only whole destinations', () => {
    const text = '![a](a.png) ![d](data.png) see a.png\n[ref]: a.png "t"\n<img src="a.png"> ![s](<a.png>)';
    expect(imageDestinationRanges(text, 'a.png').map((range) => text.slice(range.from - 2, range.to + 1)))
      .toEqual(['](a.png)', ': a.png ', '="a.png"', '(<a.png>']);
  });
});
