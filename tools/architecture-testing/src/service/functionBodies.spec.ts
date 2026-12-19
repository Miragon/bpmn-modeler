import { describe, expect, it } from "vitest";

import { readFunctionBodies } from "./functionBodies";

function shapeOf(source: string): string | undefined {
    return readFunctionBodies("a.ts", source)[0]?.shape;
}

function nodesOf(source: string): number | undefined {
    return readFunctionBodies("a.ts", source)[0]?.nodes;
}

describe("readFunctionBodies", () => {
    it.each([
        [
            "the names of locals and parameters",
            "function f(a) { const b = a.size; return b; }",
            "function g(x, unused) { const y = x.size; return y; }",
        ],
        [
            "string and number literals",
            'function f(a) { return a ? "yes" : 1; }',
            "function f(a) { return a ? `no` : 20n; }",
        ],
        [
            "the text of a template",
            "function f(a) { return `x${a}y${a}`; }",
            "function f(a) { return `${a} and ${a} more`; }",
        ],
        [
            "a regular expression",
            "function f(a) { return /a+/.test(a); }",
            "function f(a) { return /b*/g.test(a); }",
        ],
        [
            "shorthand properties",
            "function f(a, b) { return { a, b }; }",
            "function f(c, d) { return { c, d }; }",
        ],
        [
            "comments and layout",
            "function f(a) { return a.size; }",
            "function f(a) {\n    // the size\n    return a /* own */ .size;\n}",
        ],
        [
            "a called function",
            "function f(a) { return one(a); }",
            "function f(a) { return two(a); }",
        ],
        [
            "a type's name",
            "function f(a) { return a as One; }",
            "function f(a) { return a as Two; }",
        ],
    ])("gives one shape to bodies that differ in %s", (_, left, right) => {
        expect(shapeOf(left)).toBeDefined();
        expect(shapeOf(left)).toBe(shapeOf(right));
    });

    it.each([
        [
            "a property read",
            "function f(a) { return a.size; }",
            "function f(a) { return a.length; }",
        ],
        [
            "a property key",
            "function f(a) { return { id: a }; }",
            "function f(a) { return { key: a }; }",
        ],
        [
            "a destructured key",
            "function f(a) { const { id: b } = a; return b; }",
            "function f(a) { const { key: b } = a; return b; }",
        ],
        ["a private name", "function f(a) { return a.#one; }", "function f(a) { return a.#two; }"],
        ["a binary operator", "function f(a) { return a + 1; }", "function f(a) { return a - 1; }"],
        ["a prefix operator", "function f(a) { return !a; }", "function f(a) { return -a; }"],
        ["a postfix operator", "function f(a) { a++; }", "function f(a) { a--; }"],
        [
            "let and const",
            "function f(a) { let b = a; return b; }",
            "function f(a) { const b = a; return b; }",
        ],
        [
            "a keyword type",
            "function f(a) { const b: string = a; return b; }",
            "function f(a) { const b: number = a; return b; }",
        ],
        [
            "a type operator",
            "function f(a) { return a as keyof T; }",
            "function f(a) { return a as readonly T; }",
        ],
        ["a keyword value", "function f() { return true; }", "function f() { return false; }"],
        ["an optional chain", "function f(a) { return a.b; }", "function f(a) { return a?.b; }"],
        [
            "a meta property",
            "function f() { return new.target; }",
            "function f() { return import.meta; }",
        ],
        [
            "a heritage keyword",
            "function f(a) { return class extends a {}; }",
            "function f(a) { return class implements a {}; }",
        ],
        ["a statement more", "function f(a) { return a; }", "function f(a) { a(); return a; }"],
    ])("gives two shapes to bodies that differ in %s", (_, left, right) => {
        expect(shapeOf(left)).toBeDefined();
        expect(shapeOf(left)).not.toBe(shapeOf(right));
    });

    it("gives one shape to JSX that differs in its text and tags, another to a renamed attribute", () => {
        const read = (source: string) => readFunctionBodies("a.tsx", source)[0]?.shape;
        const shape = read("const f = (a) => <p id={a}>one</p>;");

        expect(shape).toBeDefined();
        expect(read("const f = (b) => <li id={b}>two words</li>;")).toBe(shape);
        expect(read("const f = (a) => <p title={a}>one</p>;")).not.toBe(shape);
    });

    it.each([
        ["an expression body", "const f = (a) => a + 1;", 4],
        ["a block body", "function f(a) { return a; }", 3],
        ["a type annotation left out", "function f(a) { const b: Map<string, T[]> = a; }", 6],
        ["a type assertion left out", "const f = (a) => (a as unknown as T[]).length;", 6],
        ["type arguments left out", "const f = (a) => a<string, T>(1);", 3],
        ["a type parameter left out", "const f = (a) => <T extends object>(b: T) => a;", 5],
        ["a heritage expression counted", "const f = (a) => class extends a {};", 4],
    ])("counts the nodes of %s", (_, source, nodes) => {
        expect(nodesOf(source)).toBe(nodes);
    });

    it("lists every function with a body in source order, named, with the functions around it", () => {
        const source = [
            "export function outer(a) {",
            "    const inner = (b) => {",
            "        return [b].map(function (c) { return c; });",
            "    };",
            "    return inner(a);",
            "}",
            "class Holder {",
            "    constructor() { this.a = 1; }",
            "    get size() { return this.a; }",
            "    set size(a) { this.a = a; }",
            "    read() { return this.a; }",
            "    held = () => this.a;",
            "}",
            "const table = { key: () => 1, method() { return 2; } };",
        ].join("\n");

        expect(
            readFunctionBodies("a.ts", source).map(({ name, line, enclosing }) => ({
                name,
                line,
                enclosing,
            })),
        ).toEqual([
            { name: "outer", line: 1, enclosing: [] },
            { name: "inner", line: 2, enclosing: [0] },
            { name: "anonymous", line: 3, enclosing: [0, 1] },
            { name: "constructor", line: 8, enclosing: [] },
            { name: "size", line: 9, enclosing: [] },
            { name: "size", line: 10, enclosing: [] },
            { name: "read", line: 11, enclosing: [] },
            { name: "held", line: 12, enclosing: [] },
            { name: "key", line: 14, enclosing: [] },
            { name: "method", line: 14, enclosing: [] },
        ]);
    });

    it.each([
        ["an overload signature", "function f(a: string): void;"],
        ["an abstract method", "abstract class A { abstract read(): void; }"],
        ["a declared function", "declare function f(): void;"],
        ["a method signature", "interface A { read(): void; }"],
        ["a function type", "type F = (a: string) => void;"],
    ])("lists no body for %s", (_, source) => {
        expect(readFunctionBodies("a.ts", source)).toEqual([]);
    });
});
