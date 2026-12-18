import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { TempGitRepository } from "../../../fitness/__fixtures__/tempGitRepository";
import { EngineScriptSources } from "./engineScriptSources";

let repository: TempGitRepository;

beforeEach(() => {
    repository = new TempGitRepository();
});

afterEach(() => {
    repository.remove();
});

describe("the engine's script sources", () => {
    it("reads each script's code from the working tree, without imports and comments", () => {
        repository.write("src/a.ts", 'import { b } from "./b";\n// why\nexport const a = b;\n');
        repository.write("src/c.ts", "run();\n");

        expect(
            new EngineScriptSources().readWorkingTree(repository.root, ["src/a.ts", "src/c.ts"]),
        ).toEqual([
            [{ names: ["a"], code: "export const a = b ;" }],
            [{ names: [], code: "run ( ) ;" }],
        ]);
    });

    it("parses a text as the script it names", () => {
        expect(new EngineScriptSources().parse("a.tsx", "const a = <b>c</b>;")).toEqual([
            { names: ["a"], code: "const a = < b > c </ b > ;" },
        ]);
    });
});
