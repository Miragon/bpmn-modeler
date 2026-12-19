import { describe, expect, it } from "vitest";

import { msText, toTenthMs } from "./milliseconds";

describe("toTenthMs", () => {
    it.each([
        [1_020.04, 1_020],
        [1_020.06, 1_020.1],
        [-3.26, -3.3],
    ])("rounds %d to %d", (ms, rounded) => {
        expect(toTenthMs(ms)).toBe(rounded);
    });
});

describe("msText", () => {
    it.each([
        [1_021.94, "1021.9 ms"],
        [null, "-"],
    ])("prints %s as %j", (ms, text) => {
        expect(msText(ms)).toBe(text);
    });
});
