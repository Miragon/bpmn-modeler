import { describe, expect, it } from "vitest";

import { readTypeAliasBodies } from "./typeAliasBodies";

function shapeOf(source: string): string | undefined {
    return readTypeAliasBodies("a.ts", source)[0]?.shape;
}

describe("readTypeAliasBodies", () => {
    it.each([
        [
            "the alias's name",
            "type Reveal = { id: string; at: Place };",
            "type RevealPayload = { id: string; at: Place };",
        ],
        [
            "the names of its type parameters",
            "type Table<K extends string, V> = { [Key in K]: V | Table<K, V> };",
            "type Lookup<Name extends string, Value> = { [Key in Name]: Value | Lookup<Name, Value> };",
        ],
        [
            "a type parameter's constraint and default",
            "type Box<T extends object = Base> = { value: T };",
            "type Box<T> = { value: T };",
        ],
        [
            "comments and layout",
            "type A = { id: string; at: Place };",
            "type A = {\n    /** The id. */\n    id: string;\n    at: Place;\n};",
        ],
    ])("gives one shape to aliases that differ in %s", (_, left, right) => {
        expect(shapeOf(left)).toBeDefined();
        expect(shapeOf(left)).toBe(shapeOf(right));
    });

    it.each([
        ["a referenced type", "type A = { at: Place };", "type A = { at: Position };"],
        ["a member's name", "type A = { at: Place };", "type A = { to: Place };"],
        ["a literal", 'type A = { kind: "one" };', 'type A = { kind: "two" };'],
        ["an optional member", "type A = { at: Place };", "type A = { at?: Place };"],
        ["a keyword", "type A = { at: string };", "type A = { at: number };"],
        ["a type operator", "type A = keyof Place;", "type A = readonly Place;"],
        [
            "the number of type parameters",
            "type A<T> = { at: Place };",
            "type A<T, U> = { at: Place };",
        ],
        ["which type parameter is used", "type A<T, U> = { at: T };", "type A<T, U> = { at: U };"],
        [
            "a parameter against a type of that name",
            "type A<T> = { at: T };",
            "type A = { at: T };",
        ],
        ["itself against another type", "type A = { next: A };", "type A = { next: B };"],
    ])("gives two shapes to aliases that differ in %s", (_, left, right) => {
        expect(shapeOf(left)).toBeDefined();
        expect(shapeOf(left)).not.toBe(shapeOf(right));
    });

    it("lists every alias in source order with its line and the nodes of its type", () => {
        const source = [
            "export type Id = string;",
            "namespace N {",
            "    type Pair = [left: Id, right: Id];",
            "}",
            "function f() {",
            "    type Local = { at: Id };",
            "}",
        ].join("\n");

        expect(
            readTypeAliasBodies("a.ts", source).map(({ name, line, nodes }) => ({
                name,
                line,
                nodes,
            })),
        ).toEqual([
            { name: "Id", line: 1, nodes: 1 },
            { name: "Pair", line: 3, nodes: 9 },
            { name: "Local", line: 6, nodes: 5 },
        ]);
    });

    it.each([
        ["a union of string literals", 'type A = "one" | "two";', true],
        ["one string literal", 'type A = "one";', true],
        ["a union with another member", 'type A = "one" | undefined;', false],
        ["a union of number literals", "type A = 1 | 2;", false],
        ["a template literal type", "type A = `one` | `two-${string}`;", false],
        ["a type literal", 'type A = { kind: "one" };', false],
    ])("reads %s as string literals only: %s", (_, source, stringLiteralsOnly) => {
        expect(readTypeAliasBodies("a.ts", source)[0]?.stringLiteralsOnly).toBe(stringLiteralsOnly);
    });
});
