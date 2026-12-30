import { describe, expect, it } from "vitest";

import { FIXTURE_NAMES, FIXTURE_PROFILES, isFixtureName, soakRoomOf } from "./fixtureCatalog";

describe("the fixture catalog", () => {
    it.each([
        ["order", true],
        ["large-500", true],
        ["large-2000", false],
        ["", false],
    ])("knows %j: %s", (text, known) => {
        expect(isFixtureName(text)).toBe(known);
    });

    it.each([
        ["order", "soak/models/processes/order.bpmn"],
        ["large-500", "soak/models/processes/large-500.bpmn"],
    ] as const)("puts %s into the room %s", (name, room) => {
        expect(soakRoomOf(FIXTURE_PROFILES[name])).toBe(room);
    });

    it.each(FIXTURE_NAMES)("gives each role of %s its own element", (name) => {
        const ids = Object.values(FIXTURE_PROFILES[name].elements);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it.each(FIXTURE_NAMES)("plays the wide edit of %s on elements the runner reveals", (name) => {
        const { elements, wideEdit } = FIXTURE_PROFILES[name];
        expect(Object.values(elements)).toEqual(expect.arrayContaining(Object.values(wideEdit)));
        expect(new Set(Object.values(wideEdit)).size).toBe(4);
    });
});
