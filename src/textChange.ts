import type { TextChange } from './protocol.js';

const isHighSurrogate = (text: string, index: number) => (text.charCodeAt(index) & 0xfc00) === 0xd800;
const isLowSurrogate = (text: string, index: number) => (text.charCodeAt(index) & 0xfc00) === 0xdc00;

/**
 * Returns the smallest single replacement that transforms before into after.
 * Characters such as emoji are never split: many share their first or last half,
 * and an editor that receives only the other half writes a broken character.
 */
export function findMinimalChange(before: string, after: string): TextChange {
  let from = 0;
  const limit = Math.min(before.length, after.length);
  while (from < limit && before.charCodeAt(from) === after.charCodeAt(from)) from++;
  if (from > 0 && isHighSurrogate(before, from - 1) && (isLowSurrogate(before, from) || isLowSurrogate(after, from))) from--;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > from && afterEnd > from && before.charCodeAt(beforeEnd - 1) === after.charCodeAt(afterEnd - 1)) {
    beforeEnd--;
    afterEnd--;
  }
  if (isLowSurrogate(before, beforeEnd)
    && (beforeEnd > 0 && isHighSurrogate(before, beforeEnd - 1) || afterEnd > 0 && isHighSurrogate(after, afterEnd - 1))) {
    beforeEnd++;
    afterEnd++;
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

/** More differing lines than this are treated as a rewrite of the whole region. */
const maxLineEdits = 800;

/**
 * Returns the separate changes that turn `before` into `after`, line by line.
 * One change spanning everything between the first and last difference would
 * also replace the untouched lines in between, and with them the caret.
 */
export function findTextChanges(before: string, after: string): TextChange[] {
  const whole = findMinimalChange(before, after);
  if (whole.from === whole.to && !whole.insert) return [];
  if (whole.from === whole.to || !whole.insert) return [whole];
  // Extend to complete lines, so that each side splits at real line starts.
  // `lastIndexOf` reads a negative position as 0 and would find a leading line break.
  const start = whole.from ? before.lastIndexOf('\n', whole.from - 1) + 1 : 0;
  const nextBreak = before.indexOf('\n', whole.to);
  const end = nextBreak < 0 ? before.length : nextBreak + 1;
  const oldLines = splitLines(before.slice(start, end));
  const newLines = splitLines(after.slice(start, end + after.length - before.length));
  const hunks = diffLines(oldLines, newLines)
    ?? (oldLines.length === newLines.length ? [{ oldFrom: 0, oldTo: oldLines.length, newFrom: 0, newTo: newLines.length }] : undefined);
  if (!hunks) return [whole];
  const changes: TextChange[] = [];
  let offset = start;
  let line = 0;
  const add = (oldText: string, newText: string) => {
    const change = findMinimalChange(oldText, newText);
    if (change.from !== change.to || change.insert) {
      changes.push({ from: offset + change.from, to: offset + change.to, insert: change.insert });
    }
    offset += oldText.length;
  };
  // One cell of a table row changes the padding of the others. Comparing words
  // keeps such changes apart, so that they do not collide with another cell.
  const addLine = (oldText: string, newText: string) => {
    const oldWords = splitWords(oldText);
    const newWords = splitWords(newText);
    const words = diffLines(oldWords, newWords);
    if (!words) { add(oldText, newText); return; }
    let word = 0;
    for (const hunk of words) {
      for (; word < hunk.oldFrom; word++) offset += oldWords[word]!.length;
      add(oldWords.slice(hunk.oldFrom, hunk.oldTo).join(''), newWords.slice(hunk.newFrom, hunk.newTo).join(''));
      word = hunk.oldTo;
    }
    for (; word < oldWords.length; word++) offset += oldWords[word]!.length;
  };
  for (const hunk of hunks) {
    for (; line < hunk.oldFrom; line++) offset += oldLines[line]!.length;
    if (hunk.oldTo - hunk.oldFrom === hunk.newTo - hunk.newFrom) {
      for (let index = 0; index < hunk.oldTo - hunk.oldFrom; index++) addLine(oldLines[hunk.oldFrom + index]!, newLines[hunk.newFrom + index]!);
    } else {
      add(oldLines.slice(hunk.oldFrom, hunk.oldTo).join(''), newLines.slice(hunk.newFrom, hunk.newTo).join(''));
    }
    line = hunk.oldTo;
  }
  return changes;
}

interface LineHunk { oldFrom: number; oldTo: number; newFrom: number; newTo: number }

function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/gu) ?? [];
}

function splitWords(line: string): string[] {
  return line.match(/\s+|\||[^\s|]+/gu) ?? [];
}

/** Myers' diff of lines or words. Returns `undefined` when the sides have too little in common. */
function diffLines(before: readonly string[], after: readonly string[]): LineHunk[] | undefined {
  const limit = Math.min(before.length + after.length, maxLineEdits);
  const furthest = new Int32Array(2 * limit + 3);
  const middle = limit + 1;
  const trace: Int32Array[] = [];
  for (let edits = 0; edits <= limit; edits++) {
    trace.push(furthest.slice(middle - edits - 1, middle + edits + 2));
    for (let diagonal = -edits; diagonal <= edits; diagonal += 2) {
      const down = diagonal === -edits
        || (diagonal !== edits && furthest[middle + diagonal - 1]! < furthest[middle + diagonal + 1]!);
      let x = down ? furthest[middle + diagonal + 1]! : furthest[middle + diagonal - 1]! + 1;
      while (x < before.length && x - diagonal < after.length && before[x] === after[x - diagonal]) x++;
      furthest[middle + diagonal] = x;
      if (x >= before.length && x - diagonal >= after.length) return collectHunks(trace, before.length, after.length);
    }
  }
  return undefined;
}

function collectHunks(trace: readonly Int32Array[], oldLength: number, newLength: number): LineHunk[] {
  const hunks: LineHunk[] = [];
  let x = oldLength;
  let y = newLength;
  for (let edits = trace.length - 1; edits > 0; edits--) {
    const furthest = trace[edits]!;
    const at = (diagonal: number) => furthest[diagonal + edits + 1]!;
    const diagonal = x - y;
    const down = diagonal === -edits || (diagonal !== edits && at(diagonal - 1) < at(diagonal + 1));
    const previousX = down ? at(diagonal + 1) : at(diagonal - 1);
    const previousY = previousX - (down ? diagonal + 1 : diagonal - 1);
    const next = hunks[0];
    const step = { oldFrom: previousX, oldTo: down ? previousX : previousX + 1, newFrom: previousY, newTo: down ? previousY + 1 : previousY };
    if (next && next.oldFrom === step.oldTo && next.newFrom === step.newTo) {
      next.oldFrom = step.oldFrom;
      next.newFrom = step.newFrom;
    } else {
      hunks.unshift(step);
    }
    x = previousX;
    y = previousY;
  }
  return hunks;
}

export interface RebasedChanges {
  /** The other side's changes, expressed against the local text. */
  remote: TextChange[];
  /** The local changes, expressed against the other side's text. */
  local: TextChange[];
}

/**
 * Like `rebaseLocalChange`, for edits in several places at once, such as a
 * formatter that changes lines above and below the one being typed in.
 */
export function rebaseLocalChanges(base: string, local: string, remote: string): RebasedChanges | undefined {
  const localChanges = findTextChanges(base, local);
  const remoteChanges = findTextChanges(base, remote);
  const conflicts = localChanges.some((mine) => remoteChanges.some((theirs) => (
    mine.from === mine.to && theirs.from === theirs.to
      ? mine.from === theirs.from
      : mine.to > theirs.from && theirs.to > mine.from
  )));
  if (conflicts) return undefined;
  const shift = (changes: readonly TextChange[], others: readonly TextChange[]) => changes.map((change) => {
    let by = 0;
    for (const other of others) {
      if (other.to <= change.from) {
        by += other.insert.length - (other.to - other.from);
      }
    }
    return { from: change.from + by, to: change.to + by, insert: change.insert };
  });
  return { remote: shift(remoteChanges, localChanges), local: shift(localChanges, remoteChanges) };
}
