import { afterEach, describe, expect, it, vi } from "vitest";

import { followIslandSize } from "./islandRoom";

class FakeResizeObserver {
    static last?: FakeResizeObserver;
    observe = vi.fn();
    disconnect = vi.fn();

    constructor(readonly callback: () => void) {
        FakeResizeObserver.last = this;
    }
}

afterEach(() => vi.unstubAllGlobals());

function island(width: number, height: number): HTMLElement {
    const element = document.createElement("div");
    element.getBoundingClientRect = () => ({ width, height }) as DOMRect;
    return element;
}

describe("followIslandSize", () => {
    it("writes the island's size where the room is kept, and takes it back", () => {
        vi.stubGlobal("ResizeObserver", FakeResizeObserver);
        const on = document.createElement("div");

        const stop = followIslandSize(island(180, 40), {
            property: "--room",
            dimension: "width",
            on,
        });
        FakeResizeObserver.last!.callback();
        expect(on.style.getPropertyValue("--room")).toBe("180px");

        stop();
        expect(FakeResizeObserver.last!.disconnect).toHaveBeenCalledOnce();
        expect(on.style.getPropertyValue("--room")).toBe("");
    });

    it("leaves the room alone where the browser cannot observe sizes", () => {
        vi.stubGlobal("ResizeObserver", undefined);
        const on = document.createElement("div");

        followIslandSize(island(180, 40), { property: "--room", dimension: "height", on })();

        expect(on.getAttribute("style")).toBeNull();
    });
});
