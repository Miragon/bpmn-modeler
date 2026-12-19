import { describe, expect, it, vi } from "vitest";

import { searchPadAcrossImportModule } from "./searchPadAcrossImport";

type Carry = (eventBus: unknown, injector: unknown) => void;

function wiredCarry(searchPad: object) {
    const listeners = new Map<string, () => void>();
    const onFailed = vi.fn();
    const [[, , carry]] = searchPadAcrossImportModule(onFailed).__init__ as unknown as [
        [string, string, Carry],
    ];
    carry(
        { on: (event: string, callback: () => void) => listeners.set(event, callback) },
        { get: (name: string) => (name === "searchPad" ? searchPad : undefined) },
    );
    return { onFailed, fire: (event: string) => listeners.get(event)!() };
}

describe("searchPadAcrossImportModule", () => {
    it("reports a search pad whose shape changed once per import, without rethrowing", () => {
        const { onFailed, fire } = wiredCarry({ isOpen: () => true });

        fire("diagram.clear");
        fire("diagram.clear");
        fire("import.done");
        fire("diagram.clear");

        expect(onFailed.mock.calls).toEqual([
            [expect.objectContaining({ message: expect.stringMatching(/diagram-js SearchPad/) })],
            [expect.objectContaining({ message: expect.stringMatching(/diagram-js SearchPad/) })],
        ]);
    });

    it("holds nothing of a closed pad", () => {
        const { onFailed, fire } = wiredCarry({ isOpen: () => false });

        fire("diagram.clear");
        fire("import.done");

        expect(onFailed).not.toHaveBeenCalled();
    });
});
