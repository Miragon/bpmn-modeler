import { afterEach, describe, expect, it, vi } from "vitest";

import { DmnSimulateIsland, type SimulationViewer } from "./simulateIsland";

type Listener = (event: { active?: boolean; available?: boolean }) => void;

function fakeViewer({ available = true, active = false } = {}) {
    const listeners = new Map<string, Set<Listener>>();
    const state = { active, available };
    const eventBus = {
        on: vi.fn((event: string, listener: Listener) => {
            listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
        }),
        off: vi.fn((event: string, listener: Listener) => listeners.get(event)?.delete(listener)),
    };
    const fire = (event: string, payload: { active?: boolean; available?: boolean }) =>
        listeners.get(event)?.forEach((listener) => listener(payload));
    const dmnSimulation = {
        toggle: vi.fn((next?: boolean) => {
            state.active = next ?? !state.active;
            fire("dmnSimulation.toggle", { active: state.active });
        }),
        isActive: () => state.active,
        isAvailable: () => state.available,
    };
    const viewer: SimulationViewer = {
        get: <T>(name: string) =>
            (({ eventBus, dmnSimulation }) as Record<string, unknown>)[name] as T | undefined,
    };
    const listenerCount = () => [...listeners.values()].reduce((count, set) => count + set.size, 0);
    return { viewer, dmnSimulation, eventBus, fire, listenerCount, state };
}

const withoutSimulation: SimulationViewer = { get: () => undefined };

const islands: DmnSimulateIsland[] = [];

function island(): DmnSimulateIsland {
    const created = new DmnSimulateIsland((text) => `«${text}»`);
    document.body.append(created.element);
    islands.push(created);
    return created;
}

const button = (simulate: DmnSimulateIsland) =>
    simulate.element.querySelector<HTMLButtonElement>(".modeler-simulate")!;
const label = (simulate: DmnSimulateIsland, part: "start" | "stop") =>
    button(simulate).querySelector(`.simulate-${part}`)?.textContent;

afterEach(() => {
    islands.splice(0).forEach((created) => created.dispose());
    document.body.replaceChildren();
});

describe("DmnSimulateIsland", () => {
    it("is an island with Simulate, a separator and the bar the library renders into", () => {
        const simulate = island();

        expect(simulate.element.classList).toContain("modeler-island");
        expect(simulate.element.classList).toContain("simulate-island");
        expect([...simulate.element.children].map((child) => child.className)).toEqual([
            "modeler-island-button modeler-simulate",
            "modeler-island-separator",
            "dmn-simulation-bar",
        ]);
        expect(simulate.bar.parentElement).toBe(simulate.element);
        expect(button(simulate).getAttribute("aria-pressed")).toBe("false");
        expect(button(simulate).textContent).toContain("«Simulate»");
        expect(button(simulate).dataset.tooltip).toBe("«Simulate the decisions»");
    });

    it("toggles the bound viewer's simulation and follows its state", () => {
        const simulate = island();
        const drd = fakeViewer();
        simulate.bind({ viewer: drd.viewer, shortcut: false });

        button(simulate).click();

        expect(drd.dmnSimulation.toggle).toHaveBeenCalledOnce();
        expect(button(simulate).getAttribute("aria-pressed")).toBe("true");
        drd.fire("dmnSimulation.toggle", { active: false });
        expect(button(simulate).getAttribute("aria-pressed")).toBe("false");
    });

    it("shows the state the viewer it binds already has", () => {
        const simulate = island();

        simulate.bind({ viewer: fakeViewer({ active: true }).viewer, shortcut: false });

        expect(button(simulate).getAttribute("aria-pressed")).toBe("true");
    });

    it("listens to one viewer at a time, however often the views switch", () => {
        const simulate = island();
        const drd = fakeViewer();
        const table = fakeViewer();

        for (let round = 0; round < 3; round++) {
            simulate.bind({ viewer: drd.viewer, shortcut: true });
            simulate.bind({ viewer: table.viewer, shortcut: false });
        }

        expect(drd.listenerCount()).toBe(0);
        expect(table.listenerCount()).toBe(2);
        button(simulate).click();
        expect(drd.dmnSimulation.toggle).not.toHaveBeenCalled();
        expect(table.dmnSimulation.toggle).toHaveBeenCalledOnce();
    });

    it("hides itself where the library cannot simulate, and follows its answer", () => {
        const simulate = island();
        const drd = fakeViewer({ available: false });

        simulate.bind({ viewer: drd.viewer, shortcut: true });
        expect(simulate.element.hidden).toBe(true);

        drd.fire("dmnSimulation.availability", { available: true });
        expect(simulate.element.hidden).toBe(false);

        simulate.bind({ viewer: withoutSimulation, shortcut: false });
        expect(simulate.element.hidden).toBe(true);

        simulate.bind({ viewer: undefined, shortcut: false });
        expect(simulate.element.hidden).toBe(true);
    });

    it("announces T only where the shortcut works", () => {
        const simulate = island();

        simulate.bind({ viewer: fakeViewer().viewer, shortcut: true });
        expect(button(simulate).getAttribute("aria-keyshortcuts")).toBe("T");
        expect(button(simulate).dataset.shortcut).toBe("T");

        simulate.bind({ viewer: fakeViewer().viewer, shortcut: false });
        expect(button(simulate).hasAttribute("aria-keyshortcuts")).toBe(false);
        expect(button(simulate).dataset.shortcut).toBeUndefined();
    });

    it("carries Simulate and Stop, the island's sheet shows one by the pressed state", () => {
        const simulate = island();

        expect([label(simulate, "start"), label(simulate, "stop")]).toEqual([
            "«Simulate»",
            "«Stop»",
        ]);
    });

    it("hands the keyboard to the canvas after a pointer click", () => {
        const simulate = island();
        const focusCanvas = vi.fn();
        simulate.bind({ viewer: fakeViewer().viewer, shortcut: true, focusCanvas });

        button(simulate).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));

        expect(focusCanvas).toHaveBeenCalledOnce();
    });

    it("moves the keyboard into the bar when turned on from the keyboard", () => {
        const simulate = island();
        const table = fakeViewer();
        table.eventBus.on("dmnSimulation.toggle", ({ active }) => {
            simulate.bar.innerHTML = active ? '<input class="first"><input>' : "";
        });
        simulate.bind({ viewer: table.viewer, shortcut: false });
        button(simulate).focus();

        button(simulate).click();

        expect(document.activeElement).toBe(simulate.bar.querySelector(".first"));
    });

    it.each(["input", "select"])(
        "turns off on Escape in the bar's %s and gives the keyboard back to Simulate",
        (field) => {
            const simulate = island();
            const table = fakeViewer({ active: true });
            simulate.bind({ viewer: table.viewer, shortcut: false });
            simulate.bar.innerHTML = "<input><select></select>";

            simulate.bar
                .querySelector(field)!
                .dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

            expect(table.state.active).toBe(false);
            expect(document.activeElement).toBe(button(simulate));
        },
    );

    it.each([
        [
            "stopped",
            (simulate: DmnSimulateIsland, table: ReturnType<typeof fakeViewer>) =>
                table.fire("dmnSimulation.toggle", { active: false }),
        ],
        [
            "bound to another view",
            (simulate: DmnSimulateIsland) =>
                simulate.bind({ viewer: fakeViewer().viewer, shortcut: false }),
        ],
        ["disposed", (simulate: DmnSimulateIsland) => simulate.dispose()],
    ])("stops waiting for the row to focus once %s", async (_, interrupt) => {
        const simulate = island();
        const table = fakeViewer();
        simulate.bind({ viewer: table.viewer, shortcut: false });
        button(simulate).focus();
        button(simulate).click();

        interrupt(simulate, table);
        simulate.bar.innerHTML = "<input>";
        await Promise.resolve();

        expect(document.activeElement).not.toBe(simulate.bar.querySelector("input"));
    });

    it("relabels itself in a new language", () => {
        const simulate = island();

        simulate.relabel((text) => `‹${text}›`);

        expect(button(simulate).textContent).toContain("‹Simulate›");
        expect(button(simulate).dataset.tooltip).toBe("‹Simulate the decisions›");
    });

    it("lets go of the viewer when disposed", () => {
        const simulate = island();
        const drd = fakeViewer();
        simulate.bind({ viewer: drd.viewer, shortcut: true });

        simulate.dispose();

        expect(drd.listenerCount()).toBe(0);
        expect(simulate.element.isConnected).toBe(false);
    });
});
