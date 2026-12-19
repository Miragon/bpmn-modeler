import { describe, expect, it } from "vitest";

import { readFunctionBodies } from "./functionBodies";
import { readStatementLists } from "./statementLists";

function shapesOf(statements: string): string[] {
    const [list] = readStatementLists("a.ts", `function f(a, b) {\n${statements}\n}`);
    return list.statements.map(({ shape }) => shape);
}

describe("readStatementLists", () => {
    it("lists the statements of every block and clause inside a function, with the functions around it", () => {
        const source = [
            "const top = 1;",
            "if (top) { top; }",
            "function outer(a) {",
            "    const b = a;",
            "    if (b) {",
            "        return b;",
            "    }",
            "    const inner = () => {",
            "        switch (a) {",
            "            case 1:",
            "                a();",
            "                break;",
            "            default:",
            "                b();",
            "        }",
            "    };",
            "    return inner;",
            "}",
            "namespace N { const inside = 1; }",
            "class Holder { static { top; } }",
            "const expression = (a) => a;",
            "const last = () => { return 1; };",
        ].join("\n");

        expect(
            readStatementLists("a.ts", source).map(({ enclosing, statements }) => ({
                enclosing,
                lines: statements.map(({ line }) => line),
            })),
        ).toEqual([
            { enclosing: [0], lines: [4, 5, 8, 17] },
            { enclosing: [0], lines: [6] },
            { enclosing: [0, 1], lines: [9] },
            { enclosing: [0, 1], lines: [11, 12] },
            { enclosing: [0, 1], lines: [14] },
            { enclosing: [3], lines: [22] },
        ]);
        expect(readFunctionBodies("a.ts", source).map(({ name }) => name)).toEqual([
            "outer",
            "inner",
            "expression",
            "last",
        ]);
    });

    it.each([
        ["a plain statement", "return a;", [1]],
        ["an if with a block", "if (a) { b(); }", [2]],
        ["an if with an else", "if (a) { b(); } else { a(); b(); }", [4]],
        ["a loop", "for (const c of a) { if (c) { continue; } b(c); }", [4]],
        ["a callback's statements", "a.forEach((c) => { b(c); return c; });", [3]],
        ["a local function and class", "function g() { return a; }\nclass C {}", [2, 1]],
        ["an empty statement", ";", [0]],
        ["a try", "try { a(); } catch { b(); } finally { a(); }", [4]],
    ])("counts the statements of %s", (_, statements, counts) => {
        const [list] = readStatementLists("a.ts", `function f(a, b) {\n${statements}\n}`);

        expect(list.statements.map((statement) => statement.statements)).toEqual(counts);
    });

    it.each([
        ["the names of locals", "const c = a.size;", "const other = b.size;"],
        ["a called function", "one(a);", "two(a);"],
        ["the namespace of a type", "const c = a as one.Kind;", "const c = a as two.Kind;"],
        ["comments and layout", "return a.size;", "return a // own\n    .size;"],
    ])("gives one shape to statements that differ in %s", (_, left, right) => {
        expect(shapesOf(left)).toEqual(shapesOf(right));
    });

    it("compares the text of markup, not its layout", () => {
        const shapeOf = (markup: string): string =>
            readStatementLists("a.tsx", `function f() {\n    return ${markup};\n}`)[0].statements[0]
                .shape;

        expect(shapeOf("<p>one  text</p>")).toBe(shapeOf("<p>\n        one text\n    </p>"));
        expect(shapeOf("<p>one text</p>")).not.toBe(shapeOf("<p>other text</p>"));
    });

    it.each([
        ["a string", 'return "one";', 'return "two";'],
        ["a number", "return a + 1;", "return a + 2;"],
        ["a template's text", "return `one ${a}`;", "return `two ${a}`;"],
        ["a pattern", "return /one/.test(a);", "return /two/.test(a);"],
        ["a property", "return a.size;", "return a.length;"],
        ["a type", "const c = a as string;", "const c = a as number;"],
        ["a type of one namespace", "const c = a as kinds.One;", "const c = a as kinds.Two;"],
        ["let and const", "let c = a;", "const c = a;"],
    ])("gives two shapes to statements that differ in %s", (_, left, right) => {
        expect(shapesOf(left)).not.toEqual(shapesOf(right));
    });
});
