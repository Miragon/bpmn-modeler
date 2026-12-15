import { defineFitnessFunction, type FitnessFunction } from "../../fitness/domain/fitnessFunction";
import { CLONE_GROUPS, cloneFindings } from "../domain/cloneFindings";
import type { CloneSources } from "../port/CloneSources";
import { CLONE_DETECTION_EVIDENCE } from "./cloneDetectionEvidence";

export interface CloneDetectionPorts {
    readonly sources: CloneSources;
}

export function createCloneDetectionFitnessFunction({
    sources,
}: CloneDetectionPorts): FitnessFunction {
    return defineFitnessFunction({
        id: "clone-detection",
        version: 1,
        categories: { scope: "atomic", cadence: "triggered", result: "static" },
        measures:
            "Code and type declarations written twice, compared as syntax in the script files repeated-value-sets reads (tracked, no spec, test folder, declaration file or build config) without the files .gitattributes marks linguist-generated. Four kinds, one row per group of copies at its first occurrence, naming the others. Function bodies: the bodies of functions, methods, accessors, constructors and arrow functions with 30 or more syntax nodes, type annotations not counted, that are equal once identifiers and literals are erased; property names and type annotations are compared. Reported where the functions lie in two or more workspaces; a group inside the functions of a larger group is left out. Restated members: two interfaces or type literals in different files, where every member of the one with fewer members is written in the other with the same name, `?` and type text and they share 3 or more; comments, layout and `readonly` are not compared, and a declaration that names the other in `extends` or an intersection is no copy. Pairs that share a declaration form one row. Reported where the declarations lie in two or more workspaces. Type aliases: aliases in two or more files whose types are equal with every referenced name and literal compared, of 8 or more type nodes; the alias's own name and its type parameters are compared by position, constraints and defaults are not, and a union of string literals only is left to repeated-value-sets. Statement runs: 3 or more consecutive statements of one block, `case` or `default` clause that two or more functions hold alike once identifiers are erased (literals, property names and types are compared), as long as all of them agree and holding 5 or more statements with the nested ones. Reported where the runs lie in two or more files of one workspace, and not inside functions a function body group holds. A workspace is a Yarn workspace's folder, and for a file outside all of them its top-level folder. A group whose files are linked by type equality assertions, expectTypeOf<Copy>().toEqualTypeOf<Home>() in a spec that imports both, or by two specs that each import one file and call the same imported function as a statement at their top level, is listed in a collapsed group.",
        reliesOn: {
            skill: "architecture",
            rule: "a rule written as code or as a type has one home: another workspace imports the function or the type, a type that restates another's members derives from it, and statements two functions of a workspace share become one function; a copy that cannot import its home is held equal by a type equality pin or by one spec helper that the specs of both sides call",
        },
        misses: [
            "A function body under 30 nodes: the function copies in the comments of issue 2398 that no trial variant found have 11 to 19, such as the helpers of layoutShapeMoves.ts and layoutContainerMoves.ts in libs/bpmn-merge at 717fdffb. A floor of 20 nodes gave 6 real groups against 16 coincidences across workspaces at 98ce047f.",
            "A function body written again inside one workspace or inside one file, which is not reported: at 98ce047f the trial counted 5 real groups against 5 coincidences inside one workspace and at most 1 against 4 or more inside one file.",
            "Functions that do one thing in different syntax: the commandStack initializers of layoutModule.ts in libs/bpmn-layout, ElementIdCommands.ts in libs/element-ids and cmd/index.ts in libs/properties-panel register their handlers in a for…of, in two direct calls and in a forEach, and give no row.",
            "Statements shared by functions of two workspaces or of one file, a run of fewer than 3 statements or one holding fewer than 5, and a single copied loop, guard or expression: the loop and guard of poolRelations.ts and layoutRelations.ts in libs/bpmn-merge at bf93fd2b. At 98ce047f the reported variant has 1 group across workspaces and 2 inside one file, too few for a verdict.",
            "Members restated in two files of one workspace or in one file, which are not reported: most of the trial's groups inside one workspace are a parameter type that names a few members of the type it is called with, which the compiler checks and the maintainer decided is no copy. Two declarations of mergePaneView.ts in libs/bpmn-merge at 7599ac00 that restate each other in one file give no row.",
            "Declarations that share members without one holding every member of the other, such as lostEdit.ts in the BPMN modeler package and pageEditLoss.ts in libs/shared while PR 3036 was open, and declarations with fewer than 3 members, such as the two-member declarations of layoutGeometry.ts in libs/bpmn-merge and polyline.ts in libs/modeler-types at 66d145d0. The overlap variant failed the trial across workspaces: 20 to 21 real groups against 10 to 11 mixed and 16 to 17 coincidences.",
            "A list that restates a declaration: a string array beside the heads of template literals (PR 3003) or beside the member names of an interface (PR 3031), the keys a destructuring reads from one object in two files (PR 3050), and one member list declared in three or more files of a workspace (PR 3053). The trial measured the last two as grains of their own and neither passed: no real group against 11 coincidences for member lists, and for equal key sets at most 2 against 7 or more across workspaces; a subset of keys is typed unpacking the compiler checks, no copy by the maintainer's decision.",
            "Everything in specs and test folders, which are not read: the two scenario methods of undoAfterPeer.ts in the VS Code plugin's soak test folder (PR 3076), and copies between specs. With every test folder read the trial counted 4 to 5 more real groups against 4 to 5 coincidences for function bodies and 3 against 7 for restated members; with specs read, 302 groups of equal function bodies, 254 of them between specs alone.",
            "Type aliases under 8 type nodes, aliases that differ in a referenced name, and a mapped type restated in other words, such as previewCommandTable.ts in libs/shared and WebviewMessageRouter.ts in the core at ac0776df, which 2 of the trial's 10 alias variants found. Below 8 nodes, and with referenced names erased, every trial variant with 3 or more open groups failed, from 1 real group against 2 coincidences to 1 against 20 and 3 mixed.",
            "Kotlin, JSON, CSS and markup: only script files are read.",
        ],
        reportsWrongly: [
            "About every second open row is a coincidence, the same shape for separate rules. At 98ce047f the trial's two passes counted 4 real groups against 3 coincidences for function bodies, 16 to 17 against 9 and 3 to 5 mixed for restated members, and 6 to 7 against 4 to 5 for statement runs. The coincidences are generic helpers, slices of a library's shape (a box of x, y, width and height; id, name and type), bags of wired services and hand-offs between stages that share a few fields of larger records.",
            "A copy that drifts from its home shows as resolved, not new: each tree is measured alone, so a row is gone once the two sides differ. A resolved row is a fix only where the copy is gone, imports its home or is pinned to it.",
            "A copy held equal by something that is not read as a pin shows as an open row: a contract suite both sides run, a cases file both specs share, a type equality pin on the enclosing type, and one spec that imports both sides. Over the trial's widest variants the two passes agree on 4 such groups and one of them names 8 more. One spec that imports both sides is no pin by the maintainer's decision: alone it explained 1 pinned copy and hid 18 real ones.",
            "A pin links two files, not two declarations: it also sets aside every other copy the two files share. Two specs that call one imported function at their top level count as a pin whatever that function checks.",
            "A copied file gives a row per function and per declaration: postcss-strip-theme-scope.mjs, which the BPMN and the DMN modeler package each hold, is 3 of the 7 open function body rows at 98ce047f.",
            "Code libs/properties-panel inherited from its upstream fork reads like any copy, 26 of the trial's judged groups, and so does its generated src/render/icons/index.tsx, which no linguist-generated mark names: the function reads no path.",
            "The key names the files and the declarations of a group, so a renamed function, a moved file git does not record as a rename, and a group that gains or loses an occurrence show as one resolved and one new row. Callbacks without a name are all `anonymous`: two groups of them between the same files share a key and are told apart only by their count.",
            "The type alias rows are a guard, kept by the maintainer's decision against the trial's decision rules, which give no verdict: all 5 groups at 98ce047f are copies something already holds equal, 4 of them by a pin the function reads.",
        ],
        evidence: CLONE_DETECTION_EVIDENCE,
        groups: CLONE_GROUPS,
        changesView: "full-report-only",
        findFindings: ({ repoRoot }) => cloneFindings(sources.read(repoRoot)),
    });
}
