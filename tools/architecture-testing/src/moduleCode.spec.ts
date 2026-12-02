import { describe, expect, it } from "vitest";

import { readModuleCode } from "./moduleCode";

describe("readModuleCode", () => {
    it.each([
        { form: "a named import", source: 'import { a } from "./a";' },
        { form: "a type import", source: 'import type { A } from "./a";' },
        { form: "a side-effect import", source: 'import "./a";' },
        { form: "an import-equals require", source: 'import a = require("./a");' },
        { form: "a re-export", source: 'export { a, b as c } from "./a";' },
        { form: "a type re-export", source: 'export type { A } from "./a";' },
        { form: "a star re-export", source: 'export * from "./a";' },
        { form: "a namespace re-export", source: 'export * as a from "./a";' },
        { form: "a comment", source: "// a\n/* b */" },
        { form: "an empty file", source: "" },
    ])("reads no code from $form", ({ source }) => {
        expect(readModuleCode("module.ts", source)).toEqual([]);
    });

    it.each([
        { form: "a function", source: "export function a() {}", names: ["a"] },
        { form: "a default function", source: "export default function a() {}", names: ["a"] },
        {
            form: "an anonymous default function",
            source: "export default function () {}",
            names: [],
        },
        { form: "a class", source: "class A {}", names: ["A"] },
        { form: "an interface", source: "export interface A {}", names: ["A"] },
        { form: "a type alias", source: "type A = string;", names: ["A"] },
        { form: "an enum", source: "enum A { B }", names: ["A"] },
        { form: "a namespace", source: "namespace A {}", names: ["A"] },
        { form: "a module declaration", source: 'declare module "a" {}', names: [] },
        { form: "a const list", source: "const a = 1, b = 2;", names: ["a", "b"] },
        {
            form: "a destructured const",
            source: "const { a, b: [, c, ...d] } = value;",
            names: ["a", "c", "d"],
        },
        { form: "an export list", source: "export { a };", names: [] },
        { form: "a call", source: "run();", names: [] },
        { form: "a namespace alias", source: "import A = B.C;", names: ["A"] },
    ])("names what $form declares", ({ source, names }) => {
        expect(readModuleCode("module.ts", source).map((statement) => statement.names)).toEqual([
            names,
        ]);
    });

    it("reads a statement's tokens, so comments and whitespace inside it do not count", () => {
        const plain = readModuleCode("module.ts", "function a() { return 1; }");
        const commented = readModuleCode(
            "module.ts",
            "/** Doc. */\nfunction a() {\n    // why\n    return /* one */ 1;\n}\n",
        );
        expect(commented).toEqual(plain);
        expect(plain).toEqual([{ names: ["a"], code: "function a ( ) { return 1 ; }" }]);
    });

    it.each([
        { form: "a string literal", left: 'const a = "x  y";', right: 'const a = "x y";' },
        { form: "a template's text", left: "const a = `${b}//c`;", right: "const a = `${b}`;" },
        { form: "a modifier", left: "export const a = 1;", right: "const a = 1;" },
    ])("keeps a change to $form", ({ left, right }) => {
        expect(readModuleCode("module.ts", left)).not.toEqual(readModuleCode("module.ts", right));
    });

    it("keeps the statements in source order", () => {
        expect(
            readModuleCode("module.ts", 'import { b } from "./b";\nconst a = b;\nrun(a);').map(
                ({ code }) => code,
            ),
        ).toEqual(["const a = b ;", "run ( a ) ;"]);
    });
});
