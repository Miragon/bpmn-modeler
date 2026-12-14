import { HEXAGONAL_RULES } from "@miragon/architecture-testing";

import {
    defineFitnessFunction,
    type FitnessFunction,
    InsufficientHistory,
} from "../../fitness/domain/fitnessFunction";
import {
    CONVENTION_COVERAGE_GROUPS,
    conventionCoverageFindings,
} from "../domain/conventionCoverageFindings";
import type { RoleFolderSources } from "../port/RoleFolderSources";
import { CONVENTION_COVERAGE_EVIDENCE } from "./conventionCoverageEvidence";

export interface ConventionCoveragePorts {
    readonly sources: RoleFolderSources;
}

export function createConventionCoverageFitnessFunction({
    sources,
}: ConventionCoveragePorts): FitnessFunction {
    return defineFitnessFunction({
        id: "convention-coverage",
        version: 4,
        categories: { scope: "atomic", cadence: "triggered", result: "dynamic" },
        measures:
            'Code the role-folder convention does not cover, in every workspace whose manifest declares "architecture": "hexagonal". Each rule of HEXAGONAL_RULES runs without the exceptions the blocking architecture spec grants: a file outside every role folder and not directly in src/ or directly in an entry folder (src/features/), and a file whose imports contradict its folder, one finding per file and rule at its first offending import. A class whose implements clause names an interface declared in a port/ folder of any hexagonal workspace, sitting outside adapter/out/ and testing/, one finding per file at its first such class. A class that only services of its own workspace build with new, implementing only ports that workspace declares, and that no service of the workspace takes as a parameter typed by one of them or builds as a parameter\'s default, is a driving port, a handle the workspace hands out to a host, and is not reported; a class built anywhere else in a hexagonal workspace, or nowhere outside specs, or whose port a service receives, or that a service builds as a parameter\'s default however the parameter is typed or left untyped, implements a port a host or composition supplies. Read: tracked .ts, .tsx, .mts and .cts files under each workspace\'s src/, without specs, declaration files and files in a __fixtures__, __tests__, test or tests folder; an implemented interface and a constructed class are resolved through imports, barrels and the tsconfig.base.json path aliases.',
        reliesOn: {
            skill: "architecture",
            rule: "every file sits in its role folder; a class that implements a port sits in adapter/out/ or testing/, unless it is a handle only its own services build and none receives",
        },
        misses: [
            "What code does: a domain/ file full of orchestration, or a service/ that decides on raw data, imports nothing the rules forbid.",
            "A structural port implementation without an implements clause, such as an object literal typed by the port or a class that only matches its shape.",
            "Kotlin, and every workspace that declares no hexagonal architecture (the flat workspaces).",
            "Specs and test folders, which are not read, and so every import of a test folder from a read file: the import resolves to no file of the tree, so no rule checks it, not even “domain/ imports only domain/” (packages/bpmn-modeler/src/testing.ts, an entry that lent __fixtures__ modules to another workspace as a test kit while PR 2835 was open, until that PR moved the kit to testing/). A rule against such imports would also report the browser previews in adapter/out/, which import mock data on purpose.",
            "A test folder that holds role folders itself: apps/vscode-plugin/test/soak/ has its own domain/, port/, service/, adapter/ and composition/ (PRs 3063 and 3076), and no rule reads them, so a service/ there may import an adapter/.",
            "An adapter/out/ class that holds and calls a port it does not implement, as a constructor parameter or a field typed by the port: BpmnCrossingEditRules holds BpmnTextParserPort (PR 3052), although services and inbound adapters call a port and an outbound adapter implements one. No import contradicts its folder, since adapter/out/ may import port/.",
            "A domain/ file's import of another workspace's entry, such as mergeMarkLooks.ts of apps/bpmn-webview importing @miragon/bpmn-modeler-shared (PR 2809): the role-folder rules follow imports inside the workspace only; the repo-level architecture spec checks such an import for purity (rule 13), and this function does not.",
            "Rules a workspace's own architecture spec adds, such as contexts that meet only in kernel/: only that spec checks them, and a workspace with the same folders but no such rule is not read for them (3 files in packages/bpmn-modeler/src/kernel/ imported outside kernel/ at c65c2776, before that package's spec added the rule).",
            "A driven port's implementation that only services of its own workspace build, that no service receives as a parameter typed by the port and that no parameter's default builds: such as a field a service initializes itself (private readonly store = new FileStore()), a module-level singleton in service/, a default a service builds for a member of an options parameter whose own interface names the port, or a parameter typed by a related type with the class built elsewhere (reader?: Reader, then reader ?? new FileStore()), where the related type is the port's base interface, an alias of the port, an indexed access, an import() type or a type parameter constrained by the port. It reads as a driving port.",
            "A re-export renaming a name (export { A as B }): a construction of the class under the new name, and a parameter typed by the port under its new name, are not seen, so a class its services build that the composition also builds, or whose port a service receives, under such a name reads as a driving port.",
            "A construction in a workspace that declares no hexagonal architecture, such as a flat host app: a class its own services build and such a workspace builds too reads as a driving port.",
        ],
        reportsWrongly: [
            "Counts per rule, not per file: a file breaking two rules is two findings, so the count exceeds the number of files.",
            "A misplaced module directly in src/ or src/features/ is an entry by the convention, so it shows only at its importers, under “nothing imports an entry”.",
            "A driving handle that a composition, an entry, the test kit or an inbound adapter builds, such as a surface class a preset constructs, or whose port a service of its workspace takes as a parameter, reads as a supplied port and is reported.",
        ],
        evidence: CONVENTION_COVERAGE_EVIDENCE,
        groups: CONVENTION_COVERAGE_GROUPS,
        findFindings: ({ repoRoot }) => {
            const workspaces = sources.read(repoRoot);
            if (workspaces.length === 0) {
                throw new InsufficientHistory(
                    'no workspace manifest declares "architecture": "hexagonal"',
                );
            }
            return conventionCoverageFindings(workspaces, HEXAGONAL_RULES);
        },
    });
}
