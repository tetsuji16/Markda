import { beforeAll, expect, it, vi } from 'vitest';

const wait = (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); });
const paragraphs = Array.from({ length: 120 }, (_, index) => `Paragraph ${index}`);
const saved: unknown[] = [];
let view: ReturnType<typeof import('../src/webview/main.js')['__getEditorView']>;

const settings = {
  contentWidth: 520, autoPairMarkdown: true, typewriterKeepCentered: true, previewUpdateDelay: 500,
  liveTableMaxCells: 600, themeMode: 'auto' as const,
  markdown: { math: true, diagrams: false, html: true, breaks: false },
  theme: { light: 'paper', dark: 'midnight' },
  security: { allowRemoteResources: 'never' as const, allowUnsafeHtml: false },
};
const opened = paragraphs.join('\n\n');
const current = `Added later\n\n${opened}`;
const head = current.indexOf('Paragraph 90') + 4;

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  // VS Code loads the HTML from when the document was opened, with older text.
  (globalThis as typeof globalThis & { __markdaInitial?: unknown }).__markdaInitial = {
    type: 'initialize', uri: 'file:///reloaded.md', resourceBaseUri: 'http://localhost/', themeBaseUri: 'http://localhost/',
    version: 1, settings, text: opened,
  };
  vi.stubGlobal('acquireVsCodeApi', () => ({
    getState: () => ({
      schemaVersion: 2, sourceMode: false, focusMode: false, typewriterMode: false, previewVisible: false,
      position: { anchor: head, head, top: current.indexOf('Paragraph 85'), topOffset: 5, focused: true },
    }),
    setState: (state: unknown) => { saved.push(state); },
    postMessage: vi.fn(),
  }));
  view = (await import('../src/webview/main.js')).__getEditorView();
  await wait(100);
  window.dispatchEvent(new MessageEvent('message', { data: { type: 'documentChanged', version: 7, text: current, refresh: true } }));
  await wait(400);
});

it('shows the current text at the place where the user was', () => {
  expect(view.state.doc.toString()).toBe(current);
  expect(view.state.selection.main.head).toBe(head);
  expect(document.activeElement).toBe(view.contentDOM);
  const line = view.coordsAtPos(current.indexOf('Paragraph 85'))!;
  expect(Math.abs(line.top - view.scrollDOM.getBoundingClientRect().top)).toBeLessThan(20);
});

it('saves the place again after it changes', async () => {
  view.dispatch({ selection: { anchor: 3 } });
  await wait(300);
  expect(saved.at(-1)).toMatchObject({ sourceMode: false, position: { anchor: 3, head: 3 } });
});
