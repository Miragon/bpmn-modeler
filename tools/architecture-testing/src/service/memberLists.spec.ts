import { describe, expect, it } from "vitest";

import { readMemberLists } from "./memberLists";

describe("readMemberLists", () => {
    it("reads an interface's members as written, once each, without comments, layout and readonly", () => {
        const source = [
            "// A target.",
            "export interface Target {",
            "    /** Its id. */",
            "    readonly id: string;",
            "    name?: string, // shown",
            "    url: `http://${string}` | '//';",
            "    tags:",
            "        | readonly   string[]",
            "        | undefined",
            "    read(key: string): void;",
            "    at: /* where */ Place;",
            "    id: string;",
            "    [key: string]: unknown;",
            "    (call: number): void",
            "}",
        ].join("\n");

        expect(readMemberLists("a.ts", source)).toEqual([
            {
                line: 2,
                name: "Target",
                members: [
                    "id: string",
                    "name?: string",
                    "url: `http://${string}` | '//'",
                    "tags: | readonly string[] | undefined",
                    "read(key: string): void",
                    "at: Place",
                    "[key: string]: unknown",
                    "(call: number): void",
                ],
                relatedNames: [],
            },
        ]);
    });

    it.each([
        ["an alias of a type literal", "type A = { a: string; b: number };", "A", []],
        ["a type literal in parentheses", "type A = ({ a: string; b: number });", "A", []],
        [
            "a part of an alias's intersection",
            "type A = Base & { a: string; b: number } & Pick<Other, 'x'>;",
            "A",
            ["Base", "Pick", "Other"],
        ],
        [
            "a part of a nested intersection",
            "type A = (Base & { a: string; b: number }) & Other;",
            "A",
            ["Other", "Base"],
        ],
    ])("names %s after the alias", (_, source, name, relatedNames) => {
        expect(readMemberLists("a.ts", source)).toEqual([
            { line: 1, name, members: ["a: string", "b: number"], relatedNames },
        ]);
    });

    it.each([
        ["a type argument", "type A = Readonly<{ a: string; b: number }>;"],
        ["a member of a union", "type A = { a: string; b: number } | undefined;"],
        ["a parameter's type", "function f(options: { a: string; b: number }): void {}"],
        ["an array's element", "let list: { a: string; b: number }[];"],
    ])("leaves a type literal that is %s unnamed", (_, source) => {
        expect(readMemberLists("a.ts", source)).toEqual([
            { line: 1, members: ["a: string", "b: number"], relatedNames: [] },
        ]);
    });

    it("names what an interface extends and what an unnamed type literal is intersected with", () => {
        const source = [
            "interface A extends Base, Omit<Wide, 'x'> { a: string }",
            "function f(options: Defaults & { b: number }): void {}",
        ].join("\n");

        expect(readMemberLists("a.ts", source)).toEqual([
            { line: 1, name: "A", members: ["a: string"], relatedNames: ["Base", "Omit", "Wide"] },
            { line: 2, members: ["b: number"], relatedNames: ["Defaults"] },
        ]);
    });

    it("reads a type literal inside a member as a list of its own, after the one that holds it", () => {
        const source = ["interface A {", "    options: { a: string; b: number };", "}"].join("\n");

        expect(readMemberLists("a.ts", source)).toEqual([
            {
                line: 1,
                name: "A",
                members: ["options: { a: string; b: number }"],
                relatedNames: [],
            },
            { line: 2, members: ["a: string", "b: number"], relatedNames: [] },
        ]);
    });

    it.each([
        ["a class", "class A { a: string; b: number; }"],
        ["an object literal", "const a = { a: 'x', b: 1 };"],
        ["an enum", "enum A { a, b }"],
        ["a mapped type", "type A = { [K in Keys]: string };"],
    ])("reads no member list from %s", (_, source) => {
        expect(readMemberLists("a.ts", source)).toEqual([]);
    });
});
