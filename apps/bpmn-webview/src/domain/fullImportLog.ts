/** The host log line for an outside text the canvas could not be patched to. */
export function fullImportLogLine(reason: string): string {
    return `The document's text was imported in full: ${reason}`;
}
