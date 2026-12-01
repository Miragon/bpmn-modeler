import { describe, expect, it, vi } from "vitest";

import { Command, SetPropertiesPanelStateCommand } from "@miragon/bpmn-modeler-shared";

import {
    getPropertiesPanelStateHandler,
    setPropertiesPanelStateHandler,
} from "./propertiesPanelMessageHandlers";

const EDITOR = "file:///work/diagram.bpmn";
const ANY: Command = { type: "Ignored" } as Command;

describe("getPropertiesPanelStateHandler", () => {
    it("sends the editor its panel visibility", () => {
        const svc = { sendPropertiesPanelState: vi.fn() };

        getPropertiesPanelStateHandler(svc as never)(ANY, EDITOR);

        expect(svc.sendPropertiesPanelState).toHaveBeenCalledWith(EDITOR);
    });
});

describe("setPropertiesPanelStateHandler", () => {
    it.each([true, false])("stores the visibility the webview chose (%s)", (visible) => {
        const svc = { setPropertiesPanelVisibility: vi.fn() };

        setPropertiesPanelStateHandler(svc as never)(
            new SetPropertiesPanelStateCommand(visible),
            EDITOR,
        );

        expect(svc.setPropertiesPanelVisibility).toHaveBeenCalledWith(visible);
    });
});
