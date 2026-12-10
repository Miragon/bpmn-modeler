import { describe, expect, it } from "vitest";

import { FIXED_LOSS_REASONS, type PageEditLoss } from "@miragon/bpmn-modeler-types/domain";

import { LogWarningCommand } from "./messages";
import { readPageEditLoss } from "./pageEditLoss";

const LABEL_LOSS: PageEditLoss = {
    edit: "labelEdit",
    reason: "outsideChange",
    elementId: "Task_1",
    elementName: "Check order",
    text: "Ship it",
};

describe("readPageEditLoss", () => {
    it.each<{ name: string; value: unknown; loss: PageEditLoss | undefined }>([
        { name: "a full loss", value: LABEL_LOSS, loss: LABEL_LOSS },
        {
            name: "a command without an element",
            value: { edit: "command", reason: "commandFailed" },
            loss: { edit: "command", reason: "commandFailed" },
        },
        {
            name: "a loss with a field that is no string, left out",
            value: { edit: "gesture", reason: "importFailed", elementId: 7, elementName: null },
            loss: { edit: "gesture", reason: "importFailed" },
        },
        {
            name: "a loss whose name is present but undefined",
            value: { edit: "panelInput", reason: "outsideChange", elementName: undefined },
            loss: { edit: "panelInput", reason: "outsideChange" },
        },
        { name: "an unknown edit", value: { ...LABEL_LOSS, edit: "paste" }, loss: undefined },
        { name: "an unknown reason", value: { ...LABEL_LOSS, reason: "peer" }, loss: undefined },
        {
            name: "a command that an outside change replaced, which no command is",
            value: { edit: "command", reason: "outsideChange" },
            loss: undefined,
        },
        {
            name: "input that failed as a command, which no input does",
            value: { ...LABEL_LOSS, reason: "commandFailed" },
            loss: undefined,
        },
        {
            name: "an edit the read-only canvas refused",
            value: { edit: "refusedEdit", reason: "documentUnreadable", elementId: "Task_1" },
            loss: { edit: "refusedEdit", reason: "documentUnreadable", elementId: "Task_1" },
        },
        {
            name: "a refused edit that failed as a command, which no refusal does",
            value: { edit: "refusedEdit", reason: "commandFailed" },
            loss: undefined,
        },
        {
            name: "a command refused as unreadable, which only a refused edit is",
            value: { edit: "command", reason: "documentUnreadable" },
            loss: undefined,
        },
        {
            name: "input refused as unreadable, which only a refused edit is",
            value: { ...LABEL_LOSS, reason: "documentUnreadable" },
            loss: undefined,
        },
        {
            name: "an edit named after an object member",
            value: { edit: "toString", reason: "commandFailed" },
            loss: undefined,
        },
        { name: "no edit", value: { reason: "outsideChange" }, loss: undefined },
        { name: "no object", value: "labelEdit", loss: undefined },
        { name: "null", value: null, loss: undefined },
        { name: "nothing", value: undefined, loss: undefined },
    ])("reads $name", ({ value, loss }) => {
        const read = readPageEditLoss(value);

        expect(read).toEqual(loss);
        if (read) expect(Object.values(read)).not.toContain(undefined);
    });

    it.each(Object.entries(FIXED_LOSS_REASONS))("reads every %s loss", (edit, reason) => {
        expect(readPageEditLoss({ edit, reason })).toEqual({ edit, reason });
    });
});

describe("LogWarningCommand", () => {
    it("carries a lost edit through postMessage JSON serialization", () => {
        const command = new LogWarningCommand("Dropped …", undefined, { lostEdit: LABEL_LOSS });

        expect(JSON.parse(JSON.stringify(command))).toEqual({
            type: "LogWarningCommand",
            message: "Dropped …",
            lostEdit: LABEL_LOSS,
        });
    });

    it("has no lost-edit key for a plain warning", () => {
        expect(Object.keys(new LogWarningCommand("Plain"))).not.toContain("lostEdit");
    });
});
