import { describe, expect, it } from 'vitest';
import { applyTextChange, rebaseLocalChange } from '../src/textChange.js';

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
