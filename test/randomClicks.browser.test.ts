/// <reference types="@vitest/browser/providers/playwright" />

import { page, userEvent } from '@vitest/browser/context';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EditorToHostMessage } from '../src/protocol.js';

/** A document with every kind of block, long enough to scroll. */
const source = Array.from({ length: 4 }, (_, part) => `# 見出し ${part}

最初の段落です。**太字**と*斜体*、\`code\`、[リンク](https://example.com)を含む少し長めの文章で、画面の幅によっては折り返します。
改行した次の行です。

## 小見出し ${part}

- 箇条書きの項目
  - 入れ子の項目
- [ ] 未完了の作業
- [x] 完了した作業

1. 番号付きの項目
2. 次の項目

| 列A | 列B | 列C |
| --- | :-: | --: |
${Array.from({ length: 9 }, (_row, row) => `| 項目${row} | **値${row}** | ${row * 10} |`).join('\n')}

> 引用の一行目
> 引用の二行目

\`\`\`js
${Array.from({ length: 12 }, (_line, line) => `const value${line} = ${line};`).join('\n')}
\`\`\`

> [!NOTE]
> 注意の文章です。
> 注意の続きです。

$$
x = \\frac{a}{b}
$$

---

    indented code ${part}

本文の中の脚注[^${part}]です。

[^${part}]: 脚注の内容です。

最後の段落 ${part} です。English words follow here.
`).join('\n');

const settings = {
  contentWidth: 520, autoPairMarkdown: true, typewriterKeepCentered: true, previewUpdateDelay: 500,
  liveTableMaxCells: 600, themeMode: 'auto' as const,
  markdown: { math: true, diagrams: false, html: true, breaks: false },
  theme: { light: 'paper', dark: 'midnight' },
  security: { allowRemoteResources: 'never' as const, allowUnsafeHtml: false },
};
const initialization = {
  type: 'initialize', uri: 'file:///random-clicks.md', resourceBaseUri: 'http://localhost/',
  themeBaseUri: 'http://localhost/', version: 1, settings, text: source,
};

let view: ReturnType<typeof import('../src/webview/main.js')['__getEditorView']>;
let version = 1;
const wait = (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); });

/** Small deterministic generator, so a failing click can be repeated from its seed. */
function createRandom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor(state / 65536) % below;
  };
}

beforeAll(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  (globalThis as typeof globalThis & { __markdaInitial?: unknown }).__markdaInitial = initialization;
  vi.stubGlobal('acquireVsCodeApi', () => ({
    getState: () => undefined,
    setState: vi.fn(),
    // Answer like the extension host, a moment later.
    postMessage: (message: EditorToHostMessage) => {
      if (message.type !== 'edit') return;
      setTimeout(() => window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'documentChanged', version: ++version, sourceTransactionId: message.transactionId },
      })), 5);
    },
  }));
  view = (await import('../src/webview/main.js')).__getEditorView();
  await wait(500);
});

interface Target { x: number; y: number; character: string; before: string; after: string; block: HTMLElement | null }

/** Every character of the document text that is on screen, away from the edges. */
function visibleCharacters(): Target[] {
  const frame = view.scrollDOM.getBoundingClientRect();
  const targets: Target[] = [];
  const walker = document.createTreeWalker(view.contentDOM, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement!;
    if (parent.closest('button,input,textarea,.katex,.markda-callout-title,.markda-footnote-reference,.markda-meta,[aria-hidden="true"]')) continue;
    if (!parent.isContentEditable) continue;
    for (let index = 0; index < node.data.length; index++) {
      if (!node.data[index]!.trim()) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const box = range.getBoundingClientRect();
      if (box.width < 3 || box.top < frame.top + 40 || box.bottom > frame.bottom - 40) continue;
      const x = box.left + box.width * 0.2;
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !parent.contains(hit) && !hit.contains(parent)) continue;
      targets.push({
        x, y, character: node.data[index]!, before: node.data.slice(Math.max(0, index - 3), index),
        after: node.data.slice(index, index + 3), block: parent.closest('.markda-selectable-block'),
      });
    }
  }
  return targets;
}

function caret(): { x: number; y: number; text: string; scroll: number } {
  const active = document.activeElement as HTMLElement;
  const scroll = view.scrollDOM.scrollTop;
  if (active === view.contentDOM) {
    const { head } = view.state.selection.main;
    const box = view.coordsAtPos(head, 1) ?? { left: NaN, top: NaN, bottom: NaN };
    return { x: box.left, y: (box.top + box.bottom) / 2, text: view.state.sliceDoc(head, head + 3), scroll };
  }
  const selection = window.getSelection()!;
  if (!selection.rangeCount || !active.contains(selection.anchorNode)) return { x: NaN, y: NaN, text: '', scroll };
  const range = selection.getRangeAt(0).cloneRange();
  const node = range.startContainer;
  if (node instanceof Text && range.startOffset < node.length) range.setEnd(node, range.startOffset + 1);
  const box = range.getBoundingClientRect();
  // Highlighted code puts every token in its own element.
  const rest = document.createRange();
  rest.selectNodeContents(active);
  rest.setStart(range.startContainer, range.startOffset);
  return { x: box.left, y: box.top + box.height / 2, text: rest.toString().slice(0, 3), scroll };
}

async function clickRandomly(seed: number, clicks: number, type: boolean): Promise<string[]> {
  const random = createRandom(seed);
  const problems: string[] = [];
  view.scrollDOM.scrollTop = 0;
  await wait(150);
  for (let step = 0; step < clicks; step++) {
    if (random(3) === 0) {
      view.scrollDOM.scrollTop += (random(5) - 1) * 180;
      await wait(150);
    }
    const targets = visibleCharacters();
    const target = targets[random(targets.length)]!;
    const scroll = view.scrollDOM.scrollTop;
    await userEvent.click(document.body, { position: { x: target.x, y: target.y } });
    await wait(60);
    const clicked = caret();
    const place = `seed ${seed} step ${step} "${target.before}|${target.after}" (${target.block?.className.split(' ')[0] ?? 'text'})`;
    const describeCaret = (value: ReturnType<typeof caret>) => `"${value.text}" at ${Math.round(value.x)},${Math.round(value.y)} scroll ${Math.round(value.scroll)}`;
    // Closing the table toolbar at the very top moves the text up, and there is
    // nothing left to scroll that could make up for it.
    const atTop = clicked.scroll === 0 && clicked.y < target.y && target.y - clicked.y < 60;
    if (!clicked.text.startsWith(target.character) || !(Math.abs(clicked.y - target.y) <= 14 || atTop)) {
      problems.push(`${place}: clicked ${Math.round(target.x)},${Math.round(target.y)} scroll ${Math.round(scroll)}, caret ${describeCaret(clicked)}`);
    }
    if (type) await userEvent.keyboard('x');
    const settled = caret();
    // Sometimes click again before the edit has been written back.
    if (type && random(3) === 0) continue;
    await wait(450);
    const later = caret();
    if (!(Math.abs(later.x - settled.x) <= 3 && Math.abs(later.y - settled.y) <= 3)) {
      problems.push(`${place}: ${type ? 'typed' : 'waited'}, caret ${describeCaret(settled)} moved to ${describeCaret(later)}`);
    }
  }
  return problems;
}

const places: [name: string, selector: string, text: string][] = [
  ['paragraph', '.cm-line', '改行した次'],
  ['formatted paragraph', '.cm-line', '太字'],
  ['heading', '.cm-line', '小見出し'],
  ['list', '.cm-line', '箇条書き'],
  ['cell', 'td', '項目3'],
  ['formatted cell', 'td', '値4'],
  ['quote', '.cm-line', '引用の二'],
  ['code', '.markda-fenced-code code', 'value7'],
  ['callout', '.markda-callout-content', '続きです'],
  ['indented code', '.markda-live-code code', 'indented'],
  ['footnote', '.markda-footnote-definition-content', '脚注の内容'],
];

/** The first visible occurrence of a text, with the point at the start of its second character. */
function findPlace([name, , text]: typeof places[number]): Target {
  const targets = visibleCharacters();
  const target = targets.find((candidate) => candidate.after.startsWith(text.slice(0, 3))
    && (name.includes('indented') === Boolean(candidate.block?.matches('.markda-live-code:not(.markda-fenced-code)'))));
  if (!target) throw new Error(`${name} is not on screen`);
  return target;
}

describe('clicking right after typing somewhere else', () => {
  // Tall enough for every kind of block to be on screen at once.
  beforeAll(async () => { await page.viewport(900, 2000); await wait(300); });
  afterAll(async () => { await page.viewport(900, 700); await wait(300); });

  it.each(places)('from %s', async (...from) => {
    const problems: string[] = [];
    for (const to of places) {
      if (to[0] === from[0]) continue;
      view.contentDOM.blur();
      window.dispatchEvent(new MessageEvent('message', { data: { ...initialization, version: ++version } }));
      view.scrollDOM.scrollTop = 0;
      await wait(150);
      const first = findPlace(from);
      await userEvent.click(document.body, { position: { x: first.x, y: first.y } });
      await wait(80);
      // Aim before typing: the click has to come before the edit is written back.
      const target = findPlace(to);
      await userEvent.keyboard('x');
      await userEvent.click(document.body, { position: { x: target.x, y: target.y } });
      await wait(60);
      const clicked = caret();
      await wait(350);
      const later = caret();
      const show = (value: ReturnType<typeof caret>) => `"${value.text}" ${Math.round(value.x)},${Math.round(value.y)}/${Math.round(value.scroll)}`;
      if (!clicked.text.startsWith(target.after.slice(0, 2)) || !(Math.abs(clicked.y - target.y) <= 14 || clicked.scroll === 0 && clicked.y < target.y)
        || !(Math.abs(later.x - clicked.x) <= 3 && Math.abs(later.y - clicked.y) <= 3)) {
        problems.push(`${to[0]}: "${target.after}" ${Math.round(target.x)},${Math.round(target.y)} -> ${show(clicked)} -> ${show(later)}`);
      }
    }
    expect(problems).toEqual([]);
  }, 60_000);
});

describe('random mouse clicks', () => {
  it.each([1, 2, 3])('put the caret on the clicked character and keep the view still (seed %i)', async (seed) => {
    expect(await clickRandomly(seed, 40, false)).toEqual([]);
  }, 90_000);

  it.each([4, 5])('keep the caret in place when typing follows (seed %i)', async (seed) => {
    expect(await clickRandomly(seed, 40, true)).toEqual([]);
  }, 90_000);
});
