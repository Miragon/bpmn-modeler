import { describe, expect, it } from "vitest";

import { PANEL_DEBOUNCE_MS } from "./panelCrossing";
import {
    expectedListItemValues,
    inputParameterNameField,
    LIST_ITEM_PEER_WRITE_DELAY_MS,
    listItemTypingFindings,
    type ListItemTypingRecord,
} from "./panelListItem";

const values = expectedListItemValues(3);
const kept = { listItemOpen: true, focus: "field", fieldValue: values.first } as const;

const passing: ListItemTypingRecord = {
    values,
    made: true,
    firstKeysInRoom: values.first,
    afterPeer: kept,
    laterKeysInRoom: values.later,
    afterSecondPeer: { ...kept, fieldValue: values.later },
    afterBackspace: { taskInRoom: true, valueInRoom: values.afterBackspace },
};

describe("expectedListItemValues", () => {
    it("types a name per try, adds two keys and takes the last one back", () => {
        expect(expectedListItemValues(3)).toEqual({
            first: "carrier3",
            laterKeys: "Z1",
            later: "carrier3Z1",
            afterBackspace: "carrier3Z",
        });
    });
});

describe("inputParameterNameField", () => {
    it("names the first C7 input parameter's list item and its name field", () => {
        expect(inputParameterNameField("Task_ShipOrder")).toEqual({
            listItemId: "Task_ShipOrder-inputParameter-0",
            fieldId: "bio-properties-panel-Task_ShipOrder-inputParameter-0-name",
        });
    });
});

describe("LIST_ITEM_PEER_WRITE_DELAY_MS", () => {
    it("writes the peer's change while our value waits in the panel's debounce", () => {
        expect(LIST_ITEM_PEER_WRITE_DELAY_MS).toBeLessThan(PANEL_DEBOUNCE_MS);
    });
});

describe("listItemTypingFindings", () => {
    it("finds nothing when the field kept its text and the focus and Backspace edited it", () => {
        expect(listItemTypingFindings(passing)).toEqual([]);
    });

    it("judges nothing when our keys never reached the field", () => {
        expect(
            listItemTypingFindings({
                ...passing,
                made: false,
                firstKeysInRoom: null,
                afterBackspace: { taskInRoom: false, valueInRoom: null },
            }),
        ).toEqual([]);
    });

    it.each<[string, Partial<ListItemTypingRecord>, string[]]>([
        [
            "the first keys missing from the room",
            { firstKeysInRoom: "carrier" },
            ["list item: the first keys did not reach the room as typed"],
        ],
        [
            "the item collapsed by the peer's change",
            { afterPeer: { ...kept, listItemOpen: false, focus: "body" } },
            [
                "list item: collapsed after the peer's change",
                "list item: the field lost the focus to the body after the peer's change",
            ],
        ],
        [
            "the focus lost by the peer's change, the item open",
            { afterPeer: { ...kept, focus: "panel" } },
            ["list item: the field lost the focus to the panel after the peer's change"],
        ],
        [
            "the later keys going nowhere",
            { laterKeysInRoom: values.first },
            ["list item: the later keys did not reach the room as typed"],
        ],
        [
            "the item collapsed by the second peer's change",
            { afterSecondPeer: { ...kept, listItemOpen: false } },
            ["list item: collapsed after the second peer's change"],
        ],
        [
            "the focus lost by the second peer's change",
            { afterSecondPeer: { ...kept, focus: "canvas" } },
            ["list item: the field lost the focus to the canvas after the second peer's change"],
        ],
        [
            "Backspace deleting the task",
            { afterBackspace: { taskInRoom: false, valueInRoom: null } },
            ["list item: Backspace deleted the task"],
        ],
        [
            "Backspace not reaching the field",
            { afterBackspace: { taskInRoom: true, valueInRoom: values.later } },
            ["list item: Backspace did not reach the field"],
        ],
    ])("tells %s", (_case, change, findings) => {
        expect(listItemTypingFindings({ ...passing, ...change })).toEqual(findings);
    });
});
