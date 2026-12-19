import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { createModeler } from "../../../composition/createModeler";
import { decisionXml } from "../../../diff/__fixtures__/diffXml";
import type { DmnModelerHandle } from "../../../modeler/port/publicApi";

interface Identified {
    readonly id: string;
}

function changed(xml: string, pattern: RegExp | string, replacement: string): string {
    const result = xml.replace(pattern, replacement);
    if (result === xml) {
        throw new Error(`The fixture no longer matches ${String(pattern)}`);
    }
    return result;
}

const DRD_XML = decisionXml();
const SURCHARGE_RENAMED_XML = changed(DRD_XML, 'name="Surcharge"', 'name="Choose surcharge"');
const COUNTRY_RENAMED_XML = changed(DRD_XML, 'name="Country"', 'name="Choose country"');
const WITHOUT_COUNTRY_XML = changed(
    changed(
        changed(
            changed(COUNTRY_RENAMED_XML, /\s*<inputData id="Input_1"[^>]*\/>/, ""),
            /\s*<informationRequirement id="IR_1">[\s\S]*?<\/informationRequirement>/,
            "",
        ),
        /\s*<dmndi:DMNShape id="Shape_Input"[\s\S]*?<\/dmndi:DMNShape>/,
        "",
    ),
    /\s*<dmndi:DMNEdge id="Edge_1"[\s\S]*?<\/dmndi:DMNEdge>/,
    "",
);

function searchInput(): HTMLInputElement {
    const input = document.querySelector<HTMLInputElement>(".djs-search-input input");
    if (!input) throw new Error("No search input");
    return input;
}

function searchPadIsOpen(): boolean {
    return document.querySelector(".djs-search-container")?.classList.contains("open") ?? false;
}

function resultIds(): string[] {
    return [...document.querySelectorAll(".djs-search-result")].map(
        (result) => result.getAttribute("data-result-id") ?? "",
    );
}

function currentResultId(): string | null {
    return (
        document.querySelector(".djs-search-result-selected")?.getAttribute("data-result-id") ??
        null
    );
}

class Session {
    readonly warnings: string[] = [];
    private readonly mounts: HTMLElement[] = [];
    modeler!: DmnModelerHandle;

    async open(): Promise<this> {
        const container = document.createElement("div");
        container.style.cssText = "position: relative; width: 800px; height: 500px;";
        const panelParent = document.createElement("div");
        document.body.append(container, panelParent);
        this.mounts.push(container, panelParent);
        this.modeler = await createModeler(container, {
            propertiesPanel: { parent: panelParent },
            onWarning: (message) => this.warnings.push(message),
        });
        await this.modeler.loadDiagram(DRD_XML);
        return this;
    }

    async search(query: string): Promise<void> {
        this.modeler.getService<{ trigger(action: string): void }>("editorActions").trigger("find");
        await userEvent.type(searchInput(), query);
    }

    select(id: string): void {
        const registry = this.modeler.getService<{ get(id: string): unknown }>("elementRegistry");
        this.modeler
            .getService<{ select(element: unknown): void }>("selection")
            .select(registry.get(id));
    }

    /** The selected ids; a removed element the selection still holds shows as `stale:<id>`. */
    selected(): string[] {
        const registry = this.modeler.getService<{ get(id: string): unknown }>("elementRegistry");
        return this.modeler
            .getService<{ get(): Identified[] }>("selection")
            .get()
            .map((element) =>
                registry.get(element.id) === element ? element.id : `stale:${element.id}`,
            );
    }

    destroy(): void {
        try {
            this.modeler.destroy();
        } finally {
            this.mounts.splice(0).forEach((mount) => mount.remove());
        }
    }
}

let session: Session | undefined;

async function openSession(): Promise<Session> {
    session = await new Session().open();
    return session;
}

afterEach(() => {
    session?.destroy();
    session = undefined;
});

describe("an open DRD search pad across loadDiagram (real dmn-js)", () => {
    it("searches the re-imported DRD and stays open with the query and the focus", async () => {
        const open = await openSession();
        await open.search("Choose");

        await open.modeler.loadDiagram(SURCHARGE_RENAMED_XML);

        expect({
            open: searchPadIsOpen(),
            focused: document.activeElement === searchInput(),
            query: searchInput().value,
            results: resultIds().sort(),
            current: currentResultId(),
            selected: open.selected(),
            warnings: open.warnings,
        }).toEqual({
            open: true,
            focused: true,
            query: "Choose",
            results: ["Decision_1", "Decision_2"],
            current: "Decision_1",
            selected: ["Decision_1"],
            warnings: [],
        });
    });

    it("keeps the result the user arrowed to, and Enter selects it in the re-imported DRD", async () => {
        const open = await openSession();
        await open.search("Choose");
        await open.modeler.loadDiagram(SURCHARGE_RENAMED_XML);
        await userEvent.keyboard("{ArrowDown}");
        expect(currentResultId()).toBe("Decision_2");

        await open.modeler.loadDiagram(
            COUNTRY_RENAMED_XML.replace('name="Surcharge"', 'name="Choose surcharge"'),
        );
        expect(currentResultId()).toBe("Decision_2");

        await userEvent.keyboard("{Enter}");
        expect({ open: searchPadIsOpen(), selected: open.selected() }).toEqual({
            open: false,
            selected: ["Decision_2"],
        });
    });

    it("closes on Escape to the selection from before the search, without the elements the change removed", async () => {
        const open = await openSession();
        open.select("Input_1");
        await open.search("Choose");

        await open.modeler.loadDiagram(COUNTRY_RENAMED_XML);
        await userEvent.keyboard("{Escape}");
        expect({ open: searchPadIsOpen(), selected: open.selected() }).toEqual({
            open: false,
            selected: ["Input_1"],
        });

        open.select("Input_1");
        await open.search("Choose");
        await open.modeler.loadDiagram(WITHOUT_COUNTRY_XML);
        expect(resultIds()).toEqual(["Decision_1"]);
        await userEvent.keyboard("{Escape}");
        expect({
            open: searchPadIsOpen(),
            selected: open.selected(),
            warnings: open.warnings,
        }).toEqual({
            open: false,
            selected: [],
            warnings: [],
        });
    });

    it("refreshes the pad at the next import after one that failed", async () => {
        const open = await openSession();
        await open.search("Choose");

        await expect(open.modeler.loadDiagram("<not-dmn")).rejects.toThrow();
        await open.modeler.loadDiagram(SURCHARGE_RENAMED_XML);

        expect({ open: searchPadIsOpen(), results: resultIds().sort() }).toEqual({
            open: true,
            results: ["Decision_1", "Decision_2"],
        });
        await userEvent.keyboard("{Escape}");
        expect(searchPadIsOpen()).toBe(false);
    });
});
