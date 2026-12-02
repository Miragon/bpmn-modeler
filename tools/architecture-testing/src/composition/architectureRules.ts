import { isHostModule } from "../adapter/out/hostReach";
import type { ArchitectureRule } from "../domain/architectureRule";
import { FLAT_RULES } from "../domain/flatRules";
import { hexagonalRules } from "../domain/hexagonalRules";
import type { WorkspaceKind } from "../domain/workspaceKinds";

export const HEXAGONAL_RULES: readonly ArchitectureRule[] = hexagonalRules(isHostModule);

/** diagram-js modules follow the bpmn-js module layout, which has no role folders either. */
export const RULES_BY_KIND: Readonly<Record<WorkspaceKind, readonly ArchitectureRule[]>> = {
    "hexagonal": HEXAGONAL_RULES,
    "diagram-js": FLAT_RULES,
    "flat": FLAT_RULES,
};
