import type { TextChange } from './protocol.js';

/** Returns the smallest single replacement that transforms before into after. */
export function findMinimalChange(before: string, after: string): TextChange {
  let from = 0;
  const limit = Math.min(before.length, after.length);
  while (from < limit && before.charCodeAt(from) === after.charCodeAt(from)) from++;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > from && afterEnd > from && before.charCodeAt(beforeEnd - 1) === after.charCodeAt(afterEnd - 1)) {
    beforeEnd--;
    afterEnd--;
  }
  return { from, to: beforeEnd, insert: after.slice(from, afterEnd) };
}

export function applyTextChange(source: string, change: TextChange): string {
  return source.slice(0, change.from) + change.insert + source.slice(change.to);
}

export interface RebasedChange {
  /** The other side's change, expressed against the local text. */
  remote: TextChange;
  /** The local change, expressed against the other side's text. */
  local: TextChange;
}

/**
 * Three-way rebase of one local edit over one concurrent remote edit that
 * both started from `base`. Returns `undefined` when the edits touch the same
 * text, in which case the caller has a real conflict to resolve.
 */
export function rebaseLocalChange(base: string, local: string, remote: string): RebasedChange | undefined {
  const localChange = findMinimalChange(base, local);
  const remoteChange = findMinimalChange(base, remote);
  const delta = (change: TextChange) => change.insert.length - (change.to - change.from);
  const shift = (change: TextChange, by: number): TextChange => ({ from: change.from + by, to: change.to + by, insert: change.insert });
  const isEmpty = (change: TextChange) => change.from === change.to && !change.insert;
  if (isEmpty(localChange) || isEmpty(remoteChange)) return { remote: remoteChange, local: localChange };
  // Two insertions at the same point have no defined order.
  const sameInsertionPoint = localChange.from === localChange.to && remoteChange.from === remoteChange.to
    && localChange.from === remoteChange.from;
  if (sameInsertionPoint) return undefined;
  if (remoteChange.to <= localChange.from) {
    return { remote: remoteChange, local: shift(localChange, delta(remoteChange)) };
  }
  if (localChange.to <= remoteChange.from) {
    return { remote: shift(remoteChange, delta(localChange)), local: localChange };
  }
  return undefined;
}

/**
 * Merges an edit made in an embedded block editor with whatever the document
 * now holds for that block. `base` is the text the block editor started from.
 * Non-overlapping changes are combined; overlapping ones report a conflict and
 * keep the document's text.
 */
export function mergeBlockEdit(base: string, local: string, current: string): { text: string; conflict: boolean } {
  if (current === base || current === local) return { text: local, conflict: false };
  if (local === base) return { text: current, conflict: false };
  const rebased = rebaseLocalChange(base, local, current);
  if (!rebased) return { text: current, conflict: true };
  return { text: applyTextChange(current, rebased.local), conflict: false };
}
