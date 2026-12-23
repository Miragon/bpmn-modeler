/** Sessions are keyed by the document, so a second editor of one replaces the first. */
export function replacedEditorNotice(fileName: string): string {
    return `${fileName} opens in one modeler editor at a time, so its earlier editor was closed.`;
}
