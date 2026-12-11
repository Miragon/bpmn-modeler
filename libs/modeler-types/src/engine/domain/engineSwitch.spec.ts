import { describe, expect, it } from "vitest";

import type { DetectedEngine } from "./engine";
import { type EngineSwitch, engineSwitchFor } from "./engineSwitch";

describe("engineSwitchFor", () => {
    it.each<{
        name: string;
        surface: DetectedEngine;
        text: DetectedEngine;
        readable?: boolean;
        decision: EngineSwitch;
    }>([
        { name: "the same engine", surface: "c7", text: "c7", decision: "keep" },
        { name: "no engine on both", surface: undefined, text: undefined, decision: "keep" },
        {
            name: "another engine, readability unknown",
            surface: "c7",
            text: "c8",
            decision: "checkReadable",
        },
        {
            name: "no engine named, readability unknown",
            surface: "c7",
            text: undefined,
            decision: "checkReadable",
        },
        {
            name: "another engine in a readable text",
            surface: "c7",
            text: "c8",
            readable: true,
            decision: "switch",
        },
        {
            name: "another engine in an unreadable text",
            surface: "c7",
            text: "c8",
            readable: false,
            decision: "keep",
        },
        {
            name: "no engine in an unreadable text",
            surface: "c8",
            text: undefined,
            readable: false,
            decision: "keep",
        },
        {
            name: "the same engine, even when unreadable",
            surface: "c7",
            text: "c7",
            readable: false,
            decision: "keep",
        },
    ])("$name: $decision", ({ surface, text, readable, decision }) => {
        expect(engineSwitchFor(surface, text, readable)).toBe(decision);
    });
});
