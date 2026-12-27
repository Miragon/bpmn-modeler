import type { Peer } from "@miragon/bpmn-modeler-types/domain";
import { describe, expect, it } from "vitest";

import { diagramPoint, onlyPointersMoved, pointerOf, standsAtPointer } from "./pointer";

type Cursor = NonNullable<Peer["canvas"]>["cursor"];

const ADA: Peer = {
    clientId: 1,
    user: { name: "Ada", color: "#0e7490", colorSlot: 1, kind: "human" },
    canvas: { cursor: { x: 1, y: 2 }, selection: ["Task_1"] },
};
const BO: Peer = { ...ADA, clientId: 2, user: { ...ADA.user, name: "Bo" } };
const { canvas: _none, ...NO_CANVAS } = ADA;

const at = (cursor: Cursor, peer: Peer = ADA): Peer => ({
    ...peer,
    canvas: { selection: peer.canvas!.selection, cursor },
});

describe("diagramPoint", () => {
    it.each([
        {
            name: "the corner of a view at rest",
            screen: { x: 0, y: 0 },
            view: { left: 0, top: 0, x: 0, y: 0, scale: 1 },
            point: { x: 0, y: 0 },
        },
        {
            name: "a canvas away from the page's corner",
            screen: { x: 130, y: 75 },
            view: { left: 30, top: 25, x: 0, y: 0, scale: 1 },
            point: { x: 100, y: 50 },
        },
        {
            name: "a view scrolled and zoomed out",
            screen: { x: 100, y: 50 },
            view: { left: 0, top: 0, x: -20, y: 10, scale: 0.5 },
            point: { x: 180, y: 110 },
        },
        {
            name: "more digits than a pointer needs",
            screen: { x: 10, y: 20 },
            view: { left: 0, top: 0, x: 0, y: 0, scale: 3 },
            point: { x: 3.3, y: 6.7 },
        },
    ])("reads $name", ({ screen, view, point }) => {
        expect(diagramPoint(screen, view)).toEqual(point);
    });
});

describe("onlyPointersMoved", () => {
    it.each([
        { name: "a pointer moves", after: [at({ x: 5, y: 5 }), BO] },
        { name: "a pointer leaves", after: [at(null), BO] },
        { name: "nothing changes", after: [ADA, BO] },
    ])("holds when $name", ({ after }) => {
        expect(onlyPointersMoved([ADA, BO], after)).toBe(true);
    });

    it.each([
        { name: "a peer comes", after: [ADA, BO, { ...BO, clientId: 3 }] },
        { name: "a peer goes", after: [ADA] },
        { name: "the peers change their order", after: [BO, ADA] },
        { name: "another client takes a peer's place", after: [{ ...ADA, clientId: 9 }, BO] },
        { name: "a peer is renamed", after: [{ ...ADA, user: { ...ADA.user, name: "A" } }, BO] },
        {
            name: "a peer selects something else",
            after: [{ ...ADA, canvas: { cursor: { x: 1, y: 2 }, selection: ["Task_2"] } }, BO],
        },
        { name: "a peer withdraws its canvas", after: [NO_CANVAS, BO] },
    ])("does not hold when $name", ({ after }) => {
        expect(onlyPointersMoved([ADA, BO], after)).toBe(false);
    });
});

describe("pointerOf", () => {
    it.each([
        { name: "a pointer on the canvas", peer: ADA, pointer: { x: 1, y: 2 } },
        { name: "one at the origin", peer: at({ x: 0, y: 0 }), pointer: { x: 0, y: 0 } },
        { name: "none off the canvas", peer: at(null), pointer: undefined },
        { name: "none without a canvas", peer: NO_CANVAS, pointer: undefined },
        { name: "none without a finite x", peer: at({ x: NaN, y: 0 }), pointer: undefined },
        { name: "none without a finite y", peer: at({ x: 0, y: Infinity }), pointer: undefined },
    ])("is $name", ({ peer, pointer }) => {
        expect(pointerOf(peer)).toEqual(pointer);
    });
});

describe("standsAtPointer", () => {
    const VIEW = { x: 0, y: 0, width: 100, height: 50 };

    it.each([
        { name: "the pointer is in view", pointer: { x: 50, y: 25 }, expected: true },
        { name: "the pointer is out of view", pointer: { x: 101, y: 25 }, expected: false },
        { name: "there is no pointer", pointer: undefined, expected: false },
    ])("is $expected for a name when $name", ({ pointer, expected }) => {
        expect(standsAtPointer(pointer, VIEW)).toBe(expected);
    });
});
