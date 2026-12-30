import type { Peer, PeerUser } from "@miragon/bpmn-modeler-types/domain";
import { describe, expect, it } from "vitest";

import { nameAnchor, presencePlan } from "./presencePlan";

const user = (name: string): PeerUser => ({ name, color: "#0e7490", colorSlot: 1, kind: "agent" });

const peer = (name: string, selection?: string[]): Peer => ({
    clientId: 1,
    user: user(name),
    ...(selection && { canvas: { cursor: null, selection } }),
});

const shown = (id: string): boolean => id.startsWith("shown");

describe("presencePlan", () => {
    it("outlines each element the view shows and drops the ids it does not know", () => {
        expect(presencePlan([peer("Ada", ["shown_1", "gone", "shown_2"])], shown)).toEqual({
            outlined: [
                {
                    clientId: 1,
                    user: user("Ada"),
                    outlines: [
                        { elementId: "shown_1", rank: 0, outermost: 0 },
                        { elementId: "shown_2", rank: 0, outermost: 0 },
                    ],
                },
            ],
            listed: [],
        });
    });

    it.each([
        { name: "published no canvas", selection: undefined },
        { name: "marks nothing", selection: [] },
        { name: "works only on elements the view does not show", selection: ["elsewhere"] },
    ])("lists a peer that $name", ({ selection }) => {
        expect(presencePlan([peer("Ada", selection)], shown)).toEqual({
            outlined: [],
            listed: [user("Ada")],
        });
    });

    it("nests the outlines of the peers on one element in snapshot order", () => {
        const { outlined } = presencePlan(
            [peer("Ada", ["shown_1"]), peer("Bo", ["shown_2", "shown_1"]), peer("Cy", ["shown_1"])],
            shown,
        );
        expect(outlined.map(({ outlines }) => outlines)).toEqual([
            [{ elementId: "shown_1", rank: 0, outermost: 2 }],
            [
                { elementId: "shown_2", rank: 0, outermost: 0 },
                { elementId: "shown_1", rank: 1, outermost: 2 },
            ],
            [{ elementId: "shown_1", rank: 2, outermost: 2 }],
        ]);
    });

    it("outlines an id named twice once", () => {
        const { outlined } = presencePlan([peer("Ada", ["shown_1", "shown_1"])], shown);
        expect(outlined[0]!.outlines).toEqual([{ elementId: "shown_1", rank: 0, outermost: 0 }]);
    });

    it("keeps two peers with the same client id apart", () => {
        const { outlined, listed } = presencePlan([peer("Ada", ["shown_1"]), peer("Bo")], shown);
        expect(outlined.map((entry) => entry.user.name)).toEqual(["Ada"]);
        expect(listed.map(({ name }) => name)).toEqual(["Bo"]);
    });
});

describe("nameAnchor", () => {
    const VIEW = { x: 0, y: 0, width: 100, height: 100 };
    const box = (x: number, y: number, rank = 0) => ({
        rank,
        contour: [
            { x, y },
            { x: x + 10, y },
            { x: x + 10, y: y + 10 },
            { x, y: y + 10 },
        ],
    });

    it("is the topmost point of the contour, the left one of two, with the outline's rank", () => {
        const contour = [
            { x: 40, y: 60 },
            { x: 30, y: 20 },
            { x: 20, y: 20 },
        ];
        expect(nameAnchor([{ contour, rank: 2 }], VIEW)).toEqual({ x: 20, y: 20, rank: 2 });
    });

    it.each([
        {
            name: "the first outline in view",
            outlines: [box(-50, 20), box(30, 20, 1), box(60, 60)],
            anchor: { x: 30, y: 20, rank: 1 },
        },
        {
            name: "one on the view's far corner over one right of it",
            outlines: [box(101, 0), box(100, 100)],
            anchor: { x: 100, y: 100, rank: 0 },
        },
        {
            name: "one on the view's near corner over one left of it",
            outlines: [box(-1, 0), box(0, 0)],
            anchor: { x: 0, y: 0, rank: 0 },
        },
        {
            name: "one in view over one above it",
            outlines: [box(20, -5), box(20, 40)],
            anchor: { x: 20, y: 40, rank: 0 },
        },
        {
            name: "one in view over one below it",
            outlines: [box(20, 105), box(20, 40)],
            anchor: { x: 20, y: 40, rank: 0 },
        },
        {
            name: "the first outline when none is in view",
            outlines: [box(-50, 20), box(200, 20)],
            anchor: { x: -50, y: 20, rank: 0 },
        },
        {
            name: "past an outline without a line",
            outlines: [{ contour: [], rank: 0 }, box(20, 20, 1)],
            anchor: { x: 20, y: 20, rank: 1 },
        },
    ])("picks $name", ({ outlines, anchor }) => {
        expect(nameAnchor(outlines, VIEW)).toEqual(anchor);
    });

    it("is undefined without an outline", () => {
        expect(nameAnchor([], VIEW)).toBeUndefined();
        expect(nameAnchor([{ contour: [], rank: 0 }], VIEW)).toBeUndefined();
    });
});
