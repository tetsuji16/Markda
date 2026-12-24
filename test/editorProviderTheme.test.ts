import { beforeEach, describe, expect, it, vi } from 'vitest';

const { documentChangeListeners, getConfiguration, persistedTheme, updateThemeMode } = vi.hoisted(() => {
  const persistedTheme = { value: 'dark' as 'auto' | 'light' | 'dark' };
  const documentChangeListeners: Array<(event: unknown) => void> = [];
  const updateThemeMode = vi.fn(async (_key: string, value: 'auto' | 'light' | 'dark') => {
    persistedTheme.value = value;
  });
  return {
    documentChangeListeners,
    persistedTheme,
    updateThemeMode,
    getConfiguration: vi.fn(() => ({
      get: vi.fn((_key: string, fallback: unknown) => fallback),
      inspect: vi.fn(() => ({ globalValue: persistedTheme.value })),
      update: updateThemeMode,
    })),
  };
});

vi.mock('vscode', () => ({
  env: { language: 'en' },
  l10n: { t: (message: string) => message },
  workspace: {
    getConfiguration,
    onDidChangeTextDocument: vi.fn((listener: (event: unknown) => void) => {
      documentChangeListeners.push(listener);
      return { dispose: vi.fn() };
    }),
    onDidChangeConfiguration: vi.fn(() => ({ dispose: vi.fn() })),
  },
  window: {
    onDidChangeActiveTextEditor: vi.fn(() => ({ dispose: vi.fn() })),
  },
  languages: {
    onDidChangeDiagnostics: vi.fn(() => ({ dispose: vi.fn() })),
    getDiagnostics: vi.fn(() => []),
  },
  Uri: {
    joinPath: vi.fn((base: { toString(): string }, ...parts: string[]) => ({
      toString: () => `${base.toString()}/${parts.join('/')}`,
    })),
  },
  ConfigurationTarget: { Global: 1 },
}));

import { escapeEmbeddedJson, MarkdaEditorProvider } from '../src/editorProvider.js';

describe('editor provider theme synchronization', () => {
  beforeEach(() => {
    documentChangeListeners.length = 0;
    persistedTheme.value = 'dark';
    updateThemeMode.mockClear();
  });

  it('escapes executable HTML characters in one embedded JSON pass', () => {
    expect(escapeEmbeddedJson('a<&>\u2028\u2029z')).toBe('a\\u003c\\u0026\\u003e\\u2028\\u2029z');
  });

  it('ignores metadata-only document events so they cannot overwrite queued typing', async () => {
    const postMessage = vi.fn(async () => true);
    const panel = {
      active: true,
      webview: {
        options: {}, html: '', cspSource: 'test-source', postMessage,
        asWebviewUri: (uri: unknown) => uri,
        onDidReceiveMessage: vi.fn(() => ({ dispose: vi.fn() })),
      },
      onDidChangeViewState: vi.fn(() => ({ dispose: vi.fn() })),
      onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
    };
    const document = {
      uri: { toString: () => 'file:///typing.md' }, version: 2, getText: () => '# Typing',
    };
    const provider = new MarkdaEditorProvider(
      {
        extensionUri: { toString: () => 'file:///extension' },
        globalStorageUri: { toString: () => 'file:///storage' },
      } as never,
      { update: vi.fn(), setCursor: vi.fn() } as never,
      { text: '', tooltip: '', show: vi.fn(), hide: vi.fn() } as never,
    );
    await provider.resolveCustomTextEditor(document as never, panel as never, {} as never);
    postMessage.mockClear();

    for (const listener of documentChangeListeners) listener({ document, contentChanges: [] });

    expect(postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'documentChanged' }));
  });

  it('re-sends the selected theme whenever another editor tab becomes active', async () => {
    let onDidChangeViewState: (() => void) | undefined;
    const postMessage = vi.fn(async () => true);
    const panel = {
      active: false,
      webview: {
        options: {}, html: '', cspSource: 'test-source', postMessage,
        asWebviewUri: (uri: unknown) => uri,
        onDidReceiveMessage: vi.fn(() => ({ dispose: vi.fn() })),
      },
      onDidChangeViewState: vi.fn((listener: () => void) => {
        onDidChangeViewState = listener;
        return { dispose: vi.fn() };
      }),
      onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
    };
    const document = {
      uri: { toString: () => 'file:///second.md' },
      version: 1,
      getText: () => '# Second file',
    };
    const context = {
      extensionUri: { toString: () => 'file:///extension' },
      globalStorageUri: { toString: () => 'file:///storage' },
    };
    const outline = { update: vi.fn(), setCursor: vi.fn() };
    const status = { text: '', tooltip: '', show: vi.fn(), hide: vi.fn() };
    const provider = new MarkdaEditorProvider(context as never, outline as never, status as never);

    await provider.resolveCustomTextEditor(document as never, panel as never, {} as never);
    panel.active = true;
    onDidChangeViewState?.();

    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'configurationChanged',
      settings: expect.objectContaining({ themeMode: 'dark' }),
    }));
  });

  it('accepts a toolbar theme change, broadcasts it, and persists it globally', async () => {
    let onDidReceiveMessage: ((message: unknown) => void) | undefined;
    const postMessage = vi.fn(async () => true);
    const panel = {
      active: true,
      webview: {
        options: {}, html: '', cspSource: 'test-source', postMessage,
        asWebviewUri: (uri: unknown) => uri,
        onDidReceiveMessage: vi.fn((listener: (message: unknown) => void) => {
          onDidReceiveMessage = listener;
          return { dispose: vi.fn() };
        }),
      },
      onDidChangeViewState: vi.fn(() => ({ dispose: vi.fn() })),
      onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
    };
    const document = {
      uri: { toString: () => 'file:///theme.md' }, version: 1, getText: () => '# Theme',
    };
    const context = {
      extensionUri: { toString: () => 'file:///extension' },
      globalStorageUri: { toString: () => 'file:///storage' },
    };
    const provider = new MarkdaEditorProvider(
      context as never,
      { update: vi.fn(), setCursor: vi.fn() } as never,
      { text: '', tooltip: '', show: vi.fn(), hide: vi.fn() } as never,
    );
    await provider.resolveCustomTextEditor(document as never, panel as never, {} as never);
    postMessage.mockClear();
    updateThemeMode.mockClear();

    onDidReceiveMessage?.({ type: 'updateThemeMode', mode: 'light' });
    await vi.waitFor(() => expect(updateThemeMode).toHaveBeenCalledWith('editor.themeMode', 'light', 1));

    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'configurationChanged', settings: expect.objectContaining({ themeMode: 'light' }),
    }));
  });

  it('restores the globally persisted theme after the provider is restarted', async () => {
    const createProviderView = async () => {
      let receiveMessage: ((message: unknown) => void) | undefined;
      const postMessage = vi.fn(async () => true);
      const panel = {
        active: true,
        webview: {
          options: {}, html: '', cspSource: 'test-source', postMessage,
          asWebviewUri: (uri: unknown) => uri,
          onDidReceiveMessage: vi.fn((listener: (message: unknown) => void) => {
            receiveMessage = listener;
            return { dispose: vi.fn() };
          }),
        },
        onDidChangeViewState: vi.fn(() => ({ dispose: vi.fn() })),
        onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
      };
      const provider = new MarkdaEditorProvider(
        {
          extensionUri: { toString: () => 'file:///extension' },
          globalStorageUri: { toString: () => 'file:///storage' },
        } as never,
        { update: vi.fn(), setCursor: vi.fn() } as never,
        { text: '', tooltip: '', show: vi.fn(), hide: vi.fn() } as never,
      );
      await provider.resolveCustomTextEditor({
        uri: { toString: () => 'file:///restart.md' }, version: 1, getText: () => '# Restart',
      } as never, panel as never, {} as never);
      return { provider, postMessage, receive: (message: unknown) => receiveMessage?.(message) };
    };

    const beforeRestart = await createProviderView();
    beforeRestart.receive({ type: 'updateThemeMode', mode: 'light' });
    await vi.waitFor(() => expect(persistedTheme.value).toBe('light'));
    beforeRestart.provider.dispose();

    const afterRestart = await createProviderView();
    afterRestart.postMessage.mockClear();
    afterRestart.receive({ type: 'ready' });
    await vi.waitFor(() => expect(afterRestart.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'configurationChanged', settings: expect.objectContaining({ themeMode: 'light' }),
    })));
    // The HTML of a webview that is loaded again has the text as first opened.
    expect(afterRestart.postMessage).toHaveBeenCalledWith({ type: 'documentChanged', version: 1, text: '# Restart', refresh: true });
  });

  it('sends the current text when a hidden editor is shown again', async () => {
    let changeViewState: (() => void) | undefined;
    const document = { uri: { toString: () => 'file:///hidden.md' }, version: 1, getText: () => 'old' };
    const postMessage = vi.fn(async (_message: unknown) => true);
    const panel = {
      active: true, visible: true,
      webview: {
        options: {}, html: '', cspSource: 'test-source', postMessage,
        asWebviewUri: (uri: unknown) => uri,
        onDidReceiveMessage: vi.fn(() => ({ dispose: vi.fn() })),
      },
      onDidChangeViewState: vi.fn((listener: () => void) => { changeViewState = listener; return { dispose: vi.fn() }; }),
      onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
    };
    const provider = new MarkdaEditorProvider(
      { extensionUri: { toString: () => 'file:///extension' }, globalStorageUri: { toString: () => 'file:///storage' } } as never,
      { update: vi.fn(), setCursor: vi.fn() } as never,
      { text: '', tooltip: '', show: vi.fn(), hide: vi.fn() } as never,
    );
    await provider.resolveCustomTextEditor(document as never, panel as never, {} as never);
    const refreshes = () => postMessage.mock.calls.filter(([message]) => (message as { refresh?: boolean }).refresh);

    changeViewState?.();
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect(refreshes()).toHaveLength(0);

    Object.assign(panel, { active: false, visible: false });
    changeViewState?.();
    Object.assign(document, { version: 2, getText: () => 'new' });
    Object.assign(panel, { active: true, visible: true });
    changeViewState?.();
    await vi.waitFor(() => expect(refreshes()).toEqual([[{ type: 'documentChanged', version: 2, text: 'new', refresh: true }]]));
    // Problems and settings may have changed as well, also when the tab is shown without being active.
    expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'documentChanged' }));
    postMessage.mockClear();
    Object.assign(panel, { active: false, visible: false });
    changeViewState?.();
    Object.assign(panel, { visible: true });
    changeViewState?.();
    await vi.waitFor(() => expect(postMessage.mock.calls.map(([message]) => (message as { type: string }).type).sort())
      .toEqual(['configurationChanged', 'diagnosticsChanged', 'documentChanged']));
  });

  it('reopens a document where it was left', async () => {
    const provider = new MarkdaEditorProvider(
      { extensionUri: { toString: () => 'file:///extension' }, globalStorageUri: { toString: () => 'file:///storage' } } as never,
      { update: vi.fn(), setCursor: vi.fn() } as never,
      { text: '', tooltip: '', show: vi.fn(), hide: vi.fn() } as never,
    );
    const openDocument = async (uri: string) => {
      let receive: ((message: unknown) => void) | undefined;
      const panel = {
        active: true, visible: true,
        webview: {
          options: {}, html: '', cspSource: 'test-source', postMessage: vi.fn(async () => true),
          asWebviewUri: (value: unknown) => value,
          onDidReceiveMessage: vi.fn((listener: (message: unknown) => void) => { receive = listener; return { dispose: vi.fn() }; }),
        },
        onDidChangeViewState: vi.fn(() => ({ dispose: vi.fn() })),
        onDidDispose: vi.fn(() => ({ dispose: vi.fn() })),
      };
      await provider.resolveCustomTextEditor({ uri: { toString: () => uri }, version: 1, getText: () => 'text' } as never, panel as never, {} as never);
      return { html: panel.webview.html, receive: receive! };
    };

    const first = await openDocument('file:///a.md');
    expect(first.html).not.toContain('"position"');
    first.receive({ type: 'position', position: { anchor: 3, head: 4, top: 2, topOffset: 1, focused: true } });
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    expect((await openDocument('file:///b.md')).html).not.toContain('"position"');
    expect((await openDocument('file:///a.md')).html).toContain('"position":{"anchor":3,"head":4,"top":2,"topOffset":1,"focused":false}');
  });
});
