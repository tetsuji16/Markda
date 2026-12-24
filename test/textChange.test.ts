import { describe, expect, it } from 'vitest';
import type { TextChange } from '../src/protocol.js';
import { applyTextChange, findMinimalChange, findTextChanges, mergeBlockEdit, rebaseLocalChange, rebaseLocalChanges } from '../src/textChange.js';

describe('rebaseLocalChange', () => {
  it('keeps unsent local input when an external edit lands elsewhere', () => {
    const base = 'alpha\nbeta\ngamma';
    const local = 'alpha!\nbeta\ngamma';
    const remote = 'alpha\nbeta\nGAMMA';
    const rebased = rebaseLocalChange(base, local, remote);
    expect(rebased).toBeDefined();
    expect(applyTextChange(local, rebased!.remote)).toBe('alpha!\nbeta\nGAMMA');
    expect(applyTextChange(remote, rebased!.local)).toBe('alpha!\nbeta\nGAMMA');
  });

  it('handles a remote edit before the local edit', () => {
    const rebased = rebaseLocalChange('one two', 'one two three', 'zero one two');
    expect(applyTextChange('zero one two', rebased!.local)).toBe('zero one two three');
    expect(applyTextChange('one two three', rebased!.remote)).toBe('zero one two three');
  });

  it('reports overlapping edits as a conflict', () => {
    expect(rebaseLocalChange('abc', 'aXc', 'aYc')).toBeUndefined();
    expect(rebaseLocalChange('ab', 'aXb', 'aYb')).toBeUndefined();
  });
});

describe('mergeBlockEdit', () => {
  it('keeps a change made elsewhere while the block was being edited', () => {
    expect(mergeBlockEdit('a\nb\nc', 'a\nb\nc!', 'A\nb\nc')).toEqual({ text: 'A\nb\nc!', conflict: false });
  });

  it('uses the local text when nothing else changed', () => {
    expect(mergeBlockEdit('one', 'one two', 'one')).toEqual({ text: 'one two', conflict: false });
  });

  it('reports overlapping edits and keeps the document text', () => {
    expect(mergeBlockEdit('value = 1', 'value = 2', 'value = 3')).toEqual({ text: 'value = 3', conflict: true });
  });
});

/** Changes are in document order, so apply the last one first. */
const applyAll = (text: string, changes: readonly TextChange[]) => [...changes].reverse().reduce(applyTextChange, text);

/** Small deterministic generator, so a failure can be repeated. */
function createRandom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor(state / 65536) % below;
  };
}

function randomEdit(lines: readonly string[], random: (below: number) => number): string {
  const result = [...lines];
  for (let count = random(4); count >= 0; count--) {
    const at = random(result.length + 1);
    const action = random(4);
    if (action === 0) result.splice(at, 0, `new ${random(5)}`);
    else if (action === 1) result.splice(at, 1);
    else if (action === 2 && result[at] !== undefined) result[at] += ' x';
    else if (result[at] !== undefined) result[at] = result[at]!.slice(1);
  }
  return result.join('\n');
}

describe('characters outside the basic plane', () => {
  it('are replaced whole', () => {
    // These pairs share their first and their last half, respectively.
    expect(findMinimalChange('a😀b', 'a😃b')).toEqual({ from: 1, to: 3, insert: '😃' });
    expect(findMinimalChange('a\u{1F600}b', 'a\u{1FA00}b')).toEqual({ from: 1, to: 3, insert: '\u{1FA00}' });
    expect(findMinimalChange('😀', '😀😃')).toEqual({ from: 2, to: 2, insert: '😃' });
    expect(findMinimalChange('😀😃', '😃')).toEqual({ from: 0, to: 2, insert: '' });
  });

  it('are never split by any change', () => {
    const random = createRandom(23);
    const characters = ['😀', '😃', '\u{1FA00}', 'a', 'b', '\n', '日'];
    const word = () => Array.from({ length: random(7) }, () => characters[random(characters.length)]).join('');
    const whole = (value: string) => !/\p{Surrogate}/u.test(value);
    for (let round = 0; round < 20_000; round++) {
      const before = word();
      const after = word();
      for (const change of [findMinimalChange(before, after), ...findTextChanges(before, after)]) {
        const parts = [before.slice(0, change.from), before.slice(change.from, change.to), change.insert];
        expect({ before, after, parts, whole: parts.every(whole) }).toMatchObject({ whole: true });
      }
      expect(applyTextChange(before, findMinimalChange(before, after))).toBe(after);
      expect(applyAll(before, findTextChanges(before, after))).toBe(after);
    }
  });
});

describe('findTextChanges', () => {
  it('leaves the lines between two changed lines alone', () => {
    expect(findTextChanges('a  \nb\nc  \nd', 'a\nb\nc\nd')).toEqual([
      { from: 1, to: 3, insert: '' }, { from: 7, to: 9, insert: '' },
    ]);
  });

  it('handles insertions, deletions, and rewrites', () => {
    expect(findTextChanges('same', 'same')).toEqual([]);
    expect(findTextChanges('', 'a\nb')).toEqual([{ from: 0, to: 0, insert: 'a\nb' }]);
    expect(findTextChanges('a\nb', '')).toEqual([{ from: 0, to: 3, insert: '' }]);
    const before = Array.from({ length: 2_000 }, (_, index) => `old ${index}`).join('\n');
    const after = Array.from({ length: 1_500 }, (_, index) => `new ${index}`).join('\n');
    expect(applyAll(before, findTextChanges(before, after))).toBe(after);
  });

  it('always turns the first text into the second', () => {
    const random = createRandom(7);
    for (let round = 0; round < 3_000; round++) {
      const lines = Array.from({ length: random(9) }, () => `line ${random(4)}`);
      const before = lines.join('\n');
      const after = randomEdit(lines, random);
      const changes = findTextChanges(before, after);
      expect(applyAll(before, changes)).toBe(after);
      changes.slice(1).forEach((change, index) => expect(change.from).toBeGreaterThanOrEqual(changes[index]!.to));
    }
  });
});

describe('rebaseLocalChanges', () => {
  it('keeps typing between two lines that were changed elsewhere', () => {
    const rebased = rebaseLocalChanges('a  \nb\nc  ', 'a  \nbX\nc  ', 'a\nb\nc')!;
    expect(applyAll('a\nb\nc', rebased.local)).toBe('a\nbX\nc');
    expect(applyAll('a  \nbX\nc  ', rebased.remote)).toBe('a\nbX\nc');
  });

  it('reports overlapping edits', () => {
    expect(rebaseLocalChanges('abc', 'aXc', 'aYc')).toBeUndefined();
    expect(rebaseLocalChanges('ab', 'aXb', 'aYb')).toBeUndefined();
  });

  it('gives both sides the same text', () => {
    const random = createRandom(11);
    let merged = 0;
    for (let round = 0; round < 3_000; round++) {
      const lines = Array.from({ length: 3 + random(12) }, (_, index) => `line ${index}`);
      const local = randomEdit(lines, random);
      const remote = randomEdit(lines, random);
      const rebased = rebaseLocalChanges(lines.join('\n'), local, remote);
      if (!rebased) continue;
      merged++;
      expect(applyAll(remote, rebased.local)).toBe(applyAll(local, rebased.remote));
    }
    expect(merged).toBeGreaterThan(300);
  });
});

describe('documents of any shape', () => {
  it('starting with an empty line keep their text', () => {
    const before = '\nold\nsame\nlast';
    const after = 'new\n\nsame\nchanged';
    expect(applyAll(before, findTextChanges(before, after))).toBe(after);
  });

  it('end up the same on both sides after a merge', () => {
    const random = createRandom(31);
    const characters = ['a', 'b', ' ', '\n', '\n', '😀', '😃'];
    const edit = (value: string) => {
      const units = Array.from(value);
      for (let count = random(3); count >= 0; count--) {
        units.splice(random(units.length + 1), random(3), ...Array.from({ length: random(3) }, () => characters[random(characters.length)]!));
      }
      return units.join('');
    };
    let merged = 0;
    for (let round = 0; round < 20_000; round++) {
      const base = Array.from({ length: random(24) }, () => characters[random(characters.length)]!).join('');
      const local = edit(base);
      const remote = edit(base);
      const rebased = rebaseLocalChanges(base, local, remote);
      if (!rebased) continue;
      merged++;
      expect(applyAll(remote, rebased.local)).toBe(applyAll(local, rebased.remote));
    }
    expect(merged).toBeGreaterThan(3_000);
  });
});
