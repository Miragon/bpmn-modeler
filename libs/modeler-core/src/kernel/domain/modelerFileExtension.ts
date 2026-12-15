export type ModelerFileExtension = ".bpmn" | ".dmn" | ".form" | ".json";

/** Whether a file name or path ends in the extension, in any case, as VS Code matches an editor's `filenamePattern`. */
export function hasFileExtension(fileName: string, extension: ModelerFileExtension): boolean {
    return fileName.toLowerCase().endsWith(extension);
}
