import { describe, expect, it } from "vitest";

import { boxContour, routeContour } from "./contour";

const at = (...points: [number, number][]) => points.map(([x, y]) => ({ x, y }));

/** Rounded and without a negative zero, which `toEqual` tells apart. */
const rounded = (points: { x: number; y: number }[]) =>
    points.map(({ x, y }) => ({
        x: Math.round(x * 100) / 100 + 0,
        y: Math.round(y * 100) / 100 + 0,
    }));

describe("boxContour", () => {
    it("runs clockwise from the top left, the distance outside the shape", () => {
        expect(boxContour({ x: 100, y: 50, width: 40, height: 20 }, 10)).toEqual(
            at([90, 40], [150, 40], [150, 80], [90, 80]),
        );
    });
});

describe("routeContour", () => {
    it.each<{ name: string; waypoints: [number, number][]; contour: [number, number][] }>([
        {
            name: "closes around a straight line, its ends included",
            waypoints: [
                [0, 0],
                [100, 0],
            ],
            contour: [
                [-5, -5],
                [105, -5],
                [105, 5],
                [-5, 5],
            ],
        },
        {
            name: "keeps the distance on both sides of a bend",
            waypoints: [
                [0, 0],
                [100, 0],
                [100, 50],
            ],
            contour: [
                [-5, -5],
                [105, -5],
                [105, 55],
                [95, 55],
                [95, 5],
                [-5, 5],
            ],
        },
        {
            name: "keeps the distance where a slanted line bends",
            waypoints: [
                [0, 20],
                [30, 60],
                [70, 90],
            ],
            contour: [
                [1, 13],
                [33.57, 56.43],
                [77, 89],
                [71, 97],
                [26.43, 63.57],
                [-7, 19],
            ],
        },
        {
            name: "skips a repeated waypoint",
            waypoints: [
                [0, 0],
                [0, 0],
                [100, 0],
                [100, 0],
            ],
            contour: [
                [-5, -5],
                [105, -5],
                [105, 5],
                [-5, 5],
            ],
        },
        {
            name: "cuts a sharp corner off instead of running far beyond it",
            waypoints: [
                [0, 0],
                [100, 0],
                [0, 0],
            ],
            contour: [
                [-5, -5],
                [100, -5],
                [100, 5],
                [-5, 5],
                [-5, -5],
                [100, -5],
                [100, 5],
                [-5, 5],
            ],
        },
    ])("$name", ({ waypoints, contour }) => {
        expect(rounded(routeContour(at(...waypoints), 5))).toEqual(at(...contour));
    });

    it.each<{ name: string; waypoints: [number, number][] }>([
        { name: "no waypoint", waypoints: [] },
        {
            name: "one place",
            waypoints: [
                [3, 4],
                [3, 4],
            ],
        },
    ])("is empty for $name", ({ waypoints }) => {
        expect(routeContour(at(...waypoints), 5)).toEqual([]);
    });
});
