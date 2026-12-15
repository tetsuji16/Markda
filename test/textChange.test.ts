import { describe, expect, it } from 'vitest';
import { applyTextChange, mergeBlockEdit, rebaseLocalChange } from '../src/textChange.js';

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
