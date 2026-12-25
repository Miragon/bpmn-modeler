import EventBus from "diagram-js/lib/core/EventBus";
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { click, pressKey, typeInto } from "../../__fixtures__/dom";
import { template } from "../../__fixtures__/templates";
import { ElementTemplateChooser } from "./ElementTemplateChooser";
import type { ElementTemplateView } from "@miragon/bpmn-modeler-types";

const appliedTemplate = template({ id: "applied", name: "Applied Template" });
const otherTemplate = template({
    id: "other",
    name: "Other Template",
    properties: [
        { type: "String", binding: { type: "zeebe:input", name: "url" } },
        { type: "String", binding: { type: "zeebe:input", name: "method" } },
    ],
});

function taskWithAppliedTemplate(id: string) {
    return {
        id,
        businessObject: {
            get: (key: string) => (key === "modelerTemplate" ? appliedTemplate.id : undefined),
        },
    };
}

const element = taskWithAppliedTemplate("Task_1");
const otherElement = taskWithAppliedTemplate("Task_2");

let themedHost: HTMLElement;

beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
    themedHost.querySelectorAll(".etc-overlay-root").forEach((root) => render(null, root));
    themedHost.remove();
    vi.restoreAllMocks();
});

function createChooser(
    config: { elementTemplateChooser?: boolean } | null = null,
    services: Record<string, unknown> = {},
) {
    const eventBus = new EventBus();
    const subscribe = vi.spyOn(eventBus, "on");
    const elementTemplates = {
        getLatest: vi.fn((): ElementTemplateView[] => [appliedTemplate, otherTemplate]),
        applyTemplate: vi.fn(),
    };

    themedHost = document.createElement("div");
    themedHost.setAttribute("data-bpmn-theme", "dark");
    themedHost.setAttribute("data-bpmn-contrast", "high");
    const canvasParent = document.createElement("div");
    const canvasContainer = document.createElement("div");
    canvasParent.appendChild(canvasContainer);
    themedHost.appendChild(canvasParent);
    document.body.appendChild(themedHost);

    new ElementTemplateChooser(
        config,
        eventBus,
        elementTemplates as never,
        { getContainer: () => canvasContainer } as never,
        { get: <T>(name: string) => (services[name] ?? null) as T | null },
    );

    const fire = (event: string, payload: object = {}): void => {
        act(() => {
            eventBus.fire(event, payload);
        });
    };
    const requestTemplateSelection = (forElement: object = element) =>
        fire("elementTemplates.select", { element: forElement });
    const overlayRoots = () =>
        canvasParent.querySelectorAll<HTMLElement>(":scope > .etc-overlay-root");
    const overlayRoot = () => overlayRoots()[0] ?? null;
    const searchInput = () => overlayRoot()!.querySelector<HTMLInputElement>(".etc-search-input")!;
    const applyFirstTemplate = () => {
        click(overlayRoot()!.querySelector(".etc-template-card"));
        click(overlayRoot()!.querySelector(".etc-apply-btn"));
    };

    return {
        subscribe,
        fire,
        elementTemplates,
        requestTemplateSelection,
        overlayRoots,
        overlayRoot,
        searchInput,
        applyFirstTemplate,
    };
}

const settlePromises = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("ElementTemplateChooser", () => {
    it("leaves template selection to the properties panel when disabled by config", () => {
        const { subscribe } = createChooser({ elementTemplateChooser: false });

        expect(subscribe).not.toHaveBeenCalled();
    });

    it("opens next to the canvas in the instance's contrast", () => {
        const { requestTemplateSelection, overlayRoot } = createChooser();

        requestTemplateSelection();

        expect(overlayRoot()?.getAttribute("data-bpmn-contrast")).toBe("high");
    });

    it("opens next to the canvas in the instance theme, offering only templates not yet applied", () => {
        const { elementTemplates, requestTemplateSelection, overlayRoot } = createChooser();

        requestTemplateSelection();

        expect(elementTemplates.getLatest).toHaveBeenCalledWith(element);
        expect(overlayRoot()?.getAttribute("data-bpmn-theme")).toBe("dark");
        const offered = [...overlayRoot()!.querySelectorAll(".etc-card-name")];
        expect(offered.map((card) => card.textContent)).toEqual(["Other Template"]);
    });

    it("lists only the templates the offer service offers", () => {
        const thirdTemplate = template({ id: "third", name: "Third Template" });
        const offer = { isOffered: (offered: ElementTemplateView) => offered.id !== "other" };
        const { elementTemplates, requestTemplateSelection, overlayRoot } = createChooser(null, {
            elementTemplateOffer: offer,
        });
        elementTemplates.getLatest.mockReturnValue([appliedTemplate, otherTemplate, thirdTemplate]);

        requestTemplateSelection();

        const offered = [...overlayRoot()!.querySelectorAll(".etc-card-name")];
        expect(offered.map((card) => card.textContent)).toEqual(["Third Template"]);
    });

    it("resolves placeholders without a translate service", () => {
        const { requestTemplateSelection, overlayRoot } = createChooser();

        requestTemplateSelection();

        expect(overlayRoot()?.querySelector(".etc-badge--props")?.textContent).toBe("2 properties");
    });

    it("applies the confirmed template and closes the chooser", async () => {
        const { elementTemplates, requestTemplateSelection, overlayRoot, applyFirstTemplate } =
            createChooser();
        requestTemplateSelection();

        applyFirstTemplate();
        await settlePromises();

        expect(elementTemplates.applyTemplate).toHaveBeenCalledWith(element, otherTemplate);
        expect(overlayRoot()).toBeNull();
    });

    it("closes on cancel without applying or reporting an error", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const { elementTemplates, requestTemplateSelection, overlayRoot } = createChooser();
        requestTemplateSelection();

        pressKey(document, "Escape");
        await settlePromises();

        expect(overlayRoot()).toBeNull();
        expect(elementTemplates.applyTemplate).not.toHaveBeenCalled();
        expect(consoleError).not.toHaveBeenCalled();
    });

    it("reports a template that fails to apply", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const failure = new Error("incompatible element");
        const { elementTemplates, requestTemplateSelection, overlayRoot } = createChooser();
        elementTemplates.applyTemplate.mockImplementation(() => {
            throw failure;
        });
        requestTemplateSelection();

        click(overlayRoot()!.querySelector(".etc-template-card"), "dblclick");
        await settlePromises();

        expect(consoleError).toHaveBeenCalledWith("elementTemplate.select :: error", failure);
    });

    it("keeps the open chooser and its search when the same element asks again", () => {
        const { requestTemplateSelection, overlayRoots, searchInput } = createChooser();
        requestTemplateSelection();
        typeInto(searchInput(), "oth");
        searchInput().blur();

        requestTemplateSelection();

        expect(overlayRoots()).toHaveLength(1);
        expect(searchInput().value).toBe("oth");
        expect(document.activeElement).toBe(searchInput());
    });

    it("replaces the open chooser without applying when another element asks", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const { elementTemplates, requestTemplateSelection, overlayRoots, applyFirstTemplate } =
            createChooser();
        requestTemplateSelection(element);

        requestTemplateSelection(otherElement);
        await settlePromises();

        expect(overlayRoots()).toHaveLength(1);
        expect(elementTemplates.applyTemplate).not.toHaveBeenCalled();
        expect(consoleError).not.toHaveBeenCalled();

        applyFirstTemplate();
        await settlePromises();

        expect(elementTemplates.applyTemplate).toHaveBeenCalledExactlyOnceWith(
            otherElement,
            otherTemplate,
        );
    });

    it("closes without applying when the selection changes", async () => {
        const { fire, elementTemplates, requestTemplateSelection, overlayRoot } = createChooser();
        requestTemplateSelection();

        fire("selection.changed", { oldSelection: [element], newSelection: [otherElement] });
        await settlePromises();

        expect(overlayRoot()).toBeNull();
        expect(elementTemplates.applyTemplate).not.toHaveBeenCalled();
    });

    it.each(["shape.remove", "connection.remove"])(
        "closes when %s removes its element, not another one",
        async (removal) => {
            const { fire, elementTemplates, requestTemplateSelection, overlayRoot } =
                createChooser();
            requestTemplateSelection();

            fire(removal, { element: otherElement });
            expect(overlayRoot()).not.toBeNull();

            fire(removal, { element });
            await settlePromises();

            expect(overlayRoot()).toBeNull();
            expect(elementTemplates.applyTemplate).not.toHaveBeenCalled();
        },
    );

    it("unmounts and stops swallowing Escape when the diagram is destroyed while open", () => {
        const { fire, requestTemplateSelection, overlayRoot } = createChooser();
        const escapesSeen = vi.fn();
        window.addEventListener("keydown", escapesSeen);
        requestTemplateSelection();

        fire("diagram.destroy");
        pressKey(document.body, "Escape");
        window.removeEventListener("keydown", escapesSeen);

        expect(overlayRoot()).toBeNull();
        expect(escapesSeen).toHaveBeenCalledOnce();
    });

    it("ignores the session events while no chooser is open", () => {
        const { fire, overlayRoot } = createChooser();

        fire("selection.changed", { oldSelection: [], newSelection: [element] });
        fire("shape.remove", { element });
        fire("diagram.destroy");

        expect(overlayRoot()).toBeNull();
    });
});
