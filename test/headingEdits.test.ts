import { describe, expect, it } from 'vitest';
import { headingEdit, locateHeading, moveHeadingSectionEdit } from '../src/headingEdits.js';
import { analyzeDocument } from '../src/statistics.js';

function apply(text: string, change: { from: number; to: number; insert: string } | undefined): string {
  if (!change) return text;
  return text.slice(0, change.from) + change.insert + text.slice(change.to);
}

function first(text: string) {
  const heading = analyzeDocument(text).headings[0];
  if (!heading) throw new Error('no heading');
  return heading;
}

describe('heading edits', () => {
  it('renames, promotes and demotes ordinary ATX headings without trailing spaces', () => {
    const text = '## Title\nbody';
    expect(apply(text, headingEdit(text, first(text), 'rename', 'New'))).toBe('## New\nbody');
    expect(apply(text, headingEdit(text, first(text), 'promote'))).toBe('# Title\nbody');
    expect(apply(text, headingEdit(text, first(text), 'demote'))).toBe('### Title\nbody');
  });

  it('keeps indentation and closing sequences', () => {
    const text = '  ## Title ##  ';
    expect(apply(text, headingEdit(text, first(text), 'rename', 'Other'))).toBe('  ## Other ##  ');
    expect(apply(text, headingEdit(text, first(text), 'demote'))).toBe('  ### Title ##  ');
  });

  it('treats a hash at the end of a word as heading text', () => {
    expect(first('# C#').text).toBe('C#');
  });

  it('converts setext headings to ATX when changing their level', () => {
    const text = 'Title\r\n=====\r\nbody';
    expect(apply(text, headingEdit(text, first(text), 'demote'))).toBe('## Title\r\nbody');
    expect(apply(text, headingEdit(text, first(text), 'rename', 'Other'))).toBe('Other\r\n=====\r\nbody');
  });

  it('refuses to edit a line that is no longer a heading', () => {
    const text = 'plain line';
    expect(headingEdit(text, { level: 1, text: 'plain line', from: 0, to: 10 }, 'promote')).toBeUndefined();
  });

  it('locates headings by identity instead of stale or normalized offsets', () => {
    const before = '# A\n\n# B\n\n# B\n';
    const snapshot = analyzeDocument(before).headings;
    const after = 'intro\r\n\r\n# A\r\n\r\n# B\r\n\r\n# B\r\n';
    const current = analyzeDocument(after).headings;
    const located = locateHeading(current, snapshot, snapshot[2]!);
    expect(located?.from).toBe(after.lastIndexOf('# B'));
    expect(locateHeading(current, snapshot, { level: 1, text: 'Gone', from: 0, to: 0 })).toBeUndefined();
  });

  it('moves the final section without gluing headings together', () => {
    const text = '# A\na\n# B\nb';
    const headings = analyzeDocument(text).headings;
    expect(apply(text, moveHeadingSectionEdit(text, headings, 1, -1))).toBe('# B\nb\n# A\na');
    expect(apply(text, moveHeadingSectionEdit(text, headings, 0, 1))).toBe('# B\nb\n# A\na');
  });

  it('moves sections with their subsections in CRLF documents', () => {
    const text = '# A\r\n## A1\r\n# B\r\nb\r\n';
    const headings = analyzeDocument(text).headings;
    expect(apply(text, moveHeadingSectionEdit(text, headings, 2, -1))).toBe('# B\r\nb\r\n# A\r\n## A1\r\n');
    expect(moveHeadingSectionEdit(text, headings, 1, 1)).toBeUndefined();
  });
});
