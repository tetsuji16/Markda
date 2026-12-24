import { describe, expect, it, vi } from 'vitest';

const { documentChangeListeners, applyEditImpl } = vi.hoisted(() => ({
  documentChangeListeners: [] as Array<(event: unknown) => void>,
  applyEditImpl: { current: async (_edit: unknown): Promise<boolean> => true },
}));

vi.mock('vscode', () => {
  class Range { constructor(readonly start: number, readonly end: number) {} }
  class WorkspaceEdit {
    readonly edits: Array<{ range: Range; text: string }> = [];
    replace(_uri: unknown, range: Range, text: string): void { this.edits.push({ range, text }); }
  }
  return {
    env: { language: 'en' },
    l10n: { t: (message: string) => message },
    Range,
    WorkspaceEdit,
    workspace: {
      getConfiguration: vi.fn(() => ({ get: vi.fn((_key: string, fallback: unknown) => fallback), inspect: vi.fn(() => ({})), update: vi.fn() })),
      onDidChangeTextDocument: vi.fn((listener: (event: unknown) => void) => {
        documentChangeListeners.push(listener);
        return { dispose: vi.fn() };
      }),
      onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
      applyEdit: vi.fn((edit: unknown) => applyEditImpl.current(edit)),
    },
    window: { onDidChangeActiveTextEditor: vi.fn(() => ({ dispose: vi.fn() })) },
    languages: { onDidChangeDiagnostics: vi.fn(() => ({ dispose: vi.fn() })), getDiagnostics: vi.fn(() => []) },
    Uri: { joinPath: vi.fn((base: { toString(): string }, ...parts: string[]) => ({ toString: () => `${base.toString()}/${parts.join('/')}` })) },
    ConfigurationTarget: { Global: 1 },
  };
});

import { MarkdaEditorProvider, sameTextChanges } from '../src/editorProvider.js';

interface FakeDocument { uri: { toString(): string }; version: number; text: string; getText(): string; positionAt(offset: number): number }

function createDocument(text: string): FakeDocument {
  const document: FakeDocument = {
    uri: { toString: () => 'file:///shared.md' }, version: 1, text,
    getText: () => document.text,
    positionAt: (offset: number) => offset,
  };
  return document;
}

function applyToDocument(document: FakeDocument, edits: Array<{ range: { start: number; end: number }; text: string }>): void {
  const contentChanges = [...edits].sort((a, b) => b.range.start - a.range.start).map((edit) => {
    document.text = document.text.slice(0, edit.range.start) + edit.text + document.text.slice(edit.range.end);
    return { rangeOffset: edit.range.start, rangeLength: edit.range.end - edit.range.start, text: edit.text };
  });
  document.version++;
  for (const listener of documentChangeListeners) listener({ document, contentChanges });
}

async function openView(provider: MarkdaEditorProvider, document: FakeDocument) {
  let receive: ((message: unknown) => void) | undefined;
  const postMessage = vi.fn(async () => true);
  const panel = {
    active: true,
    webview: {
      options: {}, html: '', cspSource: 'test-source', postMessage, asWebviewUri: (uri: unknown) => uri,
      onDidReceiveMessage: vi.fn((listener: (message: unknown) => void) => { receive = listener; return { dispose: vi.fn() }; }),
    },
    onDidChangeViewState: vi.fn(() => ({ dispose: vi.fn() })),
    onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
  };
  await provider.resolveCustomTextEditor(document as never, panel as never, {} as never);
  postMessage.mockClear();
  return { postMessage, receive: (message: unknown) => receive?.(message) };
}

function createProvider(): MarkdaEditorProvider {
  return new MarkdaEditorProvider(
    { extensionUri: { toString: () => 'file:///extension' }, globalStorageUri: { toString: () => 'file:///storage' } } as never,
    { update: vi.fn(), setCursor: vi.fn() } as never,
    { text: '', tooltip: '', show: vi.fn(), hide: vi.fn() } as never,
  );
}

const edit = (baseVersion: number, transactionId: string, from: number, insert: string) => ({
  type: 'edit', uri: 'file:///shared.md', baseVersion, transactionId,
  changes: [{ from, to: from, insert }], selection: { anchor: 0, head: 0 },
});

describe('editor provider transaction acknowledgements', () => {
  it('acknowledges only the webview whose edit produced the change', async () => {
    documentChangeListeners.length = 0;
    const document = createDocument('abc');
    // VS Code applies an edit asynchronously, so a second view's version check
    // could run before the first edit lands unless edits are serialized.
    applyEditImpl.current = async (workspaceEdit) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      applyToDocument(document, (workspaceEdit as { edits: never }).edits);
      return true;
    };
    const provider = createProvider();
    const first = await openView(provider, document);
    const second = await openView(provider, document);

    // Both views start from version 1. Only the first edit may be applied and
    // acknowledged; the second view must be resynchronized instead of
    // mistaking the first view's change for its own.
    first.receive(edit(1, '1:first', 0, 'X'));
    second.receive(edit(1, '1:second', 3, 'Y'));

    await vi.waitFor(() => expect(second.postMessage).toHaveBeenCalledTimes(2));
    expect(first.postMessage).toHaveBeenCalledWith({ type: 'documentChanged', version: 2, sourceTransactionId: '1:first' });
    expect(first.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ sourceTransactionId: '1:second' }));
    expect(second.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ sourceTransactionId: expect.anything() }));
    expect(second.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'documentChanged', text: 'Xabc' }));
    expect(document.text).toBe('Xabc');
  });

  it('does not attribute an external change that arrives first to a pending edit', async () => {
    documentChangeListeners.length = 0;
    const document = createDocument('abc');
    applyEditImpl.current = async (workspaceEdit) => {
      applyToDocument(document, [{ range: { start: 3, end: 3 }, text: '!' }]);
      applyToDocument(document, (workspaceEdit as { edits: never }).edits);
      return true;
    };
    const provider = createProvider();
    const view = await openView(provider, document);
    view.receive(edit(1, '1:local', 0, 'X'));
    await vi.waitFor(() => expect(view.postMessage).toHaveBeenCalledTimes(2));
    expect(view.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ sourceTransactionId: expect.anything() }));
  });

  it('answers every save that carried a tail, also when nothing had to change', async () => {
    documentChangeListeners.length = 0;
    const document = Object.assign(createDocument('ab'), { save: vi.fn(async () => true) });
    const view = await openView(createProvider(), document);
    const save = { type: 'save', uri: 'file:///shared.md', expectedText: 'a', text: 'ab' };
    view.receive(save);
    await vi.waitFor(() => expect(view.postMessage).toHaveBeenCalledWith({ type: 'documentChanged', version: 1, text: 'ab', refresh: true }));

    view.postMessage.mockClear();
    view.receive({ ...save, uri: 'file:///renamed.md' });
    await vi.waitFor(() => expect(view.postMessage).toHaveBeenCalledWith(expect.objectContaining({ text: 'ab', refresh: true })));

    view.postMessage.mockClear();
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    document.save.mockRejectedValueOnce(new Error('disk full'));
    view.receive(save);
    await vi.waitFor(() => expect(view.postMessage).toHaveBeenCalledWith(expect.objectContaining({ text: 'ab' })));
  });

  it('compares changes with logical line breaks', () => {
    expect(sameTextChanges([{ from: 1, to: 2, insert: 'a\nb' }], [{ rangeOffset: 1, rangeLength: 1, text: 'a\r\nb' }])).toBe(true);
    expect(sameTextChanges([{ from: 1, to: 2, insert: 'a' }], [{ rangeOffset: 2, rangeLength: 1, text: 'a' }])).toBe(false);
  });
});
