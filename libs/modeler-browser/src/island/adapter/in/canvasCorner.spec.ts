import { afterEach, describe, expect, it } from "vitest";

import { CanvasCorner } from "./canvasCorner";

const parents: HTMLElement[] = [];

afterEach(() => parents.splice(0).forEach((parent) => parent.remove()));

function parent(): HTMLElement {
    const element = document.createElement("div");
    document.body.append(element);
    parents.push(element);
    return element;
}

function item(name: string): HTMLElement {
    return Object.assign(document.createElement("div"), { className: name });
}

const names = (corner: CanvasCorner) =>
    [...corner.element.children].map((child) => child.className);

describe("a canvas corner", () => {
    it("is built unattached, as a labelled group for its corner", () => {
        const corner = CanvasCorner.create({ corner: "bottom-left", label: "Simulation and lint" });

        expect(corner.element.isConnected).toBe(false);
        expect(corner.element.className).toBe("modeler-canvas-corner");
        expect(corner.element.dataset.corner).toBe("bottom-left");
        expect(corner.element.getAttribute("role")).toBe("group");
        expect(corner.element.getAttribute("aria-label")).toBe("Simulation and lint");
    });

    it("orders what it holds by order, whatever the order things are added in", () => {
        const corner = CanvasCorner.create({ corner: "bottom-left", label: "x" });
        corner.add(item("lint"), 20);
        corner.attach(parent());
        corner.add(item("simulate"), 10);
        corner.add(item("later"), 30);

        expect(names(corner)).toEqual(["simulate", "lint", "later"]);
    });

    it("attaches before a given node, or at the end", () => {
        const host = parent();
        const fit = item("fit");
        host.append(item("palette"), fit);
        const corner = CanvasCorner.create({ corner: "bottom-left", label: "x" });

        corner.attach(host, fit);

        expect([...host.children].map((child) => child.className)).toEqual([
            "palette",
            "modeler-canvas-corner",
            "fit",
        ]);
    });

    it("removes only the element a disposer belongs to", () => {
        const corner = CanvasCorner.create({ corner: "bottom-left", label: "x" });
        const removeSimulate = corner.add(item("simulate"), 10);
        corner.add(item("lint"), 20);

        removeSimulate();

        expect(names(corner)).toEqual(["lint"]);
    });

    it("leaves the page when disposed", () => {
        const corner = CanvasCorner.create({ corner: "bottom-left", label: "x" });
        corner.attach(parent());

        corner.dispose();

        expect(corner.element.isConnected).toBe(false);
    });
});
