# Changelog

All notable changes to Markda are documented in this file.

## 0.1.54 - 2026-12-24

- Text is no longer lost when you type while saving several times in a row,
  right before or after switching tabs, or in a table, code block, or callout
  that another program changes at the same moment.
- Merging outside changes into a document that starts with an empty line no
  longer damages its first lines, and emoji are no longer split in two.
- Changes that another program makes at the end of the block you are editing are
  shown, and you stay in the same cell when only other cells changed.
- Editing a reference definition after typing above it no longer overwrites
  another definition, and table of contents entries lead to the right heading.
- Undo of a step that changed both text and a table returns to the text, and
  does not scroll when the change is already visible.
- The outline, problems, and settings are up to date after switching tabs.

## 0.1.53 - 2026-12-24

- Ctrl+Z and Ctrl+Y in a table cell, code block, callout, footnote, HTML block,
  or formula keep the caret there, at the text that changed. The second Ctrl+Z
  no longer jumps to the top of the document, and what you type next no longer
  ends up in the first heading.
- Pressing Ctrl+Z in a paragraph to undo an edit in a table or another block
  goes to that edit instead of the place where the caret was before.

## 0.1.52 - 2026-12-24

- Switching to another tab and back no longer sends the caret and the view to
  the top of the document, shows text from before the latest edits, or drops the
  undo history. You can go on typing right away, also in a table cell.
- Files opened from the Explorer with a single click return to where you left
  them. The place is also kept when the window is reloaded.
- Clicking formatted text, such as bold, in a table cell puts the caret there.
- Clicking a code block or another block no longer loses the caret after text
  above it was edited, or when the previous block was edited just before.
- The view stays still in more cases: the measured height of a block now always
  reaches the block in use, clicked text stays under the pointer, and a list or
  quote that becomes a paragraph is redrawn at once instead of later.

## 0.1.51 - 2026-12-24

- Renaming a linked file now preserves links and images even when its name
  contains unmatched parentheses or characters Markdown might otherwise
  interpret as part of a link.
- Backlinks, broken-link checks, and rename updates no longer miss real links
  when an unmatched backtick appears in a different Markdown block.
- The live editor shows the same link and image destinations as the preview
  when a file name contains balanced parentheses.
- Multi-line selections remain visible across headings and adjacent text
  instead of disappearing on individual lines.

## 0.1.50 - 2026-12-23

- The view no longer jumps to another part of the document a moment after typing
  in a long table, code block, or callout whose top is scrolled out of sight.
  The jump could also take the caret away.
- A new last line in a code block is shown right away, and text entered on it
  with an input method such as Japanese no longer replaces the line break.

## 0.1.49 - 2026-12-23

- The caret no longer disappears a moment after typing in a table cell, code
  block, callout, footnote, HTML block, or formula. These blocks were rebuilt
  after each edit, which dropped the caret.
- The caret stays on its text when a formatter, trimming on save, or another
  editor changes the document. It used to stay at the same character count and
  could land on another line.
- Clicking elsewhere right after typing in a table or code block puts the caret
  where you clicked.
- Text typed while the document is being saved or changed outside the editor is
  kept when the two changes are in different places.

## 0.1.48 - 2026-12-15

- Link checks accept anchors written as raw HTML, such as `<a id="setup"></a>`
  or `<a name="setup">`, and following such a link jumps to it in the editor.
- Following a link to a `.txt` file opens it in the default text editor.
  Markda opens plain text files only when you choose it.
- HTML, PDF, and PNG exports follow the `markda.markdown.math` setting, so
  dollar signs stay as written when math is turned off.
- Backlinks on Windows and macOS find links whose path differs from the file
  name only in letter case.

## 0.1.47 - 2026-12-15

- YAML front matter no longer shows up as a heading in the outline, and the
  preview and HTML, PDF, and PNG exports no longer render it as a rule and a
  heading. Heading commands can no longer rename or move front matter.
- The export title comes from the first real `#` heading, not from a comment
  inside a code block or front matter.
- Links rewritten after a rename or move, and inserted or pasted images, keep
  non-ASCII file names readable instead of percent-encoding them. Links that
  were already percent-encoded stay that way.
- Moving or copying an image changes only links to that exact file (for
  example, moving `a.png` no longer changes `data.png`), and Copy changes
  only the image you picked.
- Images in folders above the document, such as `../images/x.png`, now show
  in the editor.
- The Files view picks up Markdown files created, deleted, or renamed outside
  VS Code.
- Pasted HTML keeps nested lists on their own lines and no longer produces
  broken bold or italic markers around spaces.
- Bullet, numbered, and task list commands replace an existing list marker
  instead of adding a second one, keep indentation, and skip blank lines.
- Clear formatting no longer joins paragraphs or breaks images.

## 0.1.46 - 2026-12-15

- Saving a file that mixes line-ending styles no longer joins two lines when
  an edit puts a new line next to an old carriage return.
- The unused-image audit also keeps images that the current document names
  outside image syntax, such as in `srcset`, plain links, or CSS `url()`.
- Pasted HTML code with spaces at both ends keeps those spaces, and empty
  code no longer becomes stray backticks.
- GitHub Releases are now created automatically after a successful
  Marketplace publish on `main`.

## 0.1.45 - 2026-12-15

Editing and sync
- Keep typing that has not reached VS Code yet when the file changes outside
  the editor, and stop treating edits from another view as Markda's own
  (#47, #70).
- Merge outside changes into a code block that is being edited instead of
  overwriting them, and show a conflict when both touch the same lines (#52).
- Keep each line ending in files that mix CRLF and LF (#49).
- Heading rename, promote, demote, and move commands now read the current
  document, so they keep the `#` markers and act on the right heading
  (#54, #57).
- Task checkboxes in the preview toggle the right list item (#58).
- Enter and fence detection follow CommonMark fence rules (#59).
- Pasted HTML keeps code that contains backticks, and link targets with
  brackets or spaces (#50).

Rendering
- Dollar amounts such as `$5 and $10` no longer turn into math, and math
  preprocessing skips fenced code (#63, #72).
- Table detection and cell splitting match the renderer, including escaped
  pipes and pipes in code (#66).
- Outline, heading anchors, the preview, and link checks use one heading
  model, so anchors and clicks line up (#67).
- Protocol-relative image URLs (`//host/image.png`) are treated as remote
  images (#60).

Export
- External export commands can be cancelled, time out after 10 minutes, and
  stop their whole process tree (#48, #61).
- The external tool picker shows the exact command line that will run (#68).
- Multibyte UTF-8 output from external tools is no longer garbled (#69).
- A broken image no longer fails a PDF or image export; Markda reports how
  many images could not be loaded (#56).

Workspace
- Applying a style preset works in a window with no folder open (#51).
- Link checks no longer follow symbolic links out of the workspace (#53).
- The unused-image audit finds images in HTML `<img>` tags and reference
  links, and checks other documents before offering to delete (#62).
- Renaming files updates more kinds of links correctly, including on
  case-insensitive file systems (#64).
- Release resources held by the file and outline views (#55).
- The documentation now says Markda supports local workspaces only (#71).
- `.txt` files open in VS Code's text editor by default. Use **Open with
  markda** or **Markda: Configure File Associations** to edit them in Markda;
  existing associations keep working (#65).

## 0.1.44 - 2026-11-02

- Add automatic and manual file encoding selection, with unsaved-change protection.

## 0.1.43 - 2026-10-27

- Add a German user guide and include it in the localized guide navigation.

## 0.1.42 - 2026-10-27

- Add Simplified Chinese and Spanish user guides and language navigation.

## 0.1.41 - 2026-10-24

- Add an editor title action to open supported Markdown and text files with Markda from VS Code’s standard text editor.

## 0.1.40 - 2026-10-23

- Fix styled HTML and PDF printing, and image exports, so scrollbars are hidden
  and long text, code blocks, tables, and ordinary display equations fit within
  the page or image width.
- Extremely wide, indivisible display equations may still extend beyond the
  page or image width.

## 0.1.39 - 2026-10-23

- Fix: PDF exports no longer show scrollbars on code blocks; print styles now
  hide scrollbars and let code blocks print in full.

## 0.1.38 - 2026-10-21

- Update the README and Marketplace listing entry points with the official
  website, introduction video, and GUI walkthrough.

## 0.1.37 - 2026-10-20

- Fix: PDF export no longer leaves an empty diagram frame on its own page.
  A Mermaid diagram taller than the page is now scaled to fit one page instead
  of being cut at page breaks, and a heading stays on the page of the block
  that follows it.

## 0.1.36 - 2026-10-19

- Add complete extension UI and metadata translations for the 11 supported
  locales, with checks for translation completeness and placeholder consistency.
- Improve the English and Japanese Marketplace/GitHub README entry points with
  clear installation guidance, localized command names, and current feature
  information.
- Refresh the GitHub repository description, Marketplace homepage link, and
  discovery topics.

## 0.1.35 - 2026-10-19

- Fix: keep editable fenced code and native controls on Markda's selected light or dark palette when the VS Code host uses the opposite theme.
- Fix: discover installed Chromium-family browsers across PATH and common system and per-user locations, and make PDF/image export use isolated profiles and verify fresh output files.
- Fix: render Mermaid diagrams in PDF and image exports before capture, reuse the rendered document, and replace policy-blocked remote images with visible placeholders.

## 0.1.34 - 2026-10-17

- Performance: typing inside a table or code block no longer slows down with
  the number of tables in the document (34ms to 8ms per keystroke in a
  6,400-line document with 400 tables).
- Security: update markdown-it, Mermaid, and DOMPurify past published
  advisories, including a linkify slowdown on large documents and Mermaid CSS
  injection from diagram source.

## 0.1.33 - 2026-10-17

- Fix: leaving a table near the end of a document no longer shifts the
  document down when the table toolbar closes.

## 0.1.32 - 2026-10-17

- Fix: reserve the editor scrollbar gutter so the scrollbar appearing while a
  table is open (short documents) cannot change the text width and re-wrap or
  shift the document.

## 0.1.31 - 2026-10-17

- Fix: opening a table no longer shifts the document down when the document is
  too short to scroll; the table toolbar now always keeps the text in place.

## 0.1.30 - 2026-10-17

- Remove the Marketplace "Preview" label.

## 0.1.29 - 2026-10-17

- Fix: image export now measures the rendered page, so the PNG contains the
  whole document instead of cutting off documents with images, tables, or
  display math. Documents taller than 16,000px show a warning that suggests
  PDF export.
- Security: limit automatic link checking to the workspace (or a standalone
  document's folder), so opening a document no longer reads files outside it
  or contacts `//host/share` network paths.
- Security: block scripts, network requests, and network-share images in the
  page rendered for PDF and image export, and apply `allowRemoteResources` to
  remote images there.
- Security: restrict image move, copy, and trash actions to image files.

## 0.1.28 - 2026-10-16

- Keep the editor viewport stable during pointer selections and selection-toolbar
  formatting while retaining keyboard scrolling to off-screen cursors.
- Improve selected code readability in dark mode and verify selection contrast.

## 0.1.27 - 2026-10-16

- Preserve the original insertion point when pasted or selected images finish
  saving asynchronously.

## 0.1.26 - 2026-10-10

- Add source-preserving heading folding, Outline section commands, and automatic
  expansion when navigating to a folded heading.
- Check local document/image links and heading anchors in Problems after editing.
- Create unsaved documents from meeting, spec, daily, and custom templates.
- Review and select link updates when renaming files or folders in VS Code;
  preserve relative paths and anchors and exclude Markdown code blocks/spans.
- Add a collapsed Backlinks view for referring workspace documents.
- Keep the existing toolbar unchanged and load link parsing after activation.


## 0.1.25 - 2026-10-10

- Keep Recent and Pinned file entries synchronized when files or folders are
  renamed or deleted, including changes during the initial workspace scan.
- Preserve heading-link positions in CRLF and CR documents and ignore headings
  inside code fences until a valid matching closing fence is reached.
- Preserve subpixel math-block heights when opening source editors to avoid
  shifting following document blocks.
- Allow publication retries without bumping an unpublished extension version.
- Validate browser editing regressions before Marketplace publication and
  retain the packaged VSIX as a workflow artifact.

## 0.1.24 - 2026-08-02

- Rebuilt the activity-bar glyph as a clear 24-pixel monochrome M with its
  right leg continuing into a downward arrow across light and dark themes.

## 0.1.23 - 2026-08-02

- Refreshed the Markda icon, GitHub social preview, Marketplace hero, and
  introductory copy around source-preserving rendered Markdown editing.

## 0.1.22 - 2026-07-30

- Restored direct access to common list, quote, code, table, and image actions
  on wide editor windows while retaining compact menus at smaller widths.
- Kept both wide and compact toolbar layouts free of horizontal overflow.
- Moved document statistics and heading analysis off the initial paint path.
- Avoided loading the full emoji catalog for ordinary colons in URLs, times,
  and prose, reducing unnecessary startup work.

## 0.1.21 - 2026-07-29

- Kept light and dark code colors independent from generic surface overrides,
  preventing unreadable fenced and inline code after theme changes.
- Drew multi-line selections within each rendered Markdown line instead of
  filling the vertical margins between headings, lists, quotes, and blocks.
- Improved responsive editor controls and accessibility, including keyboard
  toolbar navigation and clearer compact menus.
- Strengthened unit and Chromium regression checks for theme switching,
  selection geometry, editing, saving, and undo behavior.

## 0.1.20 - 2026-07-28

- Disabled contributed Markda keybindings by default to avoid overriding VS
  Code shortcuts. They can be restored with the
  `markda.editor.enableDefaultKeybindings` setting, switched directly from the
  editor toolbar, or assigned individually.
- Added responsive document formatting controls, an H1–H6 style picker, a
  selection toolbar, link editor, slash insertion, and contextual block menu.
- Added visible synchronization state, in-editor statistics/current-section
  status, diagnostic quick fixes, and empty-document onboarding.
- Added file pin/rename/trash/reveal actions plus outline rename, level, and
  section-movement controls.
- Added image resizing and asset auditing, code language/copy controls, and
  block move/duplicate shortcuts.
- Added PNG export, PDF paper and margin settings, theme selection, typography
  controls, and writing presets.
- Removed full-document statistics and heading scans from cursor movement and
  cached status-bar elements and derived document state for faster editing in
  large documents.

## 0.1.19 - 2026-07-27

- Unified source and live-code syntax colors behind the same light/dark CSS palette so every programming-code surface follows theme changes and custom themes consistently.
- Made theme switching paint-only for syntax colors, avoiding CodeMirror state reconfiguration and fenced-code widget reconstruction.
- Added Chromium regression coverage for code backgrounds, keywords, and strings across light-to-dark-to-light transitions while verifying that the live code DOM remains stable.

## 0.1.18 - 2026-07-26

- Preserved all live Markdown editing improvements while consolidating them on the latest `main` release line.
- Removed full-document string allocation from Markdown delimiter pairing and empty-pair deletion.
- Classified live-preview refresh effects in one pass on the latency-sensitive editing path.

## 0.1.17 - 2026-07-26

- Added same-document and cross-document heading anchors plus source-preserving `[toc]` widgets.
- Added lazily loaded YAML Front Matter fields and full emoji-shortcode rendering.
- Added syntax-highlighted editable code blocks, labeled equation numbering, and `\ref` / `\eqref` resolution.
- Mapped VS Code diagnostics into the live editor.
- Added PDF export through Edge, Chrome, or Chromium and Workspace Trust-aware external export targets without shell execution.
- Restyled document search to match VS Code, including a collapsed replace row and compact icon controls.
- Kept Enter and Shift+Enter inside the search field while navigating matches, then restored editing at the selected match on Escape.
- Removed repeated search-panel DOM scans from ordinary editor updates and hardened CodeMirror layout overrides.

## 0.1.16 - 2026-07-26

- Added localized extension metadata and in-editor UI for Arabic, German, Spanish, French, Japanese, Korean, Brazilian Portuguese, Russian, Simplified Chinese, and Traditional Chinese.
- Preserved Mermaid's diagram-level lazy chunks so opening a diagram no longer compiles the entire 3.3 MB renderer bundle.
- Refreshed the Marketplace showcase image to present Markda's primary editing modes and Markdown features more clearly.

## 0.1.15 - 2026-07-26

- Reduced first-file activation cost by splitting the HTML export renderer out of the extension startup bundle.
- Removed unused HTML, CSS, and JavaScript language parsers from the editor startup path and enforced bundle-size budgets.
- Eliminated duplicate initial live-preview work and kept theme updates from rebuilding unchanged syntax highlighting.
- Updated the Files view incrementally instead of rescanning or rebuilding the complete workspace tree when opening and changing Markdown files.
- Added large-document and sub-second Chromium startup regression coverage.

## 0.1.14 - 2026-07-25

- Rendered paragraph soft breaks as spaces in live mode while preserving explicit hard breaks and block boundaries.
- Loaded KaTeX styles on demand and minified production bundles to improve editor startup performance.
- Matched block math and Mermaid source editors to their rendered height and expanded them as content grows.
- Improved pointer-driven block refreshes and added Chromium regression coverage for cursor placement and live-editor layout.

## 0.1.13 - 2026-07-25

- Removed the math and diagrams feature section from the Marketplace introduction.

## 0.1.12 - 2026-07-25

- Refreshed the Marketplace introduction and specification-view screenshot to emphasize source-preserving Markdown editing.

## 0.1.10 - 2026-07-24

- Preserved CRLF and CR-only document separators when synchronizing live-editor changes, preventing edits from drifting after line breaks.
- Loaded workspace Markdown files only when the Files view is first opened, reducing activation work while keeping the view current after file changes.
- Improved keyboard editing, theme, and cursor regression coverage for the live editor.

## 0.1.9 - 2026-07-24

- Added writing and math-editing screenshots to the GitHub and Marketplace introduction.
- Refined the extension description around Markda's calm, source-preserving writing experience.

## 0.1.8 - 2026-07-23

- Opened rendered inline math, block math, fenced math, and Mermaid source editors with a single click.
- Kept Markdown syntax collapsed when the caret is exactly at the right edge of an inline span, matching Typora-style live preview behavior.
- Prevented `Ctrl+S` from blurring or rebuilding active table, code, callout, math, and Mermaid editors, eliminating viewport movement while saving.
- Added Chromium regression coverage for dark-to-light code colors and rendered-source editing interactions.

## 0.1.7 - 2026-07-23

- Improved cursor responsiveness by avoiding unnecessary block-widget refreshes on ordinary paragraph movement.
- Optimized outline tracking and document statistics for large Markdown files.
- Validated toolbar theme changes before synchronizing and persisting them.
- Added regression coverage for theme persistence, message validation, and Unicode statistics.

## 0.1.6 - 2026-07-23

- Standardized all user-facing text and public documentation on English.
- Removed product-comparison copy and related Marketplace metadata.
- Added a GitHub Sponsors link to the README and Marketplace metadata.
- Excluded development-only documents from the published extension package.

## 0.1.5 - 2026-07-23

- Fixed live Markdown initialization so math, tables, code blocks, and inline formatting render correctly on first open.
- Kept light, dark, and automatic theme selections synchronized across open editor tabs and restored webviews.
- Improved table toolbar behavior for focused live cells, including row and column operations that preserve focus.
- Made Mermaid labels render reliably without unsafe SVG foreign objects and bundled the fonts required by KaTeX.
- Preserved the viewport during undo and redo in editable widgets and hid stale Markdown source markers after focus changes.
- Added browser and unit regression coverage for initialization, diagrams, tables, themes, cursor behavior, and widget history.

## 0.1.4 - 2026-07-19

- Added unified undo and redo behavior for source text, editable tables, and code blocks.
- Improved live Markdown marker rendering, list bullets, links, cursor visibility, and active-line highlighting.
- Fixed duplicate plain-text paste handling and kept external document history intact.

## 0.1.3 - 2026-07-19

- Documented and completed the prioritized editing plan.
- Hardened final edit synchronization and IME-aware editable widgets.
- Added regression coverage and verified the optimized production package before publishing.

## 0.1.2 - 2026-07-19

- Made typing responsive in large documents by moving outline, statistics, and preview work off the keystroke path.
- Reduced editor-host traffic by acknowledging local edits without sending the full document back after every change.
- Reduced the initial webview bundle from about 8.9 MB to 1.3 MB by loading Mermaid only when a diagram is rendered.
- Improved initial document rendering and avoided unnecessary full-document work for live decorations and tables.
- Prevented pending edits and IME table-cell text from being stranded when an editor is hidden or closed.
- Added document-style paragraph breaks, smart HTML paste, safer link editing, and direct code-block editing.
- Added numbered-list, block-quote, code-block, strikethrough, and clear-formatting commands.
- Deferred KaTeX as well as Mermaid, delayed optional preview refreshes, and added a lightweight fallback for very large tables.

## 0.1.1 - 2026-07-19

- Replaced the Marketplace icon with Markda's dark live-editor canvas and M/Markdown-arrow identity.

## 0.1.0 - 2026-07-19

Initial preview release.

- Source-preserving live Markdown editing backed by VS Code text documents
- In-place editing for links, tasks, images, tables, code, math, and Mermaid diagrams
- Table controls, image paste and drag-and-drop, outline, file navigation, and document search
- Focus mode, typewriter mode, themes, document statistics, and styled or bare HTML export
- Workspace Trust-aware resource and HTML security settings

