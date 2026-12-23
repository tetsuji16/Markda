/// <reference types="@vitest/browser/providers/playwright" />

import { describe, expect, it, vi } from 'vitest';

async function settle(delay = 0): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
}

async function waitForElement(selector: string): Promise<Element> {
  for (let attempt = 0; attempt < 120; attempt++) {
    const element = document.querySelector(selector);
    if (element) return element;
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  throw new Error(`Timed out waiting for ${selector}`);
}

describe('local destinations in the live editor', () => {
  it('shows links and an inline image with special filenames', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const {encodeLinkPath, parseDocumentLink} = await import('../src/documentLink.js');
    const postMessage = vi.fn();
    const names = ['計画).md', '日本\\(版).md', 'a:b.md', 'A&amp;B.md'];
    const text = ['# Editable note', '',
      ...names.map((name, i) => `[Go ${i}](${encodeLinkPath(name)}#section "notes")`),
      '', 'Photo: ![Sample](diagram(v2).png "caption")',
      '', '![Block](diagram(v2).png "caption")',
    ].join('\n');
    (globalThis as typeof globalThis & { __markdaInitial?: unknown }).__markdaInitial = {
      type: 'initialize', uri: 'file:///coverage.md', resourceBaseUri: window.location.origin + '/', themeBaseUri: '',
      version: 1, text,
      settings: {
        contentWidth: 860, autoPairMarkdown: true, typewriterKeepCentered: true,
        previewUpdateDelay: 500, liveTableMaxCells: 600, themeMode: 'light',
        markdown: { math: true, diagrams: true, html: true, breaks: false },
        theme: { light: 'paper', dark: 'midnight' },
        security: { allowRemoteResources: 'never', allowUnsafeHtml: true },
      },
    };
    vi.stubGlobal('acquireVsCodeApi', () => ({
      getState: () => undefined, setState: vi.fn(), postMessage,
    }));

    const { __getEditorView } = await import('../src/webview/main.js');
    await settle();
    const view = __getEditorView();
    await waitForElement('img[alt="Sample"]');
    const links = [...view.dom.querySelectorAll<HTMLElement>('.markda-link-text')];
    expect(links).toHaveLength(names.length);
    names.forEach((name, index) => {
      const link = links[index]!;
      link.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true, cancelable: true }));
      const href = link.dataset.href!;
      expect(postMessage).toHaveBeenCalledWith({ type: 'openLink', href });
      expect(parseDocumentLink(href)).toEqual({ kind: 'local', path: name, fragment: 'section' });
    });
    for (const selector of ['.markda-inline-image img', '.markda-live-image img']) {
      const image = view.dom.querySelector<HTMLImageElement>(selector);
      expect(new URL(image!.src).pathname).toBe('/diagram(v2).png');
    }
    expect(view.state.doc.toString()).toBe(text);
  });
});
