export const markdaViewType = 'markda.editor';
export const defaultTextEditorViewType = 'default';

export interface SupportedFileType {
  readonly extension: string;
  readonly pattern: string;
  readonly description: string;
  /** Whether package.json makes Markda the default editor for this pattern. */
  readonly markdaByDefault: boolean;
}

export const supportedFileTypes: readonly SupportedFileType[] = [
  { extension: 'md', pattern: '*.md', description: 'Markdown (.md)', markdaByDefault: true },
  { extension: 'markdown', pattern: '*.markdown', description: 'Markdown (.markdown)', markdaByDefault: true },
  { extension: 'mdown', pattern: '*.mdown', description: 'Markdown (.mdown)', markdaByDefault: true },
  { extension: 'mkd', pattern: '*.mkd', description: 'Markdown (.mkd)', markdaByDefault: true },
  { extension: 'mkdn', pattern: '*.mkdn', description: 'Markdown (.mkdn)', markdaByDefault: true },
  { extension: 'mdwn', pattern: '*.mdwn', description: 'Markdown (.mdwn)', markdaByDefault: true },
  // Plain text such as logs is not Markdown, so Markda only opens .txt files
  // when the user asks (title button, Explorer menu, or a file association).
  { extension: 'txt', pattern: '*.txt', description: 'Plain text (.txt)', markdaByDefault: false },
];

export type EditorAssociations = Readonly<Record<string, string>>;

/**
 * Markda is a default-priority custom editor for Markdown patterns, so a
 * missing explicit association means that VS Code will also choose Markda.
 * Other patterns (.txt) open with Markda only through an explicit association.
 */
export function opensWithMarkda(associations: EditorAssociations, pattern: string): boolean {
  const editor = associations[pattern];
  if (editor === undefined) return supportedFileTypes.find((type) => type.pattern === pattern)?.markdaByDefault ?? false;
  return editor === markdaViewType;
}

/**
 * Apply the user's Markda selections without replacing associations that point
 * at another installed custom editor.
 */
export function applyMarkdaAssociations(
  associations: EditorAssociations,
  selectedPatterns: ReadonlySet<string>,
): Record<string, string> {
  const updated = { ...associations };
  for (const { pattern } of supportedFileTypes) {
    const current = updated[pattern];
    if (selectedPatterns.has(pattern)) {
      updated[pattern] = markdaViewType;
    } else if (current === undefined || current === markdaViewType || current === defaultTextEditorViewType) {
      updated[pattern] = defaultTextEditorViewType;
    }
  }
  return updated;
}
