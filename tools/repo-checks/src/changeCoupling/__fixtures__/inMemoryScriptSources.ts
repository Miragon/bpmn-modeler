import { readModuleCode } from "@miragon/architecture-testing";

import type { ModuleCode } from "../domain/moveOnlyChanges";
import type { ScriptSources } from "../port/ScriptSources";

/** A working-tree script without a given text reads as code no commit holds. */
export class InMemoryScriptSources implements ScriptSources {
    constructor(private readonly workingTree: Readonly<Record<string, string>> = {}) {}

    readWorkingTree(_repoRoot: string, paths: readonly string[]): readonly ModuleCode[] {
        return paths.map((path) =>
            this.parse(path, this.workingTree[path] ?? `"working tree: ${path}";`),
        );
    }

    parse(path: string, text: string): ModuleCode {
        return readModuleCode(path, text);
    }
}
