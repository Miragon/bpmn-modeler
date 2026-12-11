import { describe, expect, it } from "vitest";

import {
    fetchRefspecOf,
    mergeItemLabel,
    parseDesignIqStateSpec,
    stateLabel,
} from "./designIqState";

describe("parseDesignIqStateSpec", () => {
    it.each([
        [".", { kind: "checkout" }],
        ["main", { kind: "ref", ref: "main", mergeItems: [] }],
        [
            "main+531+532",
            {
                kind: "ref",
                ref: "main",
                mergeItems: [
                    { kind: "pullRequest", number: 531 },
                    { kind: "pullRequest", number: 532 },
                ],
            },
        ],
        [
            "v5.21.0+peterhnm/vscode-save-modified-since-522",
            {
                kind: "ref",
                ref: "v5.21.0",
                mergeItems: [{ kind: "branch", name: "peterhnm/vscode-save-modified-since-522" }],
            },
        ],
        [
            "bb7182e+531",
            {
                kind: "ref",
                ref: "bb7182e",
                mergeItems: [{ kind: "pullRequest", number: 531 }],
            },
        ],
    ])("reads %s", (text, expected) => {
        expect(parseDesignIqStateSpec(text)).toEqual(expected);
    });

    it.each(["", "+531", "main+", "main++531", "main+0", "main+a b", "main;rm"])(
        "refuses %j",
        (text) => {
            expect(parseDesignIqStateSpec(text)).toHaveProperty("error");
        },
    );
});

describe("fetchRefspecOf", () => {
    it.each([
        [{ kind: "pullRequest", number: 531 } as const, "pull/531/head"],
        [{ kind: "branch", name: "peterhnm/x" } as const, "peterhnm/x"],
    ])("fetches %j as %s", (item, refspec) => {
        expect(fetchRefspecOf(item)).toBe(refspec);
    });
});

describe("mergeItemLabel", () => {
    it.each([
        [{ kind: "pullRequest", number: 531 } as const, "#531"],
        [{ kind: "branch", name: "peterhnm/x" } as const, "peterhnm/x"],
    ])("names %j %s", (item, label) => {
        expect(mergeItemLabel(item)).toBe(label);
    });
});

describe("stateLabel", () => {
    it.each([
        [".", "checkout"],
        ["main", "main"],
        ["main+531+532", "main+531+532"],
        ["v5.21.0+peterhnm/x", "v5.21.0+peterhnm-x"],
    ])("labels %s as %s, safe for a folder name", (text, label) => {
        const spec = parseDesignIqStateSpec(text);
        if ("error" in spec) throw new Error(spec.error);
        expect(stateLabel(spec)).toBe(label);
    });
});
