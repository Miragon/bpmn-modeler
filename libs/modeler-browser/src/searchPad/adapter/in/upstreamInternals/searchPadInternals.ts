/**
 * Typed adapter around diagram-js 15.30 SearchPad internals: the pad keeps its
 * results (`_results`), the query's input (`_searchInput`) and what Escape
 * restores (`_cachedRootElement`, `_cachedSelection`, `_cachedViewbox`) as
 * element objects, and offers no public way to read or refresh them. A shape
 * change throws a located error here, and the upstream-shape test pins the
 * installed shape.
 */

import type { HeldSearch } from "@miragon/bpmn-modeler-types";

interface Identified {
    readonly id: string;
}

interface SearchResult {
    readonly node: unknown;
}

interface SearchPadShape {
    _searchInput: HTMLInputElement;
    _results: Record<string, SearchResult>;
    _cachedRootElement: Identified | null;
    _cachedSelection: Identified[] | null;
    _cachedViewbox: unknown;
    _search(query: string): void;
    _clearResults(): void;
    _getCurrentResult(): unknown;
    _scrollToNode(node: unknown): void;
    _preselect(node: unknown): void;
}

/** What the open pad held, by id; the viewbox goes back as it was read. */
export interface HeldSearchPad extends HeldSearch {
    readonly viewbox: unknown;
}

/** What Escape restores, as live elements of the re-imported diagram. */
export interface SearchPadRestore {
    readonly root: object | null;
    readonly selection: readonly object[];
    readonly viewbox: unknown;
}

const METHODS = [
    "_search",
    "_clearResults",
    "_getCurrentResult",
    "_scrollToNode",
    "_preselect",
] as const;

function shapeChanged(expected: string): Error {
    return new Error(
        `diagram-js SearchPad internal shape changed: expected ${expected}. ` +
            "Update modeler-browser's searchPadInternals.ts and its shape test.",
    );
}

/** @throws {Error} When the installed SearchPad's shape differs. */
function asSearchPad(searchPad: unknown): SearchPadShape {
    const pad = (searchPad ?? {}) as Partial<Record<string, unknown>>;
    for (const method of METHODS) {
        if (typeof pad[method] !== "function") {
            throw shapeChanged(`\`searchPad.${method}\` to be a function`);
        }
    }
    if (!(pad._searchInput instanceof HTMLInputElement)) {
        throw shapeChanged("`searchPad._searchInput` to be an HTMLInputElement");
    }
    if (typeof pad._results !== "object" || pad._results === null) {
        throw shapeChanged("`searchPad._results` to be an object");
    }
    return pad as unknown as SearchPadShape;
}

/** The diagram-js search pad, read and refreshed by element id. */
export class SearchPadInternals {
    private readonly pad: SearchPadShape;

    /** @throws {Error} When the installed SearchPad's shape differs. */
    constructor(searchPad: unknown) {
        this.pad = asSearchPad(searchPad);
    }

    /**
     * Reads what the pad holds, then empties its results and what Escape
     * restores; the pad stays open with its query and the focus.
     */
    takeHeld(): HeldSearchPad {
        const pad = this.pad;
        const current = pad._getCurrentResult();
        const preselectedId = Object.keys(pad._results).find(
            (id) => pad._results[id].node === current,
        );
        const held: HeldSearchPad = {
            query: pad._searchInput.value,
            ...(preselectedId === undefined ? {} : { preselectedId }),
            ...(pad._cachedRootElement ? { rootId: pad._cachedRootElement.id } : {}),
            selectedIds: (pad._cachedSelection ?? []).map((element) => element.id),
            viewbox: pad._cachedViewbox,
        };
        pad._cachedRootElement = null;
        pad._cachedSelection = null;
        pad._cachedViewbox = null;
        pad._clearResults();
        return held;
    }

    /** Runs the query as a key would, which preselects the first result; returns the results' ids in order. */
    search(query: string): readonly string[] {
        this.pad._search(query);
        return Object.keys(this.pad._results);
    }

    preselect(id: string): void {
        const node = this.pad._results[id]?.node;
        if (node) {
            this.pad._scrollToNode(node);
            this.pad._preselect(node);
        }
    }

    hasFocus(): boolean {
        return document.activeElement === this.pad._searchInput;
    }

    focus(): void {
        this.pad._searchInput.focus();
    }

    restoreTo({ root, selection, viewbox }: SearchPadRestore): void {
        this.pad._cachedRootElement = root as Identified | null;
        this.pad._cachedSelection = [...selection] as Identified[];
        this.pad._cachedViewbox = viewbox;
    }
}
