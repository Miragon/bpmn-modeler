import { readModuleCode } from "@miragon/architecture-testing";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ModuleCode } from "../../domain/moveOnlyChanges";
import type { ScriptSources } from "../../port/ScriptSources";

export class EngineScriptSources implements ScriptSources {
    readWorkingTree(repoRoot: string, paths: readonly string[]): readonly ModuleCode[] {
        return paths.map((path) => this.parse(path, readFileSync(join(repoRoot, path), "utf8")));
    }

    parse(path: string, text: string): ModuleCode {
        return readModuleCode(path, text);
    }
}
