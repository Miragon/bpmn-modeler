import { describe, expect, it } from "vitest";

import { isRoomDocument } from "./roomDocument";

describe("isRoomDocument", () => {
    it.each([
        ["designiq:/processes/order.bpmn", true],
        ["file:///work/order.bpmn", false],
        ["git:/work/order.bpmn?ref=HEAD", false],
        ["untitled:order.bpmn", false],
        ["designiq-history:/processes/order.bpmn", false],
        ["file:///work/designiq:/order.bpmn", false],
    ])("%s → %s", (uri, room) => {
        expect(isRoomDocument(uri)).toBe(room);
    });
});
