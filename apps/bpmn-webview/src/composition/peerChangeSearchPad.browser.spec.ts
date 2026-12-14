import type Canvas from "diagram-js/lib/core/Canvas";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type Selection from "diagram-js/lib/features/selection/Selection";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { focusCanvasByClick, pressWithControl, requireElement } from "../testing/editorGestures";
import { peerRenames } from "../testing/peerChange";
import { settle } from "../testing/syncTiming";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

function searchPadIsOpen(): boolean {
    return document.querySelector(".djs-search-container")?.classList.contains("open") ?? false;
}

function searchResults(): string[] {
    return [...document.querySelectorAll(".djs-search-result")].map(
        (result) => result.textContent ?? "",
    );
}

function searchInput(): HTMLInputElement {
    return requireElement<HTMLInputElement>(".djs-search-input input");
}

function roundedViewbox(canvas: Canvas): { x: number; y: number; scale: number } {
    const { x, y, scale } = canvas.viewbox();
    return { x: Math.round(x), y: Math.round(y), scale };
}

describe("the search pad when a peer changes the document", () => {
    let webview: WebviewUnderTest | undefined;

    afterEach(() => {
        webview?.dispose();
        webview = undefined;
    });

    /** Opens the search pad with Ctrl+F, finds "Check" and lets a peer rename that task. */
    async function searchThenPeerRenames(): Promise<WebviewUnderTest> {
        const opened = await WebviewUnderTest.boot(bootstrap);
        webview = opened;
        await focusCanvasByClick();
        await pressWithControl("f");
        await userEvent.type(searchInput(), "Check");
        await settle();
        expect(searchResults()[0]).toContain("Check order");

        await peerRenames(opened, "Task_CheckOrder", "Verify order");
        return opened;
    }

    function selectedIds(opened: WebviewUnderTest): string[] {
        const registry = opened.surface.get<ElementRegistry>("elementRegistry");
        return opened.surface
            .get<Selection>("selection")
            .get()
            .filter((element) => registry.get(element.id) === element)
            .map((element) => element.id);
    }

    it("searches the changed diagram once the user types again", async () => {
        const opened = await searchThenPeerRenames();

        await userEvent.clear(searchInput());
        await userEvent.type(searchInput(), "Verify");
        await settle();
        await userEvent.keyboard("{Enter}");
        await settle();

        expect(searchPadIsOpen()).toBe(false);
        expect(selectedIds(opened)).toEqual(["Task_CheckOrder"]);
        expect(opened.host.loggedErrors).toEqual([]);
    });

    it("selects the task with Enter on a result found before the change", async () => {
        const opened = await searchThenPeerRenames();

        await userEvent.keyboard("{Enter}");
        await settle();

        expect(searchPadIsOpen()).toBe(false);
        expect(selectedIds(opened)).toEqual(["Task_CheckOrder"]);
    });

    it("closes on Escape after the change", async () => {
        const opened = await searchThenPeerRenames();

        await userEvent.keyboard("{Escape}");
        await settle();

        expect(opened.host.loggedErrors).toEqual([]);
        expect(searchPadIsOpen()).toBe(false);
    });

    it("returns on Escape to the selection and view from before the search", async () => {
        const opened = await WebviewUnderTest.boot(bootstrap);
        webview = opened;
        const canvas = opened.surface.get<Canvas>("canvas");
        await focusCanvasByClick();
        opened.surface
            .get<Selection>("selection")
            .select(opened.surface.get<ElementRegistry>("elementRegistry").get("Task_ShipOrder")!);
        canvas.viewbox({ x: 900, y: 600, width: 400, height: 300 });
        const viewboxBefore = roundedViewbox(canvas);
        await pressWithControl("f");
        await userEvent.type(searchInput(), "Check");
        await settle();
        await peerRenames(opened, "Task_CheckOrder", "Verify order");

        await userEvent.keyboard("{Escape}");
        await settle();

        expect({
            open: searchPadIsOpen(),
            selected: selectedIds(opened),
            viewbox: roundedViewbox(canvas),
            errors: opened.host.loggedErrors,
        }).toEqual({
            open: false,
            selected: ["Task_ShipOrder"],
            viewbox: viewboxBefore,
            errors: [],
        });
    });
});
