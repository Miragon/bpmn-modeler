import { describe, expect, it, vi } from "vitest";

import { Command, SetPropertiesPanelStateCommand } from "@miragon/bpmn-modeler-shared";

import { WebviewMessageRouter } from "../../service/WebviewMessageRouter";
import {
    getPropertiesPanelStateHandler,
    propertiesPanelRoutes,
    setPropertiesPanelStateHandler,
} from "./propertiesPanelMessageHandlers";

const EDITOR = "file:///work/diagram.bpmn";
const ANY: Command = { type: "Ignored" } as Command;

describe("getPropertiesPanelStateHandler", () => {
    it("sends the editor its panel visibility", async () => {
        const svc = { sendPropertiesPanelState: vi.fn() };

        await getPropertiesPanelStateHandler(svc as never)(ANY, EDITOR);

        expect(svc.sendPropertiesPanelState).toHaveBeenCalledWith(EDITOR);
    });
});

describe("setPropertiesPanelStateHandler", () => {
    it.each([true, false])("stores the visibility the webview chose (%s)", async (visible) => {
        const svc = { setPropertiesPanelVisibility: vi.fn() };

        await setPropertiesPanelStateHandler(svc as never)(
            new SetPropertiesPanelStateCommand(visible),
            EDITOR,
        );

        expect(svc.setPropertiesPanelVisibility).toHaveBeenCalledWith(visible);
    });
});

describe("propertiesPanelRoutes", () => {
    const routesFor = (keepsVisibility: boolean) =>
        WebviewMessageRouter.fromTable(propertiesPanelRoutes({ keepsVisibility } as never));

    it("handles both panel commands for a host that keeps the visibility", () => {
        const router = routesFor(true);

        expect(router.routeOf("GetPropertiesPanelStateCommand")).toEqual({ kind: "handled" });
        expect(router.routeOf("SetPropertiesPanelStateCommand")).toEqual({ kind: "handled" });
    });

    it("still answers the panel state but ignores a choice the host cannot keep", () => {
        const router = routesFor(false);

        expect(router.routeOf("GetPropertiesPanelStateCommand")).toEqual({ kind: "handled" });
        expect(router.routeOf("SetPropertiesPanelStateCommand")).toEqual({
            kind: "ignored",
            reason: "the host does not keep the panel visibility",
        });
    });
});
