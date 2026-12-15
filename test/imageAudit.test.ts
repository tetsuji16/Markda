import { describe, expect, it } from 'vitest';
import { localImageSources, namesMentioned } from '../src/imageAudit.js';

describe('localImageSources', () => {
  it('finds inline, reference-style, and HTML images but not code or remote images', () => {
    const text = [
      '![inline](a.assets/one.png "title")',
      '![ref][logo]',
      '<img alt="x" src="a.assets/three&#46;png">',
      'Text <img src=\'a.assets/four.svg\'> inline.',
      '![spaced](<a.assets/my photo.png>)',
      '![encoded](a.assets/%E5%9B%B3.png)',
      '`![code](a.assets/code.png)`',
      '',
      '```',
      '![fenced](a.assets/fenced.png)',
      '```',
      '',
      '![remote](https://example.com/x.png) ![relative](//example.com/y.png) ![data](data:image/png;base64,AA==)',
      '',
      '[logo]: a.assets/two.png',
    ].join('\n');
    expect(localImageSources(text).sort()).toEqual([
      'a.assets/four.svg', 'a.assets/my photo.png', 'a.assets/one.png', 'a.assets/three.png', 'a.assets/two.png', 'a.assets/図.png',
    ].sort());
  });
});

describe('namesMentioned', () => {
  it('keeps files that another document mentions, plainly or encoded', () => {
    const found = namesMentioned(['shared.png', 'my photo.png', '図.png', 'lonely.png'], [
      '![x](../a.assets/SHARED.png)',
      '<img src="a.assets/my%20photo.png">',
      '![y](a.assets/%E5%9B%B3.png)',
    ]);
    expect([...found].sort()).toEqual(['my photo.png', 'shared.png', '図.png']);
  });
});
