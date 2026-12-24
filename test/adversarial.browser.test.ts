/// <reference types="@vitest/browser/providers/playwright" />

import { userEvent } from '@vitest/browser/context';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorToHostMessage } from '../src/protocol.js';

const settings = {
  contentWidth: 520, autoPairMarkdown: true, typewriterKeepCentered: true, previewUpdateDelay: 500,
  liveTableMaxCells: 600, themeMode: 'auto' as const,
  markdown: { math: true, diagrams: false, html: true, breaks: false },
  theme: { light: 'paper', dark: 'midnight' },
  security: { allowRemoteResources: 'never' as const, allowUnsafeHtml: true },
};
const initialization = {
  type: 'initialize', uri: 'file:///adversarial.md', resourceBaseUri: 'http://localhost/',
  themeBaseUri: 'http://localhost/', version: 1, settings,
};
const filler = (count: number) => Array.from({ length: count }, (_, index) => `Paragraph ${index}`).join('\n\n');
const wait = (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); });
const undoKey = '{Control>}z{/Control}';
const redoKey = '{Control>}y{/Control}';
const saveKey = '{Control>}s{/Control}';

const posted: EditorToHostMessage[] = [];
let view: ReturnType<typeof import('../src/webview/main.js')['__getEditorView']>;
let version = 1;

function send(message: object): void {
  window.dispatchEvent(new MessageEvent('message', { data: message }));
}

async function open(text: string): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur();
  await wait(30);
  version = 1;
  send({ ...initialization, text });
  view.dispatch({ selection: { anchor: 0 } });
  view.scrollDOM.scrollTop = 0;
  await wait(250);
  posted.length = 0;
}

const lastEdit = () => posted.filter((message) => message.type === 'edit').at(-1)!;
const text = () => view.state.doc.toString();

function caretToEnd(element: HTMLElement): void {
  element.focus({ preventScroll: true });
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    element.setSelectionRange(element.value.length, element.value.length);
    return;
  }
  window.getSelection()!.selectAllChildren(element);
  window.getSelection()!.collapseToEnd();
}

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  (globalThis as typeof globalThis & { __markdaInitial?: unknown }).__markdaInitial = { ...initialization, text: '' };
  vi.stubGlobal('acquireVsCodeApi', () => ({
    getState: () => undefined, setState: vi.fn(), postMessage: (message: EditorToHostMessage) => { posted.push(message); },
  }));
  view = (await import('../src/webview/main.js')).__getEditorView();
  await wait(200);
});

beforeEach(() => { posted.length = 0; });

describe('text on its way to the host', () => {
  it('keeps every character and the caret across two quick saves', async () => {
    await open('');
    view.focus();
    await userEvent.keyboard('a');
    await wait(30);
    const first = lastEdit() as Extract<EditorToHostMessage, { type: 'edit' }>;
    await userEvent.keyboard('b');
    await userEvent.keyboard(saveKey);
    await userEvent.keyboard('c');
    await userEvent.keyboard(saveKey);
    send({ type: 'documentChanged', version: ++version, sourceTransactionId: first.transactionId });
    send({ type: 'documentChanged', version: ++version, text: 'ab' });
    expect(text()).toBe('abc');
    expect(view.state.selection.main.head).toBe(3);
    send({ type: 'documentChanged', version: ++version, text: 'abc' });
    await userEvent.keyboard('d');
    expect(text()).toBe('abcd');
    await wait(30);
    expect(lastEdit()).toMatchObject({ baseVersion: version, changes: [{ from: 3, to: 3, insert: 'd' }] });
  });

  it('keeps text typed after the tail was sent while the tab was hidden', async () => {
    await open('');
    view.focus();
    await userEvent.keyboard('a');
    await wait(30);
    await userEvent.keyboard('b');
    window.dispatchEvent(new Event('pagehide'));
    expect(posted.some((message) => message.type === 'finalSync')).toBe(true);
    view.focus();
    await userEvent.keyboard('c');
    // Both answers were dropped while hidden; the host sends its text instead.
    version += 2;
    send({ type: 'documentChanged', version, text: 'ab', refresh: true });
    await wait(30);
    expect(text()).toBe('abc');
    expect(view.state.selection.main.head).toBe(3);
  });

  it('never sends half of a surrogate pair', async () => {
    await open('| a | b |\n| --- | --- |\n| 😀 | x |');
    const cell = view.dom.querySelector<HTMLElement>('td')!;
    cell.focus();
    cell.textContent = '😃';
    cell.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await wait(200);
    const edit = lastEdit() as Extract<EditorToHostMessage, { type: 'edit' }>;
    expect(edit.changes.map((change) => change.insert).join('')).toContain('😃');
  });
});

describe('changes from outside while a block is being edited', () => {
  const table = '| a | b |\n| --- | --- |\n| cc | dd |';

  it('keeps the cell when lines above and right below the table change', async () => {
    await open(`intro\n\n${table}\n\nend`);
    const cell = view.dom.querySelector<HTMLElement>('td')!;
    caretToEnd(cell);
    send({ type: 'documentChanged', version: ++version, text: `intro that is much longer now\n\n${table}\n\nthe end` });
    await wait(100);
    expect(document.activeElement).toBe(cell);
  });

  it('shows a change at the end of the block when text above gets shorter', async () => {
    await open(`a long introduction\n\n${table}\n\nend`);
    caretToEnd(view.dom.querySelector<HTMLElement>('td')!);
    send({ type: 'documentChanged', version: ++version, text: `a\n\n${table.replace('dd', 'dX')}\n\nend` });
    await wait(150);
    expect(Array.from(view.dom.querySelectorAll('td')).map((cell) => cell.textContent)).toEqual(['cc', 'dX']);
  });

  it.each([
    ['cell', table, 'td', 'ccq', table.replace('dd', 'dX'), 'dX'],
    ['code block', '```js\none\ntwo\n```', '.markda-fenced-code code', 'twoq', '```js\nONE\ntwo\n```', 'ONE'],
    ['callout', '> [!NOTE]\n> one\n>\n> two', '.markda-callout-content', 'twoq', '> [!NOTE]\n> ONE\n>\n> two', 'ONE'],
  ])('keeps the last character typed in a %s when the same block changes', async (_name, source, selector, typed, outside, theirs) => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => { errors.push(event.message); event.preventDefault(); };
    window.addEventListener('error', onError);
    await open(`intro\n\n${source}\n\nend`);
    caretToEnd(view.dom.querySelector<HTMLElement>(selector)!);
    await userEvent.keyboard('q');
    // Before the edit is written back.
    send({ type: 'documentChanged', version: ++version, text: `intro\n\n${outside}\n\nend` });
    await wait(300);
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);
    expect(text()).toContain(theirs);
    expect(text()).toContain(typed);
  });

  it('returns to the same cell, but not to another one that took its place', async () => {
    await open(`intro\n\n${table}\n\nend`);
    caretToEnd(view.dom.querySelector<HTMLElement>('td')!);
    send({ type: 'documentChanged', version: ++version, text: `intro\n\n${table.replace('dd', 'dX')}\n\nend` });
    await wait(150);
    expect(document.activeElement).toBe(view.dom.querySelector('td'));
    await userEvent.keyboard('q');
    await wait(150);
    expect(text()).toContain('ccq');
    send({ type: 'documentChanged', version: ++version, text: `intro\n\n${table.replace('| cc', '| new | row |\n| ccq')}\n\nend` });
    await wait(150);
    await userEvent.keyboard('z');
    await wait(150);
    expect(text()).toContain('| new ');
    expect(text()).not.toContain('z');
  });

  it('writes to the right reference definition after text above it grew', async () => {
    await open('intro\n\n[one]: https://one.example\n\n[two]: https://two.example\n\nend');
    view.focus();
    view.dispatch({ changes: { from: 0, insert: 'typed text that is longer than a definition ' }, selection: { anchor: 3 } });
    await wait(100);
    const input = Array.from(view.dom.querySelectorAll<HTMLInputElement>('.markda-reference-definition input'))
      .find((candidate) => candidate.value === 'https://two.example')!;
    input.focus();
    input.value = 'https://changed.example';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(100);
    expect(text()).toContain('[one]: https://one.example');
    expect(text()).toContain('[two]: https://changed.example');
  });
});

describe('undo', () => {
  it('returns to the paragraph when one step changed text and a table', async () => {
    await open('intro word\n\n| a | b |\n| --- | --- |\n| word | dd |\n\nend');
    view.focus();
    const from = text().indexOf('word |');
    view.dispatch({ selection: { anchor: 5 } });
    view.dispatch({ changes: [{ from: 6, to: 10, insert: 'WORD' }, { from, to: from + 4, insert: 'WORD' }] });
    await wait(100);
    await userEvent.keyboard(undoKey);
    await wait(100);
    expect(document.activeElement).toBe(view.contentDOM);
  });

  it('can go back and forth several times in a paragraph', async () => {
    await open('intro\n\nend');
    view.focus();
    view.dispatch({ selection: { anchor: 5 } });
    for (const character of '123') { await userEvent.keyboard(character); await wait(650); }
    for (let round = 0; round < 3; round++) await userEvent.keyboard(undoKey);
    expect(text()).toBe('intro\n\nend');
    for (let round = 0; round < 3; round++) await userEvent.keyboard(redoKey);
    expect(text()).toBe('intro123\n\nend');
    await userEvent.keyboard('Z');
    expect(text()).toBe('intro123Z\n\nend');
  });

  it('does not send typing in front of an image', async () => {
    await open('# Title\n\nintro\n\n![alt](https://example.com/x.png)\n\nend');
    view.focus();
    const line = view.state.doc.toString().indexOf('alt');
    view.dispatch({ changes: { from: line, to: line + 3, insert: 'other' } });
    await wait(100);
    await userEvent.keyboard(undoKey);
    await wait(150);
    await userEvent.keyboard('Z');
    await wait(150);
    expect(text()).toContain('\n![');
    expect(text().startsWith('# Title')).toBe(true);
  });

  it('does not scroll for a rule that is already on screen', async () => {
    await open(`${filler(30)}\n\n---\n\n${filler(30)}`);
    const { EditorView } = await import('@codemirror/view');
    const at = text().indexOf('---');
    view.focus();
    view.dispatch({ selection: { anchor: at - 2 }, effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 100 }) });
    await wait(150);
    view.dispatch({ changes: { from: at + 3, insert: '--' } });
    await wait(100);
    const before = view.scrollDOM.scrollTop;
    await userEvent.keyboard(undoKey);
    await wait(200);
    expect(Math.abs(view.scrollDOM.scrollTop - before)).toBeLessThanOrEqual(30);
  });
});

describe('undo in a block that opens its editor on demand', () => {
  it('keeps typing out of the heading and the image after an image was edited', async () => {
    await open('# Title\n\nintro\n\n![alt](https://example.com/x.png)\n\nend');
    const input = Array.from(view.dom.querySelectorAll<HTMLInputElement>('.markda-selectable-block input')).find(({ value }) => value === 'alt')!;
    input.closest('.markda-selectable-block')!.querySelector<HTMLElement>('.markda-image-controls button')!.click();
    await wait(50);
    caretToEnd(input);
    input.value = 'other';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(100);
    expect(text()).toContain('![other]');
    view.focus();
    await wait(50);
    await userEvent.keyboard(undoKey);
    await wait(150);
    await userEvent.keyboard('Z');
    await wait(150);
    expect(text().startsWith('# Title')).toBe(true);
    expect(text()).toMatch(/\n!\[alt[^\]]*\]\(https:\/\/example\.com\/x\.png\)\n/u);
  });
});

describe('fast clicks', () => {
  function tap(element: Element, options: MouseEventInit = {}): void {
    const box = element.getBoundingClientRect();
    const point = { bubbles: true, cancelable: true, button: 0, detail: 1, clientX: box.left + 3, clientY: box.top + box.height / 2, ...options };
    element.dispatchEvent(new PointerEvent('pointerdown', point));
    element.dispatchEvent(new MouseEvent('mousedown', { ...point, buttons: 1 }));
    element.dispatchEvent(new MouseEvent('mouseup', point));
    element.dispatchEvent(new MouseEvent('click', point));
  }

  it('on a table of contents entry goes to the heading', async () => {
    await open(`[toc]\n\n${filler(60)}\n\n## Target\n\n${filler(60)}`);
    const entry = Array.from(view.dom.querySelectorAll<HTMLElement>('.markda-selectable-block *'))
      .filter((element) => element.textContent?.trim() === 'Target').at(-1)!;
    tap(entry);
    await wait(400);
    const heading = view.coordsAtPos(text().indexOf('## Target'));
    const frame = view.scrollDOM.getBoundingClientRect();
    expect(heading).not.toBeNull();
    expect(heading!.top).toBeGreaterThan(frame.top);
    expect(heading!.bottom).toBeLessThan(frame.bottom);
  });
});

describe('links after typing above them', () => {
  it('in a table of contents still lead to their heading', async () => {
    await open(`[toc]\n\nintro\n\n${filler(60)}\n\n## Target\n\n${filler(60)}`);
    view.dispatch({ changes: { from: text().indexOf('intro'), insert: 'x'.repeat(300) } });
    await wait(300);
    Array.from(view.dom.querySelectorAll<HTMLElement>('.markda-live-toc button')).at(-1)!.click();
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe('## Target');
  });
});

describe('a code block', () => {
  it('keeps an empty last line when another line is edited', async () => {
    await open('intro\n\n```js\nlet a\n\n```\n\nend');
    const code = view.dom.querySelector<HTMLElement>('.markda-fenced-code code')!;
    code.focus();
    window.getSelection()!.collapse(code, 0);
    await userEvent.keyboard('x');
    await wait(200);
    expect(text()).toBe('intro\n\n```js\nxlet a\n\n```\n\nend');
  });
});

describe('the outline and status', () => {
  it('are sent again when the tab is shown again', async () => {
    await open('# One\n\n## Two');
    await wait(300);
    posted.length = 0;
    send({ type: 'documentChanged', version, text: '# One\n\n## Two', refresh: true });
    send({ type: 'configurationChanged', settings });
    await wait(400);
    expect(posted.filter((message) => message.type === 'outline').at(-1)).toMatchObject({ headings: [{ text: 'One' }, { text: 'Two' }] });
  });
});
