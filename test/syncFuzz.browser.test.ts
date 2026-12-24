import { expect, it, vi } from 'vitest';

/**
 * Connects the real extension host code to the real editor and lets typing,
 * saving, outside changes, and hidden tabs happen in random order with random
 * delays. Whatever happens, both sides have to end up with the same text.
 */
const host = vi.hoisted(() => ({
  listeners: [] as ((event: unknown) => void)[],
  applyEdit: async (_edit: unknown): Promise<boolean> => true,
}));

vi.mock('vscode', () => {
  const disposable = () => ({ dispose: () => undefined });
  class Range { constructor(readonly start: number, readonly end: number) {} }
  class WorkspaceEdit {
    readonly edits: { range: Range; text: string }[] = [];
    replace(_uri: unknown, range: Range, text: string): void { this.edits.push({ range, text }); }
  }
  return {
    env: { language: 'en' }, l10n: { t: (message: string) => message }, Range, WorkspaceEdit,
    workspace: {
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback, inspect: () => ({}), update: () => undefined }),
      onDidChangeTextDocument: (listener: (event: unknown) => void) => { host.listeners.push(listener); return disposable(); },
      onDidChangeConfiguration: disposable,
      applyEdit: (edit: unknown) => host.applyEdit(edit),
    },
    window: { onDidChangeActiveTextEditor: disposable, showWarningMessage: () => undefined, showErrorMessage: () => undefined },
    languages: { onDidChangeDiagnostics: disposable, getDiagnostics: () => [] },
    Uri: { joinPath: (base: { toString(): string }, ...parts: string[]) => ({ toString: () => `${base.toString()}/${parts.join('/')}` }) },
    commands: { executeCommand: async () => undefined },
    ConfigurationTarget: { Global: 1 }, EventEmitter: class { event = disposable; fire(): void {} dispose(): void {} }, TreeItem: class {},
    DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  };
});

const ROUNDS = 60;
const wait = (milliseconds: number) => new Promise<void>((resolve) => { setTimeout(resolve, milliseconds); });

function createRandom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor(state / 65536) % below;
  };
}

it('keeps the editor and the document the same', async () => {
  const { MarkdaEditorProvider } = await import('../src/editorProvider.js');
  let random = createRandom(1);
  const eol = '\r\n';
  const document = {
    uri: { toString: () => 'file:///fuzz.md' }, version: 1, text: '',
    getText: () => document.text, positionAt: (offset: number) => offset, offsetAt: (position: number) => position,
    save: async () => { await wait(random(6)); return true; },
  };
  const change = (edits: { range: { start: number; end: number }; text: string }[]) => {
    const contentChanges = [...edits].sort((a, b) => b.range.start - a.range.start).map(({ range, text }) => {
      document.text = document.text.slice(0, range.start) + text + document.text.slice(range.end);
      return { rangeOffset: range.start, rangeLength: range.end - range.start, text };
    });
    document.version++;
    for (const listener of host.listeners) listener({ document, contentChanges });
  };
  host.applyEdit = async (edit) => {
    const { version } = document;
    await wait(random(8));
    // VS Code refuses an edit when the document changed in the meantime.
    if (document.version !== version) return false;
    change((edit as { edits: never }).edits);
    return true;
  };

  let receive: (message: unknown) => void = () => undefined;
  let changeViewState = () => {};
  // Delivery is in order but takes a while, in both directions.
  let toEditor = Promise.resolve();
  let toHost = Promise.resolve();
  const panel = {
    active: true, visible: true,
    webview: {
      options: {}, html: '', cspSource: 'test', asWebviewUri: (uri: unknown) => uri,
      postMessage: async (data: unknown) => {
        const delay = random(6);
        // VS Code drops what is sent to a hidden webview.
        if (panel.visible) toEditor = toEditor.then(() => wait(delay)).then(() => { window.dispatchEvent(new MessageEvent('message', { data })); });
        return true;
      },
      onDidReceiveMessage: (listener: (message: unknown) => void) => { receive = listener; return { dispose: () => undefined }; },
    },
    onDidChangeViewState: (listener: () => void) => { changeViewState = listener; return { dispose: () => undefined }; },
    onDidDispose: () => ({ dispose: () => undefined }),
  };
  document.text = ['# Title', '', 'one', '', '| a | b |', '| --- | --- |', '| c | d |', '', 'two', ''].join(eol);
  const provider = new MarkdaEditorProvider(
    { extensionUri: { toString: () => 'file:///extension' }, globalStorageUri: { toString: () => 'file:///storage' } } as never,
    { update: () => undefined, setCursor: () => undefined } as never,
    { text: '', tooltip: '', show: () => undefined, hide: () => undefined } as never,
  );
  await provider.resolveCustomTextEditor(document as never, panel as never, {} as never);

  window.document.body.innerHTML = '<div id="app"></div>';
  const { getEditorSettings } = await import('../src/settings.js');
  (globalThis as typeof globalThis & { __markdaInitial?: unknown }).__markdaInitial = {
    type: 'initialize', uri: document.uri.toString(), resourceBaseUri: 'http://localhost/', themeBaseUri: 'http://localhost/',
    version: document.version, text: document.text, settings: getEditorSettings(document.uri as never, 'auto' as never),
  };
  vi.stubGlobal('acquireVsCodeApi', () => ({
    getState: () => undefined, setState: () => undefined,
    postMessage: (message: unknown) => {
      const copy = structuredClone(message);
      const delay = random(6);
      toHost = toHost.then(() => wait(delay)).then(() => receive(copy));
    },
  }));
  const { __getEditorView } = await import('../src/webview/main.js');
  const view = __getEditorView();
  await wait(200);

  const log: string[] = [];
  let conflicts = 0;
  for (let round = 0; round < ROUNDS; round++) {
    random = createRandom(round + 1);
    const typed: string[] = [];
    const besideOutside = new Set<string>();
    log.length = 0;
    let outside = false;
    // Every other round also undoes, edits cells, and deletes from outside. Text
    // may get lost against such changes, but both sides must still agree.
    const rough = round % 2 === 1;
    for (let step = 0; step < 25; step++) {
      const action = random(20);
      if (rough && action < 4 && panel.visible) {
        const cells = view.dom.querySelectorAll<HTMLElement>('td,th');
        const cell = cells[random(cells.length || 1)];
        if (action === 0 || !cell) {
          view.contentDOM.focus();
          view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }));
          log.push('undo');
        } else {
          cell.focus();
          cell.append(`c${random(9)}`);
          cell.dispatchEvent(new InputEvent('input', { bubbles: true }));
          log.push('cell');
        }
      } else if (action < 11 && panel.visible) {
        // Nobody can type here without leaving the cell, which writes it first.
        view.contentDOM.focus();
        const mark = `<${round}.${step}>`;
        const line = view.state.doc.line(1 + random(view.state.doc.lines));
        // Outside of the table, which is written in a normalized form.
        const at = line.text.startsWith('|') ? view.state.doc.length : line.to;
        view.dispatch({ changes: { from: at, insert: action === 0 ? `\n${mark}` : mark }, userEvent: 'input.type' });
        typed.push(mark);
        if (line.number === 1) besideOutside.add(mark);
        log.push(`type ${mark} at ${at}`);
      } else if (action < 13 && panel.visible) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }));
        log.push('save');
      } else if (action < 14) {
        outside = true;
        let start = document.text.indexOf('# Title') + 7;
        if (rough) {
          const lines = document.text.split(eol);
          const line = random(lines.length);
          start = lines.slice(0, line).join(eol).length + (line ? eol.length : 0) + (lines[line]!.startsWith('|') ? 0 : lines[line]!.length);
          if (random(3) === 0 && line && !lines[line]!.startsWith('|')) {
            change([{ range: { start: start - lines[line]!.length, end: start }, text: '' }]);
            log.push(`outside deletes line ${line}`);
            continue;
          }
        }
        change([{ range: { start, end: start }, text: `(${round}.${step})` }]);
        log.push('outside');
      } else if (action === 14) {
        panel.visible = panel.active = !panel.visible;
        if (!panel.visible) window.dispatchEvent(new Event('pagehide'));
        changeViewState();
        log.push(panel.visible ? 'show' : 'hide');
      } else {
        await wait(random(25));
        log.push('wait');
      }
    }
    if (!panel.visible) {
      panel.visible = panel.active = true;
      changeViewState();
      log.push('show');
    }
    const same = () => view.state.doc.toString() === document.text.replaceAll('\r\n', '\n');
    await vi.waitFor(() => expect(same()).toBe(true), { timeout: 2_000, interval: 20 }).catch(() => undefined);
    await wait(120);
    const missing = typed.filter((mark) => !document.text.includes(mark));
    const context = { round, log: log.join('; '), editor: view.state.doc.toString(), document: document.text.replaceAll('\r\n', '\n') };
    expect(context.editor, JSON.stringify(context)).toBe(context.document);
    expect(document.text.replaceAll('\r\n', ''), JSON.stringify(context)).not.toMatch(/[\r\n]/u);
    // Only text at the very place of an outside change may lose against it.
    if (missing.length && outside) conflicts++;
    if (rough) continue;
    expect(missing.filter((mark) => !outside || !besideOutside.has(mark)), JSON.stringify(context)).toEqual([]);
    for (const mark of typed) {
      expect(document.text.split(mark).length - 1, `${mark} ${JSON.stringify(context)}`).toBeLessThanOrEqual(1);
    }
  }
  console.log(`rounds with a conflict: ${conflicts}`);
}, 120_000);
