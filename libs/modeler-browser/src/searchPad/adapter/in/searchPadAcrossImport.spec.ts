import EventBus from "diagram-js/lib/core/EventBus";
import SearchPad from "diagram-js/lib/features/search-pad/SearchPad";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SearchPadAcrossImport, type SearchPadDiagram } from "./searchPadAcrossImport";

interface Element {
    readonly id: string;
    readonly name?: string;
}

const VIEWBOX = { x: 10, y: 20, width: 800, height: 500, scale: 1 };

/** A drawn diagram: diagram-js's real SearchPad on a stand-in canvas, selection and registry. */
class Diagram {
    readonly container = document.createElement("div");
    readonly selection = { get: vi.fn((): Element[] => []), select: vi.fn() };
    readonly canvas = {
        getContainer: () => this.container,
        getRootElement: () => this.roots[0],
        getRootElements: () => this.roots,
        setRootElement: vi.fn(),
        viewbox: vi.fn(() => VIEWBOX),
        scrollToElement: vi.fn(),
        restoreFocus: vi.fn(),
    };
    readonly searchPad: SearchPad;
    private roots: Element[] = [];
    private elements: Element[] = [];

    constructor() {
        document.body.append(this.container);
        this.searchPad = new SearchPad(
            this.canvas as never,
            new EventBus(),
            this.selection as never,
            (text: string) => text,
        );
        this.searchPad.registerProvider({
            find: (pattern: string) =>
                this.elements
                    .filter((element) => element.name?.includes(pattern))
                    .map((element) => ({
                        element,
                        primaryTokens: [{ matched: element.name }],
                        secondaryTokens: [{ normal: element.id }],
                    })),
        } as never);
    }

    /** Draws fresh element objects, as an import does. */
    draw(rootIds: readonly string[], elements: readonly Element[]): void {
        this.roots = rootIds.map((id) => ({ id }));
        this.elements = elements.map((element) => ({ ...element }));
    }

    element(id: string): Element | undefined {
        return [...this.roots, ...this.elements].find((element) => element.id === id);
    }

    services(): SearchPadDiagram {
        return {
            searchPad: this.searchPad,
            canvas: this.canvas,
            elementRegistry: {
                get: (id) => this.element(id),
                getAll: () => [...this.roots, ...this.elements],
            },
        };
    }

    search(query: string): void {
        this.searchPad.open();
        const input = this.input();
        input.value = query;
        input.dispatchEvent(new KeyboardEvent("keyup", { key: query.slice(-1), bubbles: true }));
    }

    input(): HTMLInputElement {
        return this.container.querySelector<HTMLInputElement>(".djs-search-input input")!;
    }

    resultIds(): (string | null)[] {
        return [...this.container.querySelectorAll(".djs-search-result")].map((node) =>
            node.getAttribute("data-result-id"),
        );
    }

    currentResultId(): string | null | undefined {
        return this.container
            .querySelector(".djs-search-result-selected")
            ?.getAttribute("data-result-id");
    }

    arrowDown(): void {
        this.input().dispatchEvent(new KeyboardEvent("keyup", { key: "ArrowDown", bubbles: true }));
    }
}

const ELEMENTS: readonly Element[] = [
    { id: "Decision_1", name: "Choose carrier" },
    { id: "Decision_2", name: "Choose surcharge" },
    { id: "Input_1", name: "Country" },
];

function drawnDiagram(): Diagram {
    const diagram = new Diagram();
    diagram.draw(["Definitions_1"], ELEMENTS);
    return diagram;
}

afterEach(() => {
    document.body.replaceChildren();
});

describe("SearchPadAcrossImport (diagram-js SearchPad)", () => {
    it("holds nothing of a closed pad", () => {
        expect(SearchPadAcrossImport.holdOpen(drawnDiagram().searchPad)).toBeUndefined();
        expect(SearchPadAcrossImport.holdOpen(undefined)).toBeUndefined();
    });

    it("empties an open pad's results and Escape restore, and keeps it open", () => {
        const diagram = drawnDiagram();
        diagram.selection.get.mockReturnValue([diagram.element("Input_1")!]);
        diagram.search("Choose");
        expect(diagram.resultIds()).toEqual(["Decision_1", "Decision_2"]);

        SearchPadAcrossImport.holdOpen(diagram.searchPad);

        expect({ open: diagram.searchPad.isOpen(), results: diagram.resultIds() }).toEqual({
            open: true,
            results: [],
        });
        diagram.selection.select.mockClear();
        diagram.canvas.viewbox.mockClear();
        diagram.searchPad.close();
        expect(diagram.canvas.setRootElement).not.toHaveBeenCalled();
        expect(diagram.selection.select).not.toHaveBeenCalled();
        expect(diagram.canvas.viewbox).not.toHaveBeenCalled();
    });

    it("searches the re-imported diagram, keeps the arrowed-to result and restores onto live elements", () => {
        const diagram = drawnDiagram();
        diagram.selection.get.mockReturnValue([diagram.element("Input_1")!]);
        diagram.search("Choose");
        diagram.arrowDown();
        const held = SearchPadAcrossImport.holdOpen(diagram.searchPad)!;
        diagram.draw(["Definitions_1"], [...ELEMENTS, { id: "Decision_3", name: "Choose rate" }]);

        held.refreshOn(diagram.services());

        expect({ results: diagram.resultIds(), current: diagram.currentResultId() }).toEqual({
            results: ["Decision_1", "Decision_2", "Decision_3"],
            current: "Decision_2",
        });
        diagram.searchPad.close();
        expect(diagram.canvas.setRootElement).toHaveBeenCalledWith(
            diagram.element("Definitions_1"),
        );
        expect(diagram.selection.select).toHaveBeenLastCalledWith([diagram.element("Input_1")]);
        expect(diagram.canvas.viewbox).toHaveBeenLastCalledWith(VIEWBOX);
    });

    it("drops what the import removed and leaves the view when the plane is gone", () => {
        const diagram = drawnDiagram();
        diagram.selection.get.mockReturnValue([diagram.element("Input_1")!]);
        diagram.search("Choose");
        diagram.arrowDown();
        const held = SearchPadAcrossImport.holdOpen(diagram.searchPad)!;
        diagram.draw(["Definitions_2"], [ELEMENTS[0]]);

        held.refreshOn(diagram.services());

        expect({ results: diagram.resultIds(), current: diagram.currentResultId() }).toEqual({
            results: ["Decision_1"],
            current: "Decision_1",
        });
        diagram.canvas.viewbox.mockClear();
        diagram.searchPad.close();
        expect(diagram.canvas.setRootElement).toHaveBeenCalledWith(
            diagram.element("Definitions_2"),
        );
        expect(diagram.selection.select).toHaveBeenLastCalledWith([]);
        expect(diagram.canvas.viewbox).not.toHaveBeenCalled();
    });

    it("gives the focus back to the query it had before the import", () => {
        const diagram = drawnDiagram();
        diagram.search("Choose");
        diagram.input().focus();
        const held = SearchPadAcrossImport.holdOpen(diagram.searchPad)!;
        diagram.input().blur();

        held.refreshOn(diagram.services());

        expect(document.activeElement).toBe(diagram.input());
    });

    it("leaves the focus where it was when the query did not have it", () => {
        const diagram = drawnDiagram();
        diagram.search("Choose");
        diagram.input().blur();
        const held = SearchPadAcrossImport.holdOpen(diagram.searchPad)!;

        held.refreshOn(diagram.services());

        expect(document.activeElement).toBe(document.body);
    });

    it("preselects nothing when the query matches nothing in the re-imported diagram", () => {
        const diagram = drawnDiagram();
        diagram.search("Nothing");
        const held = SearchPadAcrossImport.holdOpen(diagram.searchPad)!;

        held.refreshOn(diagram.services());

        expect({ results: diagram.resultIds(), current: diagram.currentResultId() }).toEqual({
            results: [],
            current: undefined,
        });
    });

    it("restores nothing that an earlier hold already emptied", () => {
        const diagram = drawnDiagram();
        diagram.search("Choose");
        SearchPadAcrossImport.holdOpen(diagram.searchPad);
        const held = SearchPadAcrossImport.holdOpen(diagram.searchPad)!;
        diagram.draw([], ELEMENTS);

        held.refreshOn(diagram.services());

        diagram.selection.select.mockClear();
        diagram.canvas.viewbox.mockClear();
        diagram.searchPad.close();
        expect(diagram.canvas.setRootElement).not.toHaveBeenCalled();
        expect(diagram.selection.select).toHaveBeenCalledWith([]);
        expect(diagram.canvas.viewbox).not.toHaveBeenCalled();
    });

    it("refreshes nothing once the pad closed or the diagram lacks a service", () => {
        const diagram = drawnDiagram();
        diagram.search("Choose");
        const held = SearchPadAcrossImport.holdOpen(diagram.searchPad)!;

        held.refreshOn({ ...diagram.services(), canvas: undefined });
        expect(diagram.resultIds()).toEqual([]);
        diagram.searchPad.close();
        held.refreshOn(diagram.services());
        expect(diagram.resultIds()).toEqual([]);
    });

    const SEARCH_PAD_METHODS = Object.fromEntries(
        ["_search", "_clearResults", "_getCurrentResult", "_scrollToNode", "_preselect"].map(
            (name) => [name, () => undefined],
        ),
    );

    it.each([
        ["no methods", {}],
        ["no input", { ...SEARCH_PAD_METHODS }],
        [
            "no results",
            {
                ...SEARCH_PAD_METHODS,
                _searchInput: document.createElement("input"),
                _results: null,
            },
        ],
    ])("throws when the shape is unexpected (%s)", (_label, shape) => {
        const openPad = { ...shape, isOpen: () => true };
        expect(() => SearchPadAcrossImport.holdOpen(openPad)).toThrow(/diagram-js SearchPad/);
    });
});
