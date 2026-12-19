import type { ModuleCode } from "../domain/moveOnlyChanges";

export interface ScriptSources {
    /** Each script's code in the working tree, in order. */
    readWorkingTree(repoRoot: string, paths: readonly string[]): readonly ModuleCode[];
    /** The code of a script's text, such as one read from a commit. */
    parse(path: string, text: string): ModuleCode;
}
