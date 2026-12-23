import { describe, expect, it } from 'vitest';
import MarkdownIt from 'markdown-it';
import { extractLocalLinks, renameLinkEdits } from '../src/workspaceLinks';

describe('workspace Markdown links', () => {
  it('extracts inline links, images, angle destinations and definitions with precise ranges', () => {
    const text = '[a](./some%20file.md?q=1#top) ![img](<../pic%20one.png>)\n[ref]: ./ref.md "title"';
    const links=extractLocalLinks(text);
    expect(links.map(l=>l.href)).toEqual(['./some%20file.md?q=1#top','../pic%20one.png','./ref.md']);
    for (const link of links) expect(text.slice(link.from,link.to).replace(/\\([()<>\\])/gu,'$1')).toBe(link.href);
  });

  it('ignores fenced, indented, inline code, comments and front matter', () => {
    const text = '---\ntitle: "[fake](bad.md)"\n---\n`[x](inline.md)` [ok](real.md)\n\n```md\n[x](fenced.md)\n```\n    [x](indented.md)\n<!-- [x](comment.md) -->';
    expect(extractLocalLinks(text).map(l=>l.href)).toEqual(['real.md']);
  });

  it('ignores code fences nested in blockquotes and lists', () => {
    const text = '> ```md\n> [quoted](hidden.md)\n> ```\n\n- item\n  ```md\n  [listed](hidden-too.md)\n  ```\n\n[visible](visible.md)';
    expect(extractLocalLinks(text).map(link => link.href)).toEqual(['visible.md']);
  });

  it('requires an unescaped opening bracket and decodes HTML entities in destinations', () => {
    const text = 'plain](not-a-link.md) \\[escaped](not-a-link-either.md) [real](file&#32;name.md)';
    expect(extractLocalLinks(text).map(link => link.href)).toEqual(['file name.md']);
  });

  it('handles reference definitions with CR-only line endings', () => {
    const text = '[doc]: <some%20file.md> "title"\r\n\r\n[another]: other.md\r';
    expect(extractLocalLinks(text).map(link => link.href)).toEqual(['some%20file.md', 'other.md']);
  });

  it('rewrites only matching local destinations relative to the moved source and preserves suffixes', () => {
    const text='[doc](../old%20folder/page.md?view=1#part) and [anchor](#part) and [web](https://example.com)\n![pic](./old.png)';
    const edits=renameLinkEdits(text,'notes/sub/source.md',[{oldPath:'notes/old folder/page.md',newPath:'notes/new folder/page.md'},{oldPath:'notes/sub/old.png',newPath:'notes/sub/assets/old.png'}]);
    expect(edits).toEqual([
      {from:text.indexOf('../old%20folder/page.md'),to:text.indexOf('../old%20folder/page.md')+'../old%20folder/page.md?view=1#part'.length,insert:'../new%20folder/page.md?view=1#part'},
      {from:text.indexOf('./old.png'),to:text.indexOf('./old.png')+'./old.png'.length,insert:'./assets/old.png'}
    ]);
  });

  it('handles escaped and nested parentheses in destinations', () => {
    const text='[a](dir/file\\(one\\).md) [b](dir/(nested).md)';
    expect(extractLocalLinks(text).map(l=>l.href)).toEqual(['dir/file(one).md','dir/(nested).md']);
  });

  it('extracts anchor links, accepts inline titles, and ignores multiline code spans', () => {
    const text = '[same](#part) [title](local.md "a title") [multi](local.md\n\'title\')\n``code\n[x](hidden.md)\ncode`` [visible](shown.md)';
    expect(extractLocalLinks(text).map(link => link.href)).toEqual(['#part', 'local.md', 'local.md', 'shown.md']);
  });

  it.each(['\n\n', '\n# ', '\n- '])('does not hide links across a Markdown block boundary %j', (separator) => {
    const text = "A lone `" + separator + "[design](draft.md) and another lone `";
    const renderer = new MarkdownIt();
    expect(renderer.render(text)).toContain('href="draft.md"');
    expect(extractLocalLinks(text).map(link => link.href)).toEqual(['draft.md']);
    const [edit] = renameLinkEdits(text, '/docs/source.md', [{ oldPath: '/docs/draft.md', newPath: '/docs/final.md' }]);
    expect(edit).toBeDefined();
    const updated = text.slice(0, edit!.from) + edit!.insert + text.slice(edit!.to);
    expect(renderer.render(updated)).toContain('href="final.md"');
  });

  it('updates relative links when only the source document moves', () => {
    const text = '[inside](./sibling.md) [outside](../shared.md) [anchor](#section)';
    const edits = renameLinkEdits(text, '/repo/docs/a/source.md', [{ oldPath: '/repo/docs/a/source.md', newPath: '/repo/archive/source.md' }]);
    expect(edits.map(edit => edit.insert)).toEqual(['../docs/a/sibling.md', '../docs/shared.md']);
  });

  it('maps folder moves and individual target moves while retaining absolute destinations', () => {
    const text = '[inside](../guide/page.md) [outside](../../shared.md) [absolute](/repo/shared.md)';
    const edits = renameLinkEdits(text, '/repo/docs/a/source.md', [
      { oldPath: '/repo/docs', newPath: '/repo/archive/docs' },
      { oldPath: '/repo/shared.md', newPath: '/repo/assets/shared.md' }
    ]);
    expect(edits.map(edit => edit.insert)).toEqual(['../../../assets/shared.md', '/repo/assets/shared.md']);
  });

  it('does not treat text across a blank line or a spaced bracket as a link', () => {
    const text = '[foo\n\nbar](across.md) [spaced] (spaced.md) [ok](ok.md)';
    expect(extractLocalLinks(text).map(link => link.href)).toEqual(['ok.md']);
  });

  it('does not start a code span at an escaped backtick', () => {
    const text = '\\`not code [a](a.md) and `real [b](b.md)` done';
    expect(extractLocalLinks(text).map(link => link.href)).toEqual(['a.md']);
  });

  it('percent-encodes absolute destinations and matches paths without case when asked', () => {
    const text = '[abs](/repo/Old%20Name.md) [rel](./OLD%20NAME.md)';
    const edits = renameLinkEdits(text, '/repo/source.md', [{ oldPath: '/repo/Old Name.md', newPath: '/repo/New Name.md' }], { caseInsensitive: true });
    expect(edits.map(edit => edit.insert)).toEqual(['/repo/New%20Name.md', './New%20Name.md']);
    expect(renameLinkEdits(text, '/repo/source.md', [{ oldPath: '/repo/Old Name.md', newPath: '/repo/New Name.md' }], { caseInsensitive: false })
      .map(edit => edit.insert)).toEqual(['/repo/New%20Name.md']);
  });

  it('keeps file names in Japanese and other scripts readable when it rewrites links', () => {
    const text = '![](画像.png) [memo](./docs/メモ.md#見出し) [enc](%E7%94%BB%E5%83%8F.png) [sp](my%20file.md)\n';
    const moved = renameLinkEdits(text, '/w/notes/doc.md', [{ oldPath: '/w/notes/doc.md', newPath: '/w/other/doc.md' }], { caseInsensitive: false });
    expect(moved.map((edit) => edit.insert)).toEqual([
      '../notes/画像.png', '../notes/docs/メモ.md#見出し', '../notes/%E7%94%BB%E5%83%8F.png', '../notes/my%20file.md',
    ]);
    const renamed = renameLinkEdits(text, '/w/notes/doc.md', [{ oldPath: '/w/notes/画像.png', newPath: '/w/notes/写真 1.png' }], { caseInsensitive: false });
    expect(renamed.map((edit) => edit.insert)).toEqual(['写真%201.png', '%E5%86%99%E7%9C%9F%201.png']);
  });
});
