import { describe, expect, it, vi } from 'vitest';
import {
  CompositionCommitGate, containsEmojiShortcode, documentLineSeparator, domFragmentToMarkdown, historyShortcut, liveEnterEdit,
  markdownPairDeletion, markdownPairEdit, normalizeDocumentText, serializedDocumentOffset, serializeDocumentText,
} from '../src/webview/editorLogic.js';

describe('containsEmojiShortcode', () => {
  it('distinguishes emoji shortcodes from ordinary colons', () => {
    expect(containsEmojiShortcode('Launch :rocket: now')).toBe(true);
    expect(containsEmojiShortcode('https://example.com:8080/path')).toBe(false);
    expect(containsEmojiShortcode('Time: 12:30')).toBe(false);
  });
});

describe('document line endings', () => {
  it('round-trips LF, CRLF, and legacy CR documents through the normalized editor model', () => {
    for (const source of ['one\ntwo', 'one\r\ntwo', 'one\rtwo']) {
      const separator = documentLineSeparator(source);
      expect(serializeDocumentText(normalizeDocumentText(source), separator)).toBe(source);
    }
  });

  it('maps logical CodeMirror offsets to serialized CRLF offsets', () => {
    const text = 'one\ntwo\nthree';
    expect(serializedDocumentOffset(text, 0, '\r\n')).toBe(0);
    expect(serializedDocumentOffset(text, 4, '\r\n')).toBe(5);
    expect(serializedDocumentOffset(text, 8, '\r\n')).toBe(10);
    expect(serializedDocumentOffset(text, text.length, '\r\n')).toBe(text.length + 2);
  });
});

describe('historyShortcut', () => {
  const shortcut = (key: string, overrides: Partial<KeyboardEvent> = {}) => historyShortcut({
    key, ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, isComposing: false, ...overrides,
  });

  it('maps platform undo and redo shortcuts', () => {
    expect(shortcut('z')).toBe('undo');
    expect(shortcut('Z', { shiftKey: true })).toBe('redo');
    expect(shortcut('y')).toBe('redo');
    expect(shortcut('z', { ctrlKey: false, metaKey: true })).toBe('undo');
  });

  it('leaves unrelated and composing keystrokes alone', () => {
    expect(shortcut('z', { ctrlKey: false })).toBeUndefined();
    expect(shortcut('z', { altKey: true })).toBeUndefined();
    expect(shortcut('z', { isComposing: true })).toBeUndefined();
  });
});

describe('Markdown delimiter pairing', () => {
  it('wraps a selection and skips an existing closing delimiter', () => {
    expect(markdownPairEdit('word', 0, 4, '[', false)).toEqual({
      from: 0, to: 4, insert: '[word]', cursor: 5,
    });
    expect(markdownPairEdit('[]', 1, 1, ']', false)).toEqual({
      from: 1, to: 1, insert: '', cursor: 2,
    });
  });

  it('removes an untouched pair with one Backspace and respects the math setting', () => {
    expect(markdownPairDeletion('[]', 1, false)).toEqual({
      from: 0, to: 2, insert: '', cursor: 0,
    });
    expect(markdownPairDeletion('$$', 1, false)).toBeUndefined();
    expect(markdownPairDeletion('$$', 1, true)?.to).toBe(2);
  });
});

describe('liveEnterEdit', () => {
  it('creates a real paragraph break in prose', () => {
    expect(liveEnterEdit('first paragraph', 15, false)).toEqual({
      from: 15, to: 15, insert: '\n\n', cursor: 17,
    });
  });

  it('uses a Markdown hard break for Shift+Enter', () => {
    expect(liveEnterEdit('first line', 10, true)?.insert).toBe('  \n');
    expect(liveEnterEdit('first line  ', 12, true)?.insert).toBe('\n');
  });

  it('leaves structural blocks to the Markdown keymap', () => {
    expect(liveEnterEdit('- item', 6, false)).toBeUndefined();
    expect(liveEnterEdit('> quote', 7, false)).toBeUndefined();
    expect(liveEnterEdit('```ts', 5, false)).toBeUndefined();
    expect(liveEnterEdit('# heading', 9, false)).toBeUndefined();
  });

  it('does not add a redundant blank line', () => {
    expect(liveEnterEdit('paragraph\n\nnext', 9, false)?.insert).toBe('\n');
  });

  it('preserves the document line ending', () => {
    expect(liveEnterEdit('one\r\ntwo', 8, false)?.insert).toBe('\r\n\r\n');
    expect(liveEnterEdit('one\r\ntwo', 8, true)?.insert).toBe('  \r\n');
  });

  it('follows CommonMark fence rules', () => {
    const longFence = '````md\n```\ninside long fence\n````\nafter';
    expect(liveEnterEdit(longFence, longFence.indexOf('inside') + 6, false)).toBeUndefined();
    expect(liveEnterEdit(longFence, longFence.length, false)?.insert).toBe('\n\n');
    const mixed = '~~~\n```\nstill code\n~~~\nprose';
    expect(liveEnterEdit(mixed, mixed.indexOf('still') + 5, false)).toBeUndefined();
    expect(liveEnterEdit(mixed, mixed.length, false)?.insert).toBe('\n\n');
    const indented = 'intro\n\n    ```\nprose after indented code';
    expect(liveEnterEdit(indented, indented.length, false)?.insert).toBe('\n\n');
    const withText = '``` not closing ```\nprose';
    expect(liveEnterEdit(withText, withText.length, false)?.insert).toBe('\n\n');
    expect(liveEnterEdit('    indented code', 17, false)).toBeUndefined();
  });

  it('keeps native newline behavior inside code fences', () => {
    const code = '```ts\nconst value = 1;\n```';
    expect(liveEnterEdit(code, code.indexOf(';'), false)).toBeUndefined();
    expect(liveEnterEdit(code, code.indexOf(';'), true)).toBeUndefined();
  });
});

describe('CompositionCommitGate', () => {
  it('does not commit partial IME composition text', () => {
    const commit = vi.fn();
    const gate = new CompositionCommitGate();
    gate.start();
    expect(gate.request(commit)).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    gate.end(commit);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('flushes the final value when an editable cell loses focus', () => {
    const commit = vi.fn();
    const gate = new CompositionCommitGate();
    gate.start();
    gate.request(commit);
    gate.flush(commit);
    expect(commit).toHaveBeenCalledTimes(1);
  });
});

describe('smart paste conversion', () => {
  it('converts common rich-text structures to Markdown', () => {
    const originalNode = globalThis.Node;
    const originalElement = globalThis.HTMLElement;
    class FakeText {
      readonly nodeType = 3;
      constructor(readonly textContent: string) {}
    }
    class FakeElement {
      readonly nodeType = 1;
      readonly childNodes: Array<FakeElement | FakeText>;
      readonly children: FakeElement[];
      parentElement: FakeElement | null = null;
      constructor(readonly tagName: string, children: Array<FakeElement | FakeText> = [], private readonly attributes: Record<string, string> = {}) {
        this.childNodes = children;
        this.children = children.filter((child): child is FakeElement => child instanceof FakeElement);
        for (const child of this.children) child.parentElement = this;
      }
      get textContent(): string { return this.childNodes.map((child) => child.textContent).join(''); }
      getAttribute(name: string): string | null { return this.attributes[name] ?? null; }
      querySelectorAll(): FakeElement[] { return []; }
    }
    Object.assign(globalThis, { Node: { TEXT_NODE: 3 }, HTMLElement: FakeElement });
    try {
      const root = new FakeElement('BODY', [
        new FakeElement('H2', [new FakeText('Title')]),
        new FakeElement('P', [
          new FakeText('Use '), new FakeElement('STRONG', [new FakeText('bold')]), new FakeText(' and '),
          new FakeElement('A', [new FakeText('link')], { href: 'https://example.com/a b' }),
        ]),
        new FakeElement('UL', [new FakeElement('LI', [new FakeText('One')]), new FakeElement('LI', [new FakeText('Two')])]),
      ]);
      expect(domFragmentToMarkdown(root as unknown as ParentNode)).toBe('## Title\n\nUse **bold** and [link](https://example.com/a%20b)\n\n- One\n- Two');
      const code = new FakeElement('BODY', [
        new FakeElement('P', [
          new FakeElement('CODE', [new FakeText('a`b')]), new FakeText(' '),
          new FakeElement('CODE', [new FakeText('`x`')]), new FakeText(' '),
          new FakeElement('A', [new FakeText('wiki')], { href: 'https://example.com/Foo_(bar)' }),
        ]),
        new FakeElement('PRE', [new FakeElement('CODE', [new FakeText('```js\nx()\n```\n')])]),
      ]);
      expect(domFragmentToMarkdown(code as unknown as ParentNode)).toBe(
        '``a`b`` `` `x` `` [wiki](https://example.com/Foo_\\(bar\\))\n\n````\n```js\nx()\n```\n````');
    } finally {
      Object.assign(globalThis, { Node: originalNode, HTMLElement: originalElement });
    }
  });
});

describe('mixed line endings', () => {
  it('maps editor offsets onto each line break of the host text', async () => {
    const { createRawOffsetMapper } = await import('../src/webview/editorLogic.js');
    const raw = 'a\r\nb\nc\rd\r\ne';
    const toRaw = createRawOffsetMapper(raw);
    // editor text: a\nb\nc\nd\ne
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(toRaw)).toEqual([0, 1, 3, 4, 5, 6, 7, 8, 10, 11]);
  });

  it('keeps untouched line endings when serializing a full snapshot', async () => {
    const { serializeAgainst } = await import('../src/webview/editorLogic.js');
    const raw = 'one\r\ntwo\nthree\r\nfour';
    expect(serializeAgainst(raw, 'one\ntwo\nthree\nfour', '\r\n')).toBe(raw);
    expect(serializeAgainst(raw, 'one\ntwo!\nthree\nfour', '\r\n')).toBe('one\r\ntwo!\nthree\r\nfour');
    expect(serializeAgainst(raw, 'one\ntwo\nnew\nthree\nfour', '\r\n')).toBe('one\r\ntwo\nnew\r\nthree\r\nfour');
 
    // A lone \r followed by an inserted \n must not merge into one line break.
    expect(serializeAgainst('a\ra\rb\n', 'a\n\n\nb\n', '\n')).toBe('a\n\n\nb\n');
  });
});

describe('inline code from pasted HTML', () => {
  it('keeps edge spaces and backticks literal and drops empty code', async () => {
    const { inlineCode } = await import('../src/webview/editorLogic.js');
    const MarkdownIt = (await import('markdown-it')).default;
    const md = new MarkdownIt();
    for (const code of [' x ', 'a`b', '`x`', ' x', '``']) {
      expect(md.renderInline(inlineCode(code))).toBe(`<code>${code.replaceAll('`', '`')}</code>`);
    }
    expect(inlineCode('')).toBe('');
  });
});
