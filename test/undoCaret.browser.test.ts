/// <reference types="@vitest/browser/providers/playwright" />

import { userEvent } from '@vitest/browser/context';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const settings = {
  contentWidth: 520, autoPairMarkdown: true, typewriterKeepCentered: true, previewUpdateDelay: 500,
  liveTableMaxCells: 600, themeMode: 'auto' as const,
  markdown: { math: true, diagrams: false, html: true, breaks: false },
  theme: { light: 'paper', dark: 'midnight' },
  security: { allowRemoteResources: 'never' as const, allowUnsafeHtml: true },
};
const initialization = {
  type: 'initialize', uri: 'file:///undo-caret.md', resourceBaseUri: 'http://localhost/',
  themeBaseUri: 'http://localhost/', version: 1, settings,
};
const filler = Array.from({ length: 60 }, (_, index) => `Paragraph ${index}`).join('\n\n');
const wait = (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); });

let version = 1;
let view: ReturnType<typeof import('../src/webview/main.js')['__getEditorView']>;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  (globalThis as typeof globalThis & { __markdaInitial?: unknown }).__markdaInitial = { ...initialization, text: '' };
  vi.stubGlobal('acquireVsCodeApi', () => ({ getState: () => undefined, setState: vi.fn(), postMessage: vi.fn() }));
  view = (await import('../src/webview/main.js')).__getEditorView();
  await wait(200);
});

/** Opens a document that starts with a heading and has the block further down, on screen. */
async function open(source: string): Promise<string> {
  (document.activeElement as HTMLElement | null)?.blur();
  const text = `# Title\n\n${filler}\n\n${source}\n\n${filler}`;
  window.dispatchEvent(new MessageEvent('message', { data: { ...initialization, version: ++version, text } }));
  await wait(200);
  view.dispatch({ selection: { anchor: 0 } });
  view.dispatch({ effects: (await import('@codemirror/view')).EditorView.scrollIntoView(text.indexOf(source), { y: 'center' }) });
  await wait(250);
  return text;
}

function placeCaretAtEnd(element: HTMLElement): void {
  element.focus({ preventScroll: true });
  if (element instanceof HTMLTextAreaElement) {
    element.setSelectionRange(element.value.length, element.value.length);
    return;
  }
  window.getSelection()!.selectAllChildren(element);
  window.getSelection()!.collapseToEnd();
}

/** Far enough apart to be separate steps of the history. */
async function typeSlowly(characters: string): Promise<void> {
  for (const character of characters) {
    await userEvent.keyboard(character);
    await wait(650);
  }
}

const undoKey = '{Control>}z{/Control}';
const redoKey = '{Control>}y{/Control}';

describe('the caret after Ctrl+Z', () => {
  const blocks: [name: string, source: string, selector: string, expected: string][] = [
    ['table cell', '| a | b |\n| --- | --- |\n| cc | dd |', 'td', '| cc1Z'],
    ['table cell among long ones', '| a | b |\n| --- | --- |\n| cc | dd |\n| longer text | ee |', 'td', '| cc1Z'],
    ['code block', '```js\nlet a\nlet b\n```', '.markda-fenced-code code', 'let b1Z'],
    ['indented code', '    let a', '.markda-live-code code', '    let a1Z'],
    ['callout', '> [!NOTE]\n> hello', '.markda-callout-content', '> hello1Z'],
    ['footnote', '[^1]: hello', '.markda-footnote-definition-content', '[^1]: hello1Z'],
    ['HTML block', '<div>hello</div>', '.markda-html-block-content', 'hello1Z'],
    ['formula', '$$\nq\n$$', '.markda-block-math-wrap textarea', 'q1Z'],
  ];
  it.each(blocks)('stays in the same %s', async (_name, source, selector, expected) => {
    await open(source);
    if (selector.endsWith('textarea')) view.dom.querySelector<HTMLElement>('.markda-block-math')!.click();
    placeCaretAtEnd(view.dom.querySelector<HTMLElement>(selector)!);
    const scroll = view.scrollDOM.scrollTop;
    await typeSlowly('123');
    await userEvent.keyboard(undoKey);
    await userEvent.keyboard(undoKey);
    await userEvent.keyboard('Z');
    await wait(200);
    expect(view.state.doc.line(1).text).toBe('# Title');
    expect(view.state.doc.toString()).toContain(expected);
    expect(Math.abs(view.scrollDOM.scrollTop - scroll)).toBeLessThanOrEqual(2);
  }, 20_000);

  it('returns to the end of the text that Ctrl+Y brings back', async () => {
    await open(blocks[0]![1]);
    placeCaretAtEnd(view.dom.querySelector<HTMLElement>('td')!);
    await typeSlowly('12');
    await userEvent.keyboard(undoKey);
    await userEvent.keyboard(redoKey);
    await userEvent.keyboard('Z');
    await wait(200);
    expect(view.state.doc.toString()).toContain('| cc12Z');
  });

  it('keeps the caret in the middle of a cell', async () => {
    await open('| a | b |\n| --- | --- |\n| ccdd | ee |');
    const cell = view.dom.querySelector<HTMLElement>('td')!;
    cell.focus({ preventScroll: true });
    window.getSelection()!.collapse(cell.firstChild, 2);
    await typeSlowly('12');
    await userEvent.keyboard(undoKey);
    await userEvent.keyboard('Z');
    await wait(200);
    expect(view.state.doc.toString()).toContain('| cc1Zdd');
  });

  it('goes to the other cell when the undone edit was there', async () => {
    await open(blocks[0]![1]);
    const [first, second] = Array.from(view.dom.querySelectorAll<HTMLElement>('td'));
    placeCaretAtEnd(first!);
    await typeSlowly('1');
    placeCaretAtEnd(second!);
    await userEvent.keyboard(undoKey);
    await wait(50);
    expect(document.activeElement).toBe(view.dom.querySelector('td'));
    await userEvent.keyboard('Z');
    await wait(200);
    expect(view.state.doc.toString()).toContain('| ccZ');
  });

  it('stays when there is nothing to undo', async () => {
    // Undo whatever earlier documents left behind.
    const { undoDepth } = await import('@codemirror/commands');
    view.focus();
    while (undoDepth(view.state as never)) {
      await userEvent.keyboard(undoKey);
      await wait(20);
      view.focus();
    }
    await open(blocks[0]![1]);
    const cell = view.dom.querySelector<HTMLElement>('td')!;
    placeCaretAtEnd(cell);
    await userEvent.keyboard(undoKey);
    expect(document.activeElement).toBe(cell);
  });

  it('goes to the paragraph when the undone edit was there', async () => {
    const text = await open(blocks[0]![1]);
    view.focus();
    const end = text.indexOf('| a | b |') - 2;
    view.dispatch({ selection: { anchor: end } });
    await typeSlowly('1');
    placeCaretAtEnd(view.dom.querySelector<HTMLElement>('td')!);
    await userEvent.keyboard(undoKey);
    await userEvent.keyboard('Z');
    await wait(100);
    expect(view.state.doc.toString()).toBe(`${text.slice(0, end)}Z${text.slice(end)}`);
  });

  it('goes to the table when Ctrl+Z is pressed in a paragraph', async () => {
    const text = await open(blocks[0]![1]);
    placeCaretAtEnd(view.dom.querySelector<HTMLElement>('td')!);
    await typeSlowly('12');
    view.focus();
    view.dispatch({ selection: { anchor: text.indexOf('| a | b |') - 2 } });
    const scroll = view.scrollDOM.scrollTop;
    await userEvent.keyboard(undoKey);
    await userEvent.keyboard('Z');
    await wait(200);
    expect(view.state.doc.line(1).text).toBe('# Title');
    expect(view.state.doc.toString()).toContain('| cc1Z');
    expect(Math.abs(view.scrollDOM.scrollTop - scroll)).toBeLessThanOrEqual(60);
  });

  it('shows a table that was scrolled away', async () => {
    const text = await open(blocks[0]![1]);
    placeCaretAtEnd(view.dom.querySelector<HTMLElement>('td')!);
    await typeSlowly('12');
    view.focus();
    view.dispatch({ selection: { anchor: text.length }, scrollIntoView: true });
    await wait(100);
    view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
    await wait(200);
    expect(view.dom.querySelector('td')).toBeNull();
    await userEvent.keyboard(undoKey);
    await wait(250);
    expect(document.activeElement).toBe(view.dom.querySelector('td'));
    await userEvent.keyboard('Z');
    await wait(200);
    expect(view.state.doc.toString()).toContain('| cc1Z');
    const cell = view.dom.querySelector('td')!.getBoundingClientRect();
    const frame = view.scrollDOM.getBoundingClientRect();
    expect(cell.top).toBeGreaterThanOrEqual(frame.top);
    expect(cell.bottom).toBeLessThanOrEqual(frame.bottom);
  });
});

describe('clicking formatted text in a table cell', () => {
  it.each([
    ['code', '| a | b |\n| --- | --- |\n| ab `code text` cd | dd |', 'td code', 5, 'ab `code Ztext` cd'],
    ['bold', '| a | b |\n| --- | --- |\n| ab **bold text** cd | dd |', 'td .markda-strong, td strong', 5, 'ab **bold Ztext** cd'],
    ['a link', '| a | b |\n| --- | --- |\n| ab [link text](https://example.com) cd | dd |', 'td a, td .markda-link-text', 5, 'ab [link Ztext](https://example.com) cd'],
  ])('puts the caret into %s', async (_name, source, selector, index, expected) => {
    await open(source);
    const element = view.dom.querySelector<HTMLElement>(selector)!;
    const range = document.createRange();
    range.setStart(element.firstChild!, index);
    range.setEnd(element.firstChild!, index + 1);
    const box = range.getBoundingClientRect();
    await userEvent.click(document.body, { position: { x: box.left + 1, y: box.top + box.height / 2 } });
    await userEvent.keyboard('Z');
    await wait(200);
    expect(view.state.doc.toString()).toContain(expected);
  });
});
