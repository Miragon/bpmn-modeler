import { describe, expect, it } from "vitest";

import { hasFileExtension, type ModelerFileExtension } from "./modelerFileExtension";

describe("hasFileExtension", () => {
    it.each<[string, string, ModelerFileExtension, boolean]>([
        ["a file of the format", "order.bpmn", ".bpmn", true],
        ["an extension in another case, as VS Code matches an editor", "Order.BPMN", ".bpmn", true],
        ["a path to a file of the format", "/repo/flows/rates.Dmn", ".dmn", true],
        ["another format", "order.bpmn", ".dmn", false],
        ["a name that only holds the extension", "order.bpmn.bak", ".bpmn", false],
        ["a name without a dot before the letters", "orderbpmn", ".bpmn", false],
    ])("%s: %j has %j → %s", (_case, fileName, extension, expected) => {
        expect(hasFileExtension(fileName, extension)).toBe(expected);
    });
});
