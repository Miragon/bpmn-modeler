import type { Plugin } from "vite";

export const EDITOR_SHEET_ORDER: readonly string[];

export function isScriptStyleImport(source: string, importer: string | undefined): boolean;

export function editorSheetModule(sheets: readonly string[]): string;

export interface SheetOrderInput {
    listedSheets: readonly string[];
    /** Each imported sheet mapped to the first script that imports it. */
    importedSheets: ReadonlyMap<string, string>;
}

export function sheetOrderFailures(input: SheetOrderInput): string[];

export interface EditorSheetOrderOptions {
    /** The entry whose chunk carries the editor sheet; list rows resolve against it. */
    rootEntry: string;
    sheets?: readonly string[];
}

export default function editorSheetOrder(options: EditorSheetOrderOptions): Plugin;
