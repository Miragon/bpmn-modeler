import { describe, expect, it, vi } from "vitest";

import { SimulationShortcutModule } from "./simulationShortcut";

type KeyListener = (context: { keyEvent: KeyboardEvent }) => boolean | void;

function registered({ available = true } = {}) {
    const listeners: KeyListener[] = [];
    const keyboard = { addListener: vi.fn((listener: KeyListener) => listeners.push(listener)) };
    const simulation = { toggle: vi.fn(), isAvailable: () => available };
    const [, Shortcut] = SimulationShortcutModule.dmnSimulationShortcut;
    new Shortcut(keyboard, simulation);
    const press = (init: KeyboardEventInit) =>
        listeners.map((listener) => listener({ keyEvent: new KeyboardEvent("keydown", init) }));
    return { keyboard, simulation, press };
}

describe("the DRD's T shortcut", () => {
    it("registers one listener per viewer", () => {
        expect(registered().keyboard.addListener).toHaveBeenCalledOnce();
        expect(SimulationShortcutModule.__init__).toEqual(["dmnSimulationShortcut"]);
    });

    it.each(["t", "T"])("toggles the simulation on %s and keeps the key", (key) => {
        const { simulation, press } = registered();

        expect(press({ key })).toEqual([true]);
        expect(simulation.toggle).toHaveBeenCalledOnce();
    });

    it.each([{ ctrlKey: true }, { metaKey: true }, { altKey: true }])(
        "leaves T with a modifier to others: %o",
        (modifier) => {
            const { simulation, press } = registered();

            press({ key: "t", ...modifier });

            expect(simulation.toggle).not.toHaveBeenCalled();
        },
    );

    it("leaves other keys alone", () => {
        const { simulation, press } = registered();

        expect(press({ key: "s" })).toEqual([undefined]);
        expect(simulation.toggle).not.toHaveBeenCalled();
    });

    it("does nothing in a DRD the library cannot simulate", () => {
        const { simulation, press } = registered({ available: false });

        press({ key: "t" });

        expect(simulation.toggle).not.toHaveBeenCalled();
    });
});
