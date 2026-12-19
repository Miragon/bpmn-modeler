interface Keyboard {
    addListener(listener: (context: { keyEvent: KeyboardEvent }) => boolean | void): void;
}

interface DmnSimulationService {
    toggle(): void;
    isAvailable(): boolean;
}

/** `T` on the DRD canvas switches the simulation, as it switches token simulation in BPMN. */
class SimulationShortcut {
    static $inject = ["keyboard", "dmnSimulation"];

    constructor(keyboard: Keyboard, simulation: DmnSimulationService) {
        keyboard.addListener(({ keyEvent }) => {
            if (!isPlainT(keyEvent) || !simulation.isAvailable()) {
                return undefined;
            }
            simulation.toggle();
            return true;
        });
    }
}

function isPlainT(event: KeyboardEvent): boolean {
    return event.key.toLowerCase() === "t" && !event.ctrlKey && !event.metaKey && !event.altKey;
}

export const SimulationShortcutModule = {
    __init__: ["dmnSimulationShortcut"],
    dmnSimulationShortcut: ["type", SimulationShortcut] as const,
};
