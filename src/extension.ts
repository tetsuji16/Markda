import * as vscode from 'vscode';
import * as path from 'node:path';
import type { ExportService } from './exportService.js';
import {
  applyMarkdaAssociations,
  defaultTextEditorViewType,
  markdaViewType,
  opensWithMarkda,
  supportedFileTypes,
} from './editorAssociations.js';
import { MarkdaEditorProvider } from './editorProvider.js';
import { changeEncoding } from './encoding.js';
import { FileProvider } from './fileProvider.js';
import { OutlineProvider } from './outlineProvider.js';
import type { Heading } from './protocol.js';
import { analyzeDocument, getStatistics } from './statistics.js';
import { headingEdit, locateHeading, moveHeadingSectionEdit, type HeadingOperation } from './headingEdits.js';
import { LinkService } from './linkService.js';
import { getDocumentTemplates, renderTemplate } from './templates.js';

export function activate(context: vscode.ExtensionContext): void {
  if (vscode.env.uiKind !== vscode.UIKind.Desktop || vscode.env.remoteName) {
    void vscode.window.showWarningMessage(vscode.l10n.t('markda supports local VS Code Desktop workspaces only.'));
    return;
  }

  const outline = new OutlineProvider();
  const files = new FileProvider(context);
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 80);
  status.command = 'markda.showStatistics';
  const links = new LinkService();
  const backlinks = vscode.window.createTreeView('markda.backlinks', { treeDataProvider: links });
  const editor = new MarkdaEditorProvider(context, outline, status, (uri) => {
    files.recordOpen(uri);
    const document = vscode.workspace.textDocuments.find((item) => item.uri.toString() === uri.toString());
    if (document) links.setDocument(document);
    if (backlinks.visible) void links.refreshBacklinks(document).catch(reportLinkError);
  });
  let exporter: ExportService | undefined;
  async function getExporter(): Promise<ExportService> {
    if (!exporter) {
      const module = await import('./exportService.js');
      exporter = new module.ExportService(context.extensionUri);
    }
    return exporter;
  }

  context.subscriptions.push(
    outline,
    files,
    editor,
    links,
    backlinks,
    backlinks.onDidChangeVisibility((event) => { if (event.visible) void links.refreshBacklinks(editor.getActiveDocument()).catch(reportLinkError); }),
    vscode.workspace.onDidChangeTextDocument((event) => links.documentChanged(event.document)),
    vscode.workspace.onDidCloseTextDocument((document) => links.closeDocument(document)),
    vscode.workspace.onWillRenameFiles((event) => event.waitUntil(links.prepareRename(event.files).catch((error) => { reportLinkError(error); return new vscode.WorkspaceEdit(); }))),
    status,
    vscode.window.registerCustomEditorProvider(MarkdaEditorProvider.viewType, editor, {
      // Rebuilding the editor on every tab switch would lose the undo history
      // and whatever is being edited inside a table or code block.
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    }),
    vscode.window.registerTreeDataProvider('markda.outline', outline),
    vscode.window.registerTreeDataProvider('markda.files', files),
    vscode.workspace.onDidCreateFiles((event) => files.addFiles(event.files)),
    // VS Code reports only its own file operations above. Files that git, a
    // terminal, or another program creates or deletes reach the list here.
    ...watchMarkdownFiles(files),
    vscode.workspace.onDidDeleteFiles((event) => { files.deleteFiles(event.files); links.invalidate(); if (backlinks.visible) void links.refreshBacklinks(editor.getActiveDocument()).catch(reportLinkError); }),
    vscode.workspace.onDidRenameFiles((event) => { files.renameFiles(event.files); links.invalidate(); if (backlinks.visible) void links.refreshBacklinks(editor.getActiveDocument()).catch(reportLinkError); }),
    register('markda.open', async (uri?: vscode.Uri) => openWithMarkda(uri)),
    register('markda.reopenWith', () => reopenWithAnotherEditor(editor.getActiveDocument())),
    register('markda.changeEncoding', () => changeEncoding(editor.getActiveDocument())),
    register('markda.configureFileAssociations', () => configureFileAssociations()),
    register('markda.newFile', () => createMarkdownFile()),
    register('markda.newFromTemplate', () => createFromTemplate()),
    register('markda.checkLinks', async () => { const document = editor.getActiveDocument() ?? vscode.window.activeTextEditor?.document; if (document) { await links.check(document).catch(reportLinkError); await vscode.commands.executeCommand('workbench.actions.view.problems'); } }),
    register('markda.showBacklinks', async () => { await vscode.commands.executeCommand('markda.backlinks.focus'); await links.refreshBacklinks(editor.getActiveDocument()).catch(reportLinkError); }),
    register('markda.refreshBacklinks', () => links.refreshBacklinks(editor.getActiveDocument()).catch(reportLinkError)),
    register('markda.toggleHeadingFold', (item?: { heading?: Heading } | Heading) => editor.sendCommand('toggleHeadingFold', itemHeading(item))),
    register('markda.foldAllHeadings', () => editor.sendCommand('foldAllHeadings')),
    register('markda.unfoldAllHeadings', () => editor.sendCommand('unfoldAllHeadings')),
    register('markda.focusCurrentSection', () => editor.sendCommand('focusCurrentSection')),
    register('markda.duplicate', () => duplicateDocument(editor.getActiveDocument())),
    register('markda.toggleSourceMode', () => editor.sendCommand('toggleSourceMode')),
    register('markda.toggleFocusMode', () => editor.sendCommand('toggleFocusMode')),
    register('markda.toggleTypewriterMode', () => editor.sendCommand('toggleTypewriterMode')),
    register('markda.showOutline', () => vscode.commands.executeCommand('markda.outline.focus')),
    register('markda.showFiles', () => vscode.commands.executeCommand('markda.files.focus')),
    register('markda.filterOutline', async () => outline.setFilter(await vscode.window.showInputBox({ prompt: vscode.l10n.t('Filter headings'), placeHolder: vscode.l10n.t('Heading text') }) ?? '')),
    register('markda.clearOutlineFilter', () => outline.setFilter('')),
    register('markda.renameHeading', (item: { heading?: Heading } | Heading) => editHeading(editor.getActiveDocument(), outline.getHeadings(), itemHeading(item), 'rename')),
    register('markda.promoteHeading', (item: { heading?: Heading } | Heading) => editHeading(editor.getActiveDocument(), outline.getHeadings(), itemHeading(item), 'promote')),
    register('markda.demoteHeading', (item: { heading?: Heading } | Heading) => editHeading(editor.getActiveDocument(), outline.getHeadings(), itemHeading(item), 'demote')),
    register('markda.moveHeadingUp', (item: { heading?: Heading } | Heading) => moveHeadingSection(editor.getActiveDocument(), outline.getHeadings(), itemHeading(item), -1)),
    register('markda.moveHeadingDown', (item: { heading?: Heading } | Heading) => moveHeadingSection(editor.getActiveDocument(), outline.getHeadings(), itemHeading(item), 1)),
    register('markda.searchWorkspace', () => vscode.commands.executeCommand('workbench.action.findInFiles')),
    register('markda.quickOpen', () => vscode.commands.executeCommand('workbench.action.quickOpen')),
    register('markda.filterFiles', async () => files.setFilter(await vscode.window.showInputBox({ prompt: vscode.l10n.t('Filter Markdown files'), placeHolder: vscode.l10n.t('File or folder name') }) ?? '')),
    register('markda.clearFileFilter', () => files.setFilter('')),
    register('markda.auditImages', () => auditDocumentImages(editor.getActiveDocument())),
    register('markda.pinFile', (item: vscode.Uri | { uri?: vscode.Uri; resourceUri?: vscode.Uri }) => { const uri = itemUri(item); if (uri) files.togglePin(uri); }),
    register('markda.renameFile', (item: vscode.Uri | { uri?: vscode.Uri; resourceUri?: vscode.Uri }) => renameMarkdownFile(itemUri(item))),
    register('markda.deleteFile', (item: vscode.Uri | { uri?: vscode.Uri; resourceUri?: vscode.Uri }) => deleteMarkdownFile(itemUri(item), files)),
    register('markda.revealFile', (item: vscode.Uri | { uri?: vscode.Uri; resourceUri?: vscode.Uri }) => { const uri = itemUri(item); if (uri) void vscode.commands.executeCommand('revealFileInOS', uri); }),
    register('markda.showSearch', () => editor.sendCommand('showSearch')),
    register('markda.copyAsMarkdown', () => editor.sendCommand('copyAsMarkdown')),
    register('markda.pastePlainText', async () => editor.sendCommand('insertText', { text: await vscode.env.clipboard.readText() })),
    register('markda.insertTable', () => editor.sendCommand('insertTable')),
    register('markda.insertImage', () => editor.sendCommand('insertImage')),
    register('markda.insertMathBlock', () => editor.sendCommand('insertMathBlock')),
    register('markda.toggleBold', () => editor.sendCommand('toggleBold')),
    register('markda.toggleItalic', () => editor.sendCommand('toggleItalic')),
    register('markda.toggleInlineCode', () => editor.sendCommand('toggleInlineCode')),
    register('markda.insertLink', () => editor.sendCommand('insertLink')),
    register('markda.toggleBulletList', () => editor.sendCommand('toggleBulletList')),
    register('markda.toggleOrderedList', () => editor.sendCommand('toggleOrderedList')),
    register('markda.toggleTaskList', () => editor.sendCommand('toggleTaskList')),
    register('markda.toggleBlockquote', () => editor.sendCommand('toggleBlockquote')),
    register('markda.toggleStrikethrough', () => editor.sendCommand('toggleStrikethrough')),
    register('markda.insertCodeBlock', () => editor.sendCommand('insertCodeBlock')),
    register('markda.clearFormatting', () => editor.sendCommand('clearFormatting')),
    register('markda.focusHeading', (heading: Heading) => editor.sendCommand('focusHeading', heading)),
    register('markda.showStatistics', () => showStatistics(editor.getActiveDocument())),
    register('markda.exportHtml', async () => exportActive(editor, await getExporter(), true)),
    register('markda.exportHtmlBare', async () => exportActive(editor, await getExporter(), false)),
    register('markda.exportPdf', async () => {
      const document = editor.getActiveDocument();
      if (document) await (await getExporter()).exportPdf(document);
    }),
    register('markda.exportImage', async () => {
      const document = editor.getActiveDocument();
      if (document) await (await getExporter()).exportImage(document);
    }),
    register('markda.exportExternal', async () => {
      const document = editor.getActiveDocument();
      if (document) await (await getExporter()).exportExternal(document);
    }),
    register('markda.exportWithPrevious', async () => {
      const document = editor.getActiveDocument();
      if (document) await (await getExporter()).exportPrevious(document);
    }),
    register('markda.openThemeFolder', () => openThemeFolder(context)),
    register('markda.chooseTheme', () => chooseTheme(context)),
    register('markda.applyPreset', () => applyWritingPreset(editor.getActiveDocument()?.uri)),
  );
}

export function deactivate(): void {}

function register(command: string, callback: (...args: any[]) => unknown): vscode.Disposable {
  return vscode.commands.registerCommand(command, callback);
}

async function openWithMarkda(uri?: vscode.Uri): Promise<void> {
  const resource = uri ?? vscode.window.activeTextEditor?.document.uri ?? await pickMarkdownFile();
  if (resource) {
    await vscode.commands.executeCommand('vscode.openWith', resource, markdaViewType);
  }
}

async function reopenWithAnotherEditor(document?: vscode.TextDocument): Promise<void> {
  if (!document) {
    void vscode.window.showWarningMessage(vscode.l10n.t('markda: No active markda document.'));
    return;
  }

  const selected = await vscode.window.showQuickPick([
    {
      label: vscode.l10n.t('VS Code Text Editor'),
      description: vscode.l10n.t('Open this file once with the default text editor'),
      action: 'text',
    },
    {
      label: vscode.l10n.t('Choose Another Editor...'),
      description: vscode.l10n.t('Select from all editors available for this file'),
      action: 'picker',
    },
    {
      label: vscode.l10n.t('Configure File Associations...'),
      description: vscode.l10n.t('Choose which file types open with markda by default'),
      action: 'configure',
    },
  ], {
    placeHolder: vscode.l10n.t('Reopen with another editor'),
  });

  if (selected?.action === 'text') {
    await vscode.commands.executeCommand('vscode.openWith', document.uri, defaultTextEditorViewType);
  } else if (selected?.action === 'picker') {
    await vscode.commands.executeCommand('workbench.action.reopenWithEditor');
  } else if (selected?.action === 'configure') {
    await configureFileAssociations();
  }
}

interface AssociationQuickPickItem extends vscode.QuickPickItem {
  readonly pattern: string;
}

interface ConfigurationTargetQuickPickItem extends vscode.QuickPickItem {
  readonly target: vscode.ConfigurationTarget;
}

async function configureFileAssociations(): Promise<void> {
  const configuration = vscode.workspace.getConfiguration('workbench');
  const effective = configuration.get<Record<string, string>>('editorAssociations', {});
  const items: AssociationQuickPickItem[] = supportedFileTypes.map(({ pattern, description }) => ({
    label: pattern,
    description,
    pattern,
    picked: opensWithMarkda(effective, pattern),
  }));
  const selected = await vscode.window.showQuickPick(items, {
    canPickMany: true,
    placeHolder: vscode.l10n.t('Select file types to open with markda by default'),
    title: vscode.l10n.t('markda File Associations'),
  });
  if (!selected) return;

  let target = vscode.ConfigurationTarget.Global;
  if (vscode.workspace.workspaceFolders?.length) {
    const targetItem = await vscode.window.showQuickPick<ConfigurationTargetQuickPickItem>([
      {
        label: vscode.l10n.t('User'),
        description: vscode.l10n.t('Use these associations in every workspace'),
        target: vscode.ConfigurationTarget.Global,
      },
      {
        label: vscode.l10n.t('Workspace'),
        description: vscode.l10n.t('Use these associations only in this workspace'),
        target: vscode.ConfigurationTarget.Workspace,
      },
    ], {
      placeHolder: vscode.l10n.t('Where should these file associations be saved?'),
    });
    if (!targetItem) return;
    target = targetItem.target;
  }

  const inspected = configuration.inspect<Record<string, string>>('editorAssociations');
  const scoped = target === vscode.ConfigurationTarget.Workspace
    ? inspected?.workspaceValue ?? {}
    : inspected?.globalValue ?? {};
  const selectedPatterns = new Set(selected.map((item) => item.pattern));
  await configuration.update(
    'editorAssociations',
    applyMarkdaAssociations(scoped, selectedPatterns),
    target,
  );

  const openSettings = vscode.l10n.t('Open Settings');
  const action = await vscode.window.showInformationMessage(
    vscode.l10n.t('markda file associations were saved in VS Code settings.'),
    openSettings,
  );
  if (action === openSettings) {
    await vscode.commands.executeCommand('workbench.action.openSettings', '@id:workbench.editorAssociations');
  }
}

async function pickMarkdownFile(): Promise<vscode.Uri | undefined> {
  return (await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { Markdown: ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdwn', 'txt'] },
  }))?.[0];
}

async function createMarkdownFile(): Promise<void> {
  const target = await vscode.window.showSaveDialog({ filters: { Markdown: ['md', 'markdown'] }, saveLabel: vscode.l10n.t('Create') });
  if (!target) return;
  await vscode.workspace.fs.writeFile(target, new Uint8Array());
  await openWithMarkda(target);
}

async function duplicateDocument(document?: vscode.TextDocument): Promise<void> {
  if (!document) return;
  const parsed = path.parse(document.uri.fsPath);
  const target = await vscode.window.showSaveDialog({
    defaultUri: document.uri.with({ path: path.join(parsed.dir, `${parsed.name}-copy${parsed.ext || '.md'}`) }),
    filters: { Markdown: ['md', 'markdown', 'txt'] },
    saveLabel: vscode.l10n.t('Duplicate'),
  });
  if (!target) return;
  await vscode.workspace.fs.writeFile(target, Buffer.from(document.getText(), 'utf8'));
  await openWithMarkda(target);
}

function itemUri(item: vscode.Uri | { uri?: vscode.Uri; resourceUri?: vscode.Uri } | undefined): vscode.Uri | undefined {
  if (!item) return undefined;
  if (item instanceof vscode.Uri) return item;
  return item.uri ?? item.resourceUri;
}

function itemHeading(item: { heading?: Heading } | Heading | undefined): Heading | undefined {
  if (!item) return undefined;
  return 'level' in item ? item as Heading : item.heading;
}

async function renameMarkdownFile(uri?: vscode.Uri): Promise<void> {
  if (!uri) return;
  const nextName = await vscode.window.showInputBox({
    prompt: vscode.l10n.t('Rename Markdown file'),
    value: path.basename(uri.fsPath),
    valueSelection: [0, path.basename(uri.fsPath, path.extname(uri.fsPath)).length],
  });
  if (!nextName || nextName === path.basename(uri.fsPath) || /[\\/:*?"<>|]/u.test(nextName)) return;
  const edit = new vscode.WorkspaceEdit();
  edit.renameFile(uri, vscode.Uri.file(path.join(path.dirname(uri.fsPath), nextName)), { overwrite: false });
  await vscode.workspace.applyEdit(edit);
}

async function deleteMarkdownFile(uri: vscode.Uri | undefined, files: FileProvider): Promise<void> {
  if (!uri) return;
  const remove = vscode.l10n.t('Move to Trash');
  const picked = await vscode.window.showWarningMessage(
    vscode.l10n.t('Move {0} to trash?', path.basename(uri.fsPath)), { modal: true }, remove,
  );
  if (picked === remove) {
    await vscode.workspace.fs.delete(uri, { useTrash: true });
    files.deleteFiles([uri]);
  }
}

async function auditDocumentImages(document?: vscode.TextDocument): Promise<void> {
  if (!document) return;
  const folder = path.dirname(document.uri.fsPath);
  // The audit parses Markdown; load it with the link bundle so the parser stays
  // out of the activation bundle.
  const { localImageSources, namesMentioned } = await import('./workspaceLinks.js');
  const localSources = localImageSources(document.getText());
  const missing: string[] = [];
  for (const source of localSources) {
    try { await vscode.workspace.fs.stat(vscode.Uri.file(path.resolve(folder, source))); }
    catch { missing.push(source); }
  }
  const config = vscode.workspace.getConfiguration('markda', document.uri);
  const assetSetting = config.get<string>('image.folder', '${currentFileNameWithoutExt}.assets')
    .replaceAll('${currentFileNameWithoutExt}', path.parse(document.uri.fsPath).name);
  const assetFolder = path.resolve(folder, assetSetting || '.');
  let unused: vscode.Uri[] = [];
  try {
    const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.file(assetFolder));
    const used = new Set(localSources.map((source) => path.resolve(folder, source).toLocaleLowerCase()));
    unused = entries
      .filter(([name, type]) => type === vscode.FileType.File && /\.(?:png|jpe?g|gif|svg|webp)$/iu.test(name))
      .map(([name]) => vscode.Uri.file(path.join(assetFolder, name)))
      .filter((uri) => !used.has(uri.fsPath.toLocaleLowerCase()));
  } catch { /* An asset folder is optional. */ }
  // Other documents may share this asset folder. Keep any file whose name
  // appears in one of them, and offer nothing when they cannot all be read.
  if (unused.length) {
    const others = await otherDocumentTexts(document);
    if (others === undefined) unused = [];
    else {
      // The current document counts too: it can name an image in ways the
      // parser does not report, such as srcset, a plain link or a CSS url().
      const mentioned = namesMentioned(unused.map((uri) => path.basename(uri.fsPath)), [document.getText(), ...others]);
      unused = unused.filter((uri) => !mentioned.has(path.basename(uri.fsPath)));
    }
  }
  const summary = vscode.l10n.t('{0} missing image references · {1} unused asset files', missing.length, unused.length);
  const review = unused.length ? vscode.l10n.t('Review Unused') : undefined;
  const selected = await vscode.window.showInformationMessage(summary, ...(review ? [review] : []));
  if (selected !== review || !review) return;
  const picked = await vscode.window.showQuickPick(unused.map((uri) => ({
    label: path.basename(uri.fsPath), description: path.dirname(uri.fsPath), uri, picked: true,
  })), { canPickMany: true, placeHolder: vscode.l10n.t('Select unused image files to move to trash') });
  if (!picked?.length) return;
  for (const item of picked) await vscode.workspace.fs.delete(item.uri, { useTrash: true });
}

/** Reads the other Markdown documents that could use the same images, or returns undefined when any cannot be read. */
async function otherDocumentTexts(document: vscode.TextDocument): Promise<string[] | undefined> {
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
  const pattern = workspaceFolder
    ? new vscode.RelativePattern(workspaceFolder, '**/*.{md,markdown,mdown,mkd,mkdn,mdwn,txt}')
    : new vscode.RelativePattern(vscode.Uri.file(path.dirname(document.uri.fsPath)), '*.{md,markdown,mdown,mkd,mkdn,mdwn,txt}');
  try {
    const uris = await vscode.workspace.findFiles(pattern, '**/{node_modules,.git}/**', 5001);
    if (uris.length > 5000) return undefined;
    const texts: string[] = [];
    for (const uri of uris) {
      if (uri.toString() === document.uri.toString()) continue;
      const open = vscode.workspace.textDocuments.find((item) => item.uri.toString() === uri.toString());
      texts.push(open ? open.getText() : Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'));
    }
    return texts;
  } catch {
    return undefined;
  }
}

async function editHeading(
  document: vscode.TextDocument | undefined,
  snapshot: readonly Heading[],
  target: Heading | undefined,
  operation: HeadingOperation,
): Promise<void> {
  if (!document || !target) return;
  const version = document.version;
  const heading = locateHeading(analyzeDocument(document.getText()).headings, snapshot, target);
  if (!heading) {
    void vscode.window.showWarningMessage(vscode.l10n.t('markda: The heading changed. Try again from the updated outline.'));
    return;
  }
  let value: string | undefined;
  if (operation === 'rename') {
    value = await vscode.window.showInputBox({ prompt: vscode.l10n.t('Rename heading'), value: heading.text });
    if (value === undefined || !value.trim()) return;
  }
  // The input box is asynchronous; re-resolve the heading if the document
  // changed meanwhile so the edit never lands on a different line.
  const current = document.version === version
    ? heading
    : locateHeading(analyzeDocument(document.getText()).headings, snapshot, target);
  if (!current) return;
  const text = document.getText();
  const change = headingEdit(text, current, operation, value);
  if (!change) return;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(document.positionAt(change.from), document.positionAt(change.to)), change.insert);
  await vscode.workspace.applyEdit(edit);
}

async function moveHeadingSection(
  document: vscode.TextDocument | undefined,
  snapshot: readonly Heading[],
  target: Heading | undefined,
  direction: -1 | 1,
): Promise<void> {
  if (!document || !target) return;
  const text = document.getText();
  // Outline offsets arrive asynchronously from the webview and count line
  // breaks as one character. Always recompute the sections from the document.
  const headings = analyzeDocument(text).headings;
  const heading = locateHeading(headings, snapshot, target);
  if (!heading) {
    void vscode.window.showWarningMessage(vscode.l10n.t('markda: The heading changed. Try again from the updated outline.'));
    return;
  }
  const change = moveHeadingSectionEdit(text, headings, headings.indexOf(heading), direction);
  if (!change) return;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(document.positionAt(change.from), document.positionAt(change.to)), change.insert);
  await vscode.workspace.applyEdit(edit);
}

async function chooseTheme(context: vscode.ExtensionContext): Promise<void> {
  const folder = vscode.Uri.joinPath(context.globalStorageUri, 'themes');
  await vscode.workspace.fs.createDirectory(folder);
  const custom = (await vscode.workspace.fs.readDirectory(folder))
    .filter(([name, type]) => type === vscode.FileType.File && name.endsWith('.css'))
    .map(([name]) => name.slice(0, -4));
  const selected = await vscode.window.showQuickPick([...new Set(['paper', 'midnight', ...custom])], {
    placeHolder: vscode.l10n.t('Choose a markda theme'),
  });
  if (!selected) return;
  const mode = await vscode.window.showQuickPick([
    { label: vscode.l10n.t('Light'), key: 'theme.light' },
    { label: vscode.l10n.t('Dark'), key: 'theme.dark' },
  ], { placeHolder: vscode.l10n.t('Use theme for') });
  if (mode) await vscode.workspace.getConfiguration('markda').update(mode.key, selected, vscode.ConfigurationTarget.Global);
}

async function applyWritingPreset(uri?: vscode.Uri): Promise<void> {
  const preset = await vscode.window.showQuickPick([
    { label: vscode.l10n.t('Typora-like'), description: vscode.l10n.t('Centered writing, automatic theme, full live features'), width: 860, focus: false, typewriter: false },
    { label: vscode.l10n.t('Distraction-free writing'), description: vscode.l10n.t('Narrow measure with typewriter behavior'), width: 720, focus: true, typewriter: true },
    { label: vscode.l10n.t('Technical document'), description: vscode.l10n.t('Wide measure for tables, code, math, and diagrams'), width: 1100, focus: false, typewriter: false },
    { label: vscode.l10n.t('Fill VS Code editor'), description: vscode.l10n.t('Use all available editor width'), width: 0, focus: false, typewriter: false },
  ], { placeHolder: vscode.l10n.t('Choose a writing preset') });
  if (!preset) return;
  const configuration = vscode.workspace.getConfiguration('markda', uri);
  // A window without a folder has no workspace settings to write to.
  const target = vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  await Promise.all([
    configuration.update('editor.contentWidth', preset.width, target),
    configuration.update('editor.typewriterKeepCentered', preset.typewriter, target),
    configuration.update('markdown.math', true, target),
    configuration.update('markdown.diagrams', true, target),
  ]);
}

async function showStatistics(document?: vscode.TextDocument): Promise<void> {
  if (!document) return;
  const stat = getStatistics(document.getText());
  await vscode.window.showInformationMessage(
    vscode.l10n.t('{0} words · {1} characters · {2} lines · {3} min read', stat.words, stat.characters, stat.lines, stat.readingMinutes),
    { modal: false },
  );
}

async function exportActive(editor: MarkdaEditorProvider, exporter: ExportService, styled: boolean): Promise<void> {
  const document = editor.getActiveDocument();
  if (!document) {
    void vscode.window.showWarningMessage(vscode.l10n.t('markda: No active markda document.'));
    return;
  }
  await exporter.exportHtml(document, styled);
}

async function openThemeFolder(context: vscode.ExtensionContext): Promise<void> {
  const themeFolder = vscode.Uri.joinPath(context.globalStorageUri, 'themes');
  await vscode.workspace.fs.createDirectory(themeFolder);
  await writeIfMissing(vscode.Uri.joinPath(themeFolder, 'README.md'), Buffer.from('# markda themes\n\nCreate `<theme-name>.css` here, then set `markda.theme.light` or `markda.theme.dark` to the file name without `.css`.\n', 'utf8'));
  await writeIfMissing(vscode.Uri.joinPath(themeFolder, 'custom-example.css'), Buffer.from('/* Example: uncomment and customize. */\n/* .cm-content { font-family: Georgia, serif; } */\n', 'utf8'));
  await vscode.commands.executeCommand('revealFileInOS', themeFolder);
}

async function writeIfMissing(uri: vscode.Uri, value: Uint8Array): Promise<void> {
  try { await vscode.workspace.fs.stat(uri); }
  catch { await vscode.workspace.fs.writeFile(uri, value); }
}

function reportLinkError(error: unknown): void {
  void vscode.window.showWarningMessage(error instanceof Error ? error.message : String(error));
}

async function createFromTemplate(): Promise<void> {
  const templates = getDocumentTemplates(vscode.workspace.getConfiguration('markda').get('templates', []));
  const selected = await vscode.window.showQuickPick(templates.map((template) => ({ label: vscode.l10n.t(template.name), description: vscode.l10n.t(template.description), template })), {
    placeHolder: vscode.l10n.t('Choose a document template'),
  });
  if (!selected) return;
  const title = await vscode.window.showInputBox({ prompt: vscode.l10n.t('Document title'), value: selected.label, validateInput: (value) => !value.trim() || /[\r\n]/u.test(value) ? vscode.l10n.t('Enter a title on one line.') : undefined });
  if (title === undefined) return;
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: renderTemplate(selected.template.body, { title: title.trim(), date }) });
  await openWithMarkda(document.uri);
}

function watchMarkdownFiles(files: FileProvider): vscode.Disposable[] {
  if (typeof vscode.workspace.createFileSystemWatcher !== 'function') return [];
  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{md,markdown,mdown,mkd,mkdn,mdwn,txt}', false, true, false);
  return [
    watcher,
    watcher.onDidCreate((uri) => files.externalChange(uri)),
    watcher.onDidDelete((uri) => files.externalChange(uri)),
  ];
}
