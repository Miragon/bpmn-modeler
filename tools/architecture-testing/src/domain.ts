/**
 * The pure part of `@miragon/architecture-testing` that repo-checks' `domain/` files
 * import: `domain/` modules only, so the repo spec reads it as a pure module.
 */
export type { ArchitectureRule } from "./domain/architectureRule";
export type { ClassImplementation } from "./domain/classImplementation";
export type { CodeStatement } from "./domain/codeStatement";
export {
    DECLARATION_FILE,
    isBuildConfig,
    isSpecOrSpecData,
    isTestOrDeclarationFile,
    isTypeScriptSource,
    SCRIPT_FILE,
    SPEC_FILE,
    TYPESCRIPT_FILE,
} from "./domain/fileKinds";
export type { ImportGraph } from "./domain/importGraph";
export { ENTRY_FOLDERS, roleOf } from "./domain/roleFolders";
export type { Role } from "./domain/roleFolders";
