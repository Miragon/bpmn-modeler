// With `cssCodeSplit: false` Vite joins the CSS of every chunk in chunk-graph order, so a
// new entry could reorder the editor sheet. This build-only plugin empties every sheet
// a script imports and lets the root entry import them all, in the order listed here.
import { dirname, relative, sep } from "node:path";

// Relative to the root entry; the order is the editor sheet's.
export const EDITOR_SHEET_ORDER = [
    "../../../libs/append-menu/src/append-menu.css",
    "../../../libs/element-ids/src/elementIds.css",
    "../../../libs/definition-search/src/definitionSearch.css",
    "../../../libs/properties-panel/src/properties-panel.css",
    "./styles/default.css",
    "./styles/diff.css",
    "../../../libs/modeler-browser/src/canvasOverlays.css",
    "./styles/themes.css",
    "../../../libs/element-template-chooser/src/chooser.css",
    "../../../libs/inline-scripting/src/inlineScripting.css",
    "bpmn-js-bpmnlint/dist/assets/css/bpmn-js-bpmnlint.css",
    "./bpmnlint/adapter/in/bpmnlint.css",
];

const SHEET_LIST_MODULE = "\0editor-sheet-order";
const EMPTIED_SHEET = "\0editor-sheet-order:emptied";
const STYLE_SHEET = /\.css$/;
const SCRIPT = /\.[cm]?[jt]sx?$/;

export function isScriptStyleImport(source, importer) {
    return importer !== undefined && STYLE_SHEET.test(source) && SCRIPT.test(importer);
}

export function editorSheetModule(sheets) {
    return sheets.map((sheet) => `import ${JSON.stringify(sheet)};`).join("\n");
}

export function sheetOrderFailures({ listedSheets, importedSheets }) {
    const listed = new Set(listedSheets);
    const unlisted = [...importedSheets]
        .filter(([sheet]) => !listed.has(sheet))
        .map(
            ([sheet, importer]) =>
                `${sheet} is imported by ${importer} but missing from EDITOR_SHEET_ORDER ` +
                `(scripts/editorSheetOrder.mjs); add it where it belongs in the editor sheet.`,
        );
    const unimported = listedSheets
        .filter((sheet) => !importedSheets.has(sheet))
        .map(
            (sheet) =>
                `${sheet} is listed in EDITOR_SHEET_ORDER (scripts/editorSheetOrder.mjs) ` +
                `but no script imports it any more; remove the row.`,
        );
    return [...unlisted, ...unimported];
}

const posixPath = (path) => path.split(sep).join("/");

export default function editorSheetOrder({ rootEntry, sheets = EDITOR_SHEET_ORDER }) {
    const rootDirectory = dirname(rootEntry);
    const shown = (id) => {
        const path = posixPath(relative(rootDirectory, id));
        return path.startsWith("..") ? path : `./${path}`;
    };
    let importedSheets = new Map();
    let rootEntryBuilt = false;

    return {
        name: "editor-sheet-order",
        apply: "build",
        enforce: "pre",
        buildStart() {
            importedSheets = new Map();
            rootEntryBuilt = false;
        },
        async resolveId(source, importer, options) {
            if (source === SHEET_LIST_MODULE) return SHEET_LIST_MODULE;
            if (importer === SHEET_LIST_MODULE) {
                return this.resolve(source, rootEntry, { ...options, skipSelf: true });
            }
            if (!isScriptStyleImport(source, importer)) return null;
            const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
            // Vite reports the unresolved import itself.
            if (!resolved) return null;
            // An alias plugin resolves the mapped path through this hook again, which
            // already recorded the real sheet and hands back the emptied one.
            const sheet = resolved.id !== EMPTIED_SHEET ? shown(resolved.id) : null;
            if (sheet && !importedSheets.has(sheet)) importedSheets.set(sheet, shown(importer));
            return EMPTIED_SHEET;
        },
        load(id) {
            if (id === EMPTIED_SHEET) return "";
            if (id === SHEET_LIST_MODULE) return editorSheetModule(sheets);
            return null;
        },
        transform(code, id) {
            if (posixPath(id) !== posixPath(rootEntry)) return null;
            rootEntryBuilt = true;
            return `import ${JSON.stringify(SHEET_LIST_MODULE)};\n${code}`;
        },
        async buildEnd(error) {
            if (error) return;
            if (!rootEntryBuilt) {
                this.error(
                    `the build never reached ${rootEntry}, so no entry carries the editor sheet.`,
                );
            }
            const listedSheets = [];
            const failures = [];
            for (const sheet of sheets) {
                const resolved = await this.resolve(sheet, rootEntry, { skipSelf: true });
                if (resolved) {
                    listedSheets.push(shown(resolved.id));
                } else {
                    failures.push(`${sheet} is listed in EDITOR_SHEET_ORDER but does not resolve.`);
                }
            }
            failures.push(...sheetOrderFailures({ listedSheets, importedSheets }));
            if (failures.length > 0) this.error(failures.join("\n"));
        },
    };
}
