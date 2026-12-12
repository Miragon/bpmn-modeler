import { describe, expect, it } from "vitest";

import { isOutsideChangeResetHint, movedBetween, undoEffect } from "./undoKeyEffect";

const OURS = "Task_Ours";
const PEERS_NAME = "Peer undo 1";

/** A room with our shape at (x, y), or without it, and the peer's name on its task or not. */
function room(at: { x: number; y: number } | null, peerChange = true): string {
    const shape = at
        ? `<bpmndi:BPMNShape id="${OURS}_di" bpmnElement="${OURS}"><dc:Bounds x="${at.x}" y="${at.y}" width="100" height="80" /></bpmndi:BPMNShape>`
        : "";
    return `<bpmn:task id="Task_Peers" name="${peerChange ? PEERS_NAME : "Check order"}" />${shape}`;
}

const peerChangeIn = (text: string) => text.includes(`name="${PEERS_NAME}"`);
const HOME = { x: 400, y: 160 };

describe("movedBetween", () => {
    it.each([
        ["moved down", { x: 400, y: 200 }, true],
        ["moved sideways only", { x: 440, y: 160 }, true],
        ["at the same place", HOME, false],
        ["gone", null, false],
    ])("tells a shape %s", (_name, after, moved) => {
        expect(movedBetween(room(HOME), room(after), OURS)).toBe(moved);
    });
});

describe("undoEffect", () => {
    it.each([
        [
            "our drag undone",
            { beforeKey: room({ x: 400, y: 200 }), afterKey: room(HOME) },
            { localInRoom: true, localUndone: true, peerReverted: false },
        ],
        [
            "our sideways drag undone",
            { beforeKey: room({ x: 440, y: 160 }), afterKey: room(HOME) },
            { localInRoom: true, localUndone: true, peerReverted: false },
        ],
        [
            "a sideways drag still in the room",
            { beforeKey: room({ x: 440, y: 160 }), afterKey: room({ x: 440, y: 160 }) },
            { localInRoom: true, localUndone: false, peerReverted: false },
        ],
        [
            "our shape gone after the key",
            { beforeKey: room({ x: 400, y: 200 }), afterKey: room(null) },
            { localInRoom: true, localUndone: false, peerReverted: false },
        ],
        [
            "no drag of ours in the room",
            { beforeKey: room(HOME), afterKey: room(HOME) },
            { localInRoom: false, localUndone: false, peerReverted: false },
        ],
        [
            "the peer's change taken back",
            { beforeKey: room({ x: 400, y: 200 }), afterKey: room({ x: 400, y: 200 }, false) },
            { localInRoom: true, localUndone: false, peerReverted: true },
        ],
        [
            "both taken back",
            { beforeKey: room({ x: 400, y: 200 }), afterKey: room(HOME, false) },
            { localInRoom: true, localUndone: true, peerReverted: true },
        ],
        [
            "a peer's change that was gone before the key",
            {
                beforeKey: room({ x: 400, y: 200 }, false),
                afterKey: room({ x: 400, y: 200 }, false),
            },
            { localInRoom: true, localUndone: false, peerReverted: false },
        ],
    ])("tells %s", (_name, { beforeKey, afterKey }, effect) => {
        expect(
            undoEffect({ beforeOwnEdit: room(HOME), beforeKey, afterKey }, OURS, peerChangeIn),
        ).toEqual(effect);
    });
});

describe("isOutsideChangeResetHint", () => {
    it.each([
        ["Undo history was reset by a change made outside this editor.", true],
        ["  Undo history was reset by a change made outside this editor.\n", true],
        ["Undo history was reset when this editor was hidden or reloaded.", false],
        ["", false],
        [null, false],
    ])("reads %j", (hint, outsideChange) => {
        expect(isOutsideChangeResetHint(hint)).toBe(outsideChange);
    });
});
