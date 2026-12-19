import { describe, expect, it } from "vitest";

import { sameLabel } from "./sameLabel";

describe("sameLabel", () => {
    it.each([
        ["Ship parcel 3", "Ship parcel\n3", true],
        ["Ship parcel 3", "Ship parcel 4", false],
        [null, "", true],
        [undefined, "Ship", false],
    ])("%j and %j: %s", (drawn, name, same) => {
        expect(sameLabel(drawn, name)).toBe(same);
    });
});
