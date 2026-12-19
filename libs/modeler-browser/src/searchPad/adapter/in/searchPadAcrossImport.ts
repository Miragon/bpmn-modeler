import { searchAcrossImport } from "@miragon/bpmn-modeler-types";

import { type HeldSearchPad, SearchPadInternals } from "./upstreamInternals/searchPadInternals";

interface Identified {
    readonly id: string;
}

interface SearchPad {
    isOpen(): boolean;
}

interface Canvas {
    getRootElements(): readonly Identified[];
}

interface ElementRegistry {
    get(id: string): object | undefined;
    getAll(): readonly Identified[];
}

/** The services of the diagram an import drew; one a diagram lacks is `undefined`. */
export interface SearchPadDiagram {
    readonly searchPad: SearchPad | undefined;
    readonly canvas: Canvas | undefined;
    readonly elementRegistry: ElementRegistry | undefined;
}

/**
 * An open search pad when an import of an outside change clears the diagram:
 * diagram-js keeps it open with results and an Escape restore that point into
 * the cleared diagram. It stays open, since closing it hands the next typed key
 * to a canvas shortcut; its results and restore are emptied at the clear and
 * found again in the re-imported diagram.
 */
export class SearchPadAcrossImport {
    private constructor(
        private readonly held: HeldSearchPad,
        private readonly hadFocus: boolean,
    ) {}

    /**
     * Empties an open pad's results and Escape restore; a closed pad is not read,
     * so a changed shape stays quiet.
     * @throws {Error} When the installed SearchPad's shape differs.
     */
    static holdOpen(searchPad: SearchPad | undefined): SearchPadAcrossImport | undefined {
        if (!searchPad?.isOpen()) {
            return undefined;
        }
        const pad = new SearchPadInternals(searchPad);
        const hadFocus = pad.hasFocus();
        return new SearchPadAcrossImport(pad.takeHeld(), hadFocus);
    }

    /**
     * Runs the query again on the re-imported diagram and puts back what still
     * exists; a viewer that detaches its diagram for the import took the focus.
     */
    refreshOn({ searchPad, canvas, elementRegistry }: SearchPadDiagram): void {
        if (!searchPad?.isOpen() || !canvas || !elementRegistry) {
            return;
        }
        const pad = new SearchPadInternals(searchPad);
        const held = this.held;
        const after = searchAcrossImport(held, {
            resultIds: pad.search(held.query),
            rootIds: canvas.getRootElements().map((root) => root.id),
            elementIds: new Set(elementRegistry.getAll().map((element) => element.id)),
        });
        if (after.preselectId !== undefined) {
            pad.preselect(after.preselectId);
        }
        pad.restoreTo({
            root: after.rootId === undefined ? null : (elementRegistry.get(after.rootId) ?? null),
            selection: after.selectedIds.flatMap((id) => elementRegistry.get(id) ?? []),
            viewbox: after.restoresViewbox ? held.viewbox : null,
        });
        if (this.hadFocus) {
            pad.focus();
        }
    }
}
