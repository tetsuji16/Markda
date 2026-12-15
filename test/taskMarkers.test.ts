import MarkdownIt from 'markdown-it';
import taskLists from 'markdown-it-task-lists';
import { describe, expect, it } from 'vitest';
import { tagTaskMarkers } from '../src/taskMarkers.js';

function markers(source: string): { offsets: number[]; html: string } {
  const renderer = new MarkdownIt({ html: true }).use(taskLists, { enabled: true, label: true });
  const environment = {};
  const tokens = renderer.parse(source, environment);
  const offsets = tagTaskMarkers(tokens, source, 'data-task');
  return { offsets, html: renderer.renderer.render(tokens, renderer.options, environment) };
}

function marked(source: string, offsets: number[]): string[] {
  return offsets.map((offset) => source.slice(offset - 1, offset + 2));
}

describe('tagTaskMarkers', () => {
  it('maps every rendered checkbox to its own marker', () => {
    const source = [
      '- [ ] first',
      '',
      '> - [x] quoted',
      '',
      '1. [ ] ordered',
      '   - [X] nested',
      '',
      '~~~',
      '- [ ] in a tilde fence',
      '~~~',
      '',
      '    - [ ] indented code',
      '',
      '````md',
      '```',
      '- [ ] still fenced',
      '````',
      '',
      '- [x] last',
    ].join('\n');
    const { offsets, html } = markers(source);
    expect(offsets).toHaveLength(5);
    expect(marked(source, offsets)).toEqual(['[ ]', '[x]', '[ ]', '[X]', '[x]']);
    const lines = offsets.map((offset) => source.slice(0, offset).split('\n').length);
    expect(lines).toEqual([1, 3, 5, 6, 19]);
    expect(html.match(/data-task="\d+"/gu)).toEqual(['data-task="0"', 'data-task="1"', 'data-task="2"', 'data-task="3"', 'data-task="4"']);
  });

  it('handles Windows line endings', () => {
    const source = '- [ ] a\r\n- [x] b\r\n';
    const { offsets } = markers(source);
    expect(marked(source, offsets)).toEqual(['[ ]', '[x]']);
  });
});
