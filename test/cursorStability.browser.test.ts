/// <reference types="@vitest/browser/providers/playwright" />

import { cdp, userEvent } from '@vitest/browser/context';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorToHostMessage, HostToEditorMessage } from '../src/protocol.js';

const settings = {
  contentWidth: 520,
  autoPairMarkdown: true,
  typewriterKeepCentered: true,
  previewUpdateDelay: 500,
  liveTableMaxCells: 600,
  themeMode: 'auto' as const,
  markdown: { math: true, diagrams: false, html: true, breaks: false },
  theme: { light: 'paper', dark: 'midnight' },
  security: { allowRemoteResources: 'never' as const, allowUnsafeHtml: true },
};
const initialization = {
  type: 'initialize', uri: 'file:///cursor-stability.md', resourceBaseUri: 'http://localhost/',
  themeBaseUri: 'http://localhost/', version: 1, settings,
};

const posted: EditorToHostMessage[] = [];
let view: ReturnType<typeof import('../src/webview/main.js')['__getEditorView']>;
let version = 1;

const wait = (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); });

function send(message: Partial<HostToEditorMessage> & { type: string }): void {
  window.dispatchEvent(new MessageEvent('message', { data: message }));
}

async function open(text: string): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur();
  await wait(30);
  version = 1;
  send({ ...initialization, text } as never);
  await wait(250);
  posted.length = 0;
}

/** Another program (a formatter, a second editor) changed the document. */
function changeOutside(text: string): void {
  send({ type: 'documentChanged', version: ++version, text } as never);
}

const edits = () => posted.filter((message) => message.type === 'edit');

function acknowledge(): void {
  const edit = edits().at(-1) as Extract<EditorToHostMessage, { type: 'edit' }>;
  send({ type: 'documentChanged', version: ++version, sourceTransactionId: edit.transactionId } as never);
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

describe('caret stays in the block that is being edited', () => {
  beforeEach(() => { posted.length = 0; });

  const blocks: [name: string, source: string, selector: string, expected: string][] = [
    ['table cell', '| a | b |\n| --- | --- |\n| cc | dd |', 'td', 'ccxyz'],
    ['fenced code', '```js\nlet a\n```', '.markda-fenced-code code', 'let axyz'],
    ['indented code', '    let a', '.markda-selectable-block code', 'let axyz'],
    ['callout', '> [!NOTE]\n> hello', '.markda-callout-content', 'helloxyz'],
    ['footnote', '[^1]: hello', '.markda-footnote-definition-content', 'helloxyz'],
    ['HTML block', '<div>hello</div>', '.markda-html-block-content', 'helloxyz'],
  ];
  for (const position of ['in the middle', 'at the end'] as const) {
    it.each(blocks)(`%s ${position} of the document`, async (_name, source, selector, expected) => {
      await open(position === 'at the end' ? `intro\n\n${source}` : `intro\n\n${source}\n\nend`);
      const element = view.dom.querySelector<HTMLElement>(selector)!;
      element.focus();
      window.getSelection()!.selectAllChildren(element);
      window.getSelection()!.collapseToEnd();
      for (const character of 'xyz') {
        await userEvent.keyboard(character);
        // Longer than the commit delay, so every character is written separately.
        await wait(150);
      }
      expect(element.isConnected).toBe(true);
      expect(document.activeElement).toBe(element);
      expect(view.state.doc.toString()).toContain(expected);
    });
  }

  it('shows the restored text after undo and the new text after leaving the block', async () => {
    await open('intro\n\n| a | b |\n| --- | --- |\n| cc | dd |\n\nend');
    const cell = () => view.dom.querySelector<HTMLElement>('td')!;
    cell().focus();
    window.getSelection()!.selectAllChildren(cell());
    window.getSelection()!.collapseToEnd();
    await userEvent.keyboard('x');
    await wait(150);
    await userEvent.keyboard('{Control>}z{/Control}');
    await wait(150);
    expect(view.state.doc.toString()).toContain('| cc');
    expect(view.state.doc.toString()).not.toContain('ccx');
    expect(cell().textContent).toBe('cc');
  });

  it('renders a formula again after its source was edited', async () => {
    await open('intro\n\n$$\nq\n$$\n\nend');
    view.dom.querySelector<HTMLElement>('.markda-block-math')!.click();
    const source = view.dom.querySelector<HTMLTextAreaElement>('.markda-block-math-wrap textarea')!;
    expect(document.activeElement).toBe(source);
    source.setSelectionRange(1, 1);
    await userEvent.keyboard('w');
    await wait(150);
    await userEvent.keyboard('v');
    await wait(150);
    expect(document.activeElement).toBe(source);
    source.blur();
    await wait(300);
    expect(view.dom.querySelector('.markda-block-math')!.textContent).toContain('qwv');
  });

  it('keeps the caret when moving to another cell right after typing', async () => {
    await open('intro\n\n| a | b |\n| --- | --- |\n| cc | dd |\n\nend');
    const [first, second] = Array.from(view.dom.querySelectorAll<HTMLElement>('td'));
    await userEvent.click(first!);
    await userEvent.keyboard('x');
    await userEvent.click(second!);
    await wait(150);
    expect(document.activeElement).toBe(second);
    await userEvent.keyboard('y');
    await wait(150);
    expect(document.activeElement).toBe(second);
  });

  it('keeps editing a code block when text above it changes outside the editor', async () => {
    await open('intro  \n\n```js\nlet a\n```\n\nend');
    const code = view.dom.querySelector<HTMLElement>('.markda-fenced-code code')!;
    code.focus();
    window.getSelection()!.selectAllChildren(code);
    window.getSelection()!.collapseToEnd();
    changeOutside('intro\n\n```js\nlet a\n```\n\nend');
    await wait(100);
    expect(document.activeElement).toBe(code);
    await userEvent.keyboard('x');
    await wait(150);
    expect(document.activeElement).toBe(code);
    expect(view.state.doc.toString()).toBe('intro\n\n```js\nlet ax\n```\n\nend');
  });

  it('rebuilds a table that was changed outside the editor', async () => {
    await open('intro\n\n| a | b |\n| --- | --- |\n| cc | dd |\n\nend');
    view.dom.querySelector<HTMLElement>('td')!.focus();
    changeOutside('intro\n\n| a | b |\n| --- | --- |\n| new | row |\n| cc | dd |\n\nend');
    await wait(150);
    expect(Array.from(view.dom.querySelectorAll('td')).map((cell) => cell.textContent)).toEqual(['new', 'row', 'cc', 'dd']);
  });
});

describe('caret stays on its text when the document changes around it', () => {
  it('follows its line when trailing spaces are trimmed before and after it', async () => {
    const lines = Array.from({ length: 30 }, (_, index) => `Line ${index}`);
    lines[2] += '   ';
    lines[25] += '   ';
    await open(lines.join('\n'));
    view.focus();
    const target = view.state.doc.line(15).from + 3;
    view.dispatch({ selection: { anchor: target } });
    changeOutside(lines.map((line) => line.trimEnd()).join('\n'));
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    expect([line.number, view.state.selection.main.head - line.from]).toEqual([15, 3]);
  });

  it('stays on its line when the space before it is trimmed', async () => {
    await open('one \ntwo');
    view.focus();
    view.dispatch({ selection: { anchor: 4 } });
    changeOutside('one\ntwo');
    expect(view.state.selection.main.head).toBe(3);
  });

  it('keeps text typed while a formatter changes lines on both sides', async () => {
    await open('one  \n\ntwo\n\nthree  ');
    view.focus();
    view.dispatch({ selection: { anchor: 10 } });
    await userEvent.keyboard('X');
    await wait(30);
    changeOutside('one\n\ntwo\n\nthree');
    expect(view.state.doc.toString()).toBe('one\n\ntwoX\n\nthree');
    expect(view.state.selection.main.head).toBe(9);
  });

  it('keeps text typed right after saving', async () => {
    await open('');
    view.focus();
    await userEvent.keyboard('a');
    await wait(30);
    expect(edits()).toHaveLength(1);
    await userEvent.keyboard('b');
    await userEvent.keyboard('{Control>}s{/Control}');
    expect(posted.at(-1)).toMatchObject({ type: 'save', expectedText: 'a', text: 'ab' });
    await userEvent.keyboard('c');
    acknowledge();
    await wait(30);
    // The host wrote the unsent "b" while saving and reports the whole text.
    changeOutside('ab');
    await wait(30);
    expect(view.state.doc.toString()).toBe('abc');
    expect(view.state.selection.main.head).toBe(3);
    expect(edits().at(-1)).toMatchObject({ baseVersion: version, changes: [{ from: 2, to: 2, insert: 'c' }] });
  });

  it('ignores the late rejection of an edit that was already sent again', async () => {
    await open('ab ');
    view.focus();
    view.dispatch({ selection: { anchor: 3 } });
    await userEvent.keyboard('c');
    await wait(30);
    const first = edits().at(-1) as Extract<EditorToHostMessage, { type: 'edit' }>;
    changeOutside('ab');
    await wait(30);
    const count = edits().length;
    send({ type: 'documentChanged', version, text: 'ab', rejectedTransactionId: first.transactionId } as never);
    acknowledge();
    await wait(30);
    expect(edits()).toHaveLength(count);
    expect(view.state.doc.toString()).toBe('abc');
  });

  it('puts the caret where the user clicked right after editing a table', async () => {
    await open('intro\n\n| a | b |\n| --- | --- |\n| cc | dd |\n\nending paragraph');
    const cell = view.dom.querySelector<HTMLElement>('td')!;
    await userEvent.click(cell);
    await userEvent.keyboard('long text');
    const line = Array.from(view.dom.querySelectorAll<HTMLElement>('.cm-line')).at(-1)!;
    const range = document.createRange();
    range.setStart(line.firstChild!, 7);
    range.setEnd(line.firstChild!, 8);
    const box = range.getBoundingClientRect();
    const point = { bubbles: true, cancelable: true, button: 0, detail: 1, clientX: box.left + 1, clientY: box.top + box.height / 2 };
    line.dispatchEvent(new MouseEvent('mousedown', { ...point, buttons: 1 }));
    window.dispatchEvent(new MouseEvent('mouseup', point));
    await wait(200);
    expect(view.state.doc.toString()).toContain('long text');
    expect(view.state.sliceDoc(view.state.selection.main.head)).toBe('paragraph');
  });
});

describe('the view does not scroll away after typing', () => {
  const filler = (count: number) => Array.from({ length: count }, (_, index) => `Paragraph ${index}`).join('\n\n');
  const codeLines = Array.from({ length: 30 }, (_, index) => `line ${index}`).join('\n');
  const rows = Array.from({ length: 30 }, (_, index) => `| cell ${index} | b |`).join('\n');
  it.each([
    ['code block', `\`\`\`js\n${codeLines}\n\`\`\``, '.markda-fenced-code', '.markda-fenced-code code'],
    ['table', `| a | b |\n| --- | --- |\n${rows}`, '.markda-live-table-wrap', '[data-table-row="28"]'],
    ['callout', `> [!NOTE]\n${codeLines.replace(/^/gmu, '> ')}`, '.markda-callout', '.markda-callout-content'],
  ])('%s that starts above the visible area', async (_name, source, block, selector) => {
    await open(`${filler(20)}\n\n${source}\n\n${filler(40)}`);
    view.dispatch({ effects: (await import('@codemirror/view')).EditorView.scrollIntoView(view.state.doc.toString().indexOf(source), { y: 'start' }) });
    await wait(200);
    const scroller = view.scrollDOM;
    const element = view.dom.querySelector<HTMLElement>(selector)!;
    element.focus({ preventScroll: true });
    window.getSelection()!.selectAllChildren(element);
    window.getSelection()!.collapseToEnd();
    await wait(200);
    const blockElement = view.dom.querySelector<HTMLElement>(block)!;
    scroller.scrollTop += blockElement.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top - 150;
    await wait(200);
    expect(blockElement.getBoundingClientRect().top).toBeLessThan(scroller.getBoundingClientRect().top - 200);
    const before = scroller.scrollTop;
    for (const character of 'xyz') {
      await userEvent.keyboard(character);
      await wait(200);
      expect(Math.abs(scroller.scrollTop - before)).toBeLessThanOrEqual(2);
    }
    expect(document.activeElement).toBe(element);
  });

  it('keeps a new last line of a code block when Japanese input follows', async () => {
    await open('intro\n\n```js\nlet a\n```\n\nend');
    const code = view.dom.querySelector<HTMLElement>('.markda-fenced-code code')!;
    code.focus();
    window.getSelection()!.selectAllChildren(code);
    window.getSelection()!.collapseToEnd();
    await userEvent.keyboard('{Enter}');
    await wait(150);
    const session = cdp() as unknown as { send(method: string, parameters: object): Promise<unknown> };
    for (const text of ['k', 'か', 'かん']) {
      await session.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
      await wait(120);
    }
    await session.send('Input.insertText', { text: '漢' });
    await wait(200);
    expect(view.state.doc.toString()).toBe('intro\n\n```js\nlet a\n漢\n```\n\nend');
  });
});

describe('the measured height reaches the current widget', () => {
  it('after a refresh that did not change the block', async () => {
    const filler = (count: number) => Array.from({ length: count }, (_, index) => `Paragraph ${index}`).join('\n\n');
    const code = Array.from({ length: 30 }, (_, index) => `line ${index}`).join('\n');
    const text = `${filler(90)}\n\n\`\`\`js\n${code}\n\`\`\`\n\n${filler(40)}`;
    await open(text);
    // The block is off screen and not measured yet. This refresh creates a new,
    // equal widget, while CodeMirror keeps measuring the first one.
    send({ type: 'configurationChanged', settings } as never);
    await wait(50);
    const { EditorView } = await import('@codemirror/view');
    view.dispatch({ effects: EditorView.scrollIntoView(text.indexOf('```js'), { y: 'start' }) });
    await wait(200);
    const block = view.dom.querySelector<HTMLElement>('.markda-fenced-code')!;
    const element = block.querySelector<HTMLElement>('code')!;
    element.focus({ preventScroll: true });
    window.getSelection()!.selectAllChildren(element);
    window.getSelection()!.collapseToEnd();
    view.scrollDOM.scrollTop += block.getBoundingClientRect().bottom - view.scrollDOM.getBoundingClientRect().top - 150;
    await wait(200);
    const before = view.scrollDOM.scrollTop;
    await userEvent.keyboard('x');
    await wait(200);
    expect(Math.abs(view.scrollDOM.scrollTop - before)).toBeLessThanOrEqual(2);
    expect(document.activeElement).toBe(element);
  });
});

describe('returning to the editor', () => {
  const leave = () => {
    (document.activeElement as HTMLElement).blur();
    window.dispatchEvent(new Event('blur'));
  };

  it('goes on in the same table cell', async () => {
    await open('intro\n\n| a | b |\n| --- | --- |\n| cc | dd |\n\nend');
    const cell = view.dom.querySelector<HTMLElement>('td')!;
    cell.focus();
    window.getSelection()!.collapse(cell.firstChild, 1);
    await userEvent.keyboard('x');
    leave();
    await wait(200);
    window.dispatchEvent(new Event('focus'));
    await wait(50);
    await userEvent.keyboard('y');
    await wait(200);
    expect(view.state.doc.toString()).toContain('| cxyc ');
  });

  it('receives acknowledgements that were lost while hidden', async () => {
    await open('');
    view.focus();
    await userEvent.keyboard('a');
    await wait(30);
    // VS Code dropped the answer to that edit and now sends the current text.
    send({ type: 'documentChanged', version: ++version, text: 'a', refresh: true } as never);
    await userEvent.keyboard('b');
    await wait(30);
    expect(view.state.doc.toString()).toBe('ab');
    expect(edits().at(-1)).toMatchObject({ baseVersion: version, changes: [{ from: 1, to: 1, insert: 'b' }] });
  });

  it('does not disturb an edit that is still on its way', async () => {
    await open('');
    view.focus();
    await userEvent.keyboard('a');
    await wait(30);
    send({ type: 'documentChanged', version, text: '', refresh: true } as never);
    await wait(30);
    expect(edits()).toHaveLength(1);
    acknowledge();
    await userEvent.keyboard('b');
    await wait(30);
    expect(edits().at(-1)).toMatchObject({ baseVersion: version, changes: [{ from: 1, to: 1, insert: 'b' }] });
  });
});
