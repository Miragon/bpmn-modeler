import type { EvidenceList } from "../../fitness/domain/fitnessFunction";

export const CLONE_DETECTION_EVIDENCE = [
    {
        kind: "published",
        reference:
            "Juergens, Deissenboeck, Hummel, Wagner, Do Code Clones Matter?, ICSE 2009: inconsistent changes to clones are frequent, and many of the unintended ones are faults",
    },
    {
        kind: "published",
        reference:
            "Baxter, Yahin, Moura, Sant'Anna, Bier, Clone Detection Using Abstract Syntax Trees, ICSM 1998: comparing subtrees of the syntax tree with identifiers set aside finds copies a text comparison misses, sequences of statements among them",
    },
    {
        kind: "trial",
        commit: "c65c2776",
        outcome:
            "The prototype of issue 2816: function bodies of 4 or more statements with identifiers erased in 1,549 files give 15 groups across files, 7 of them across workspaces: the pinned copies decideFlushWrite and NodeInstalledPackages, one sibling rule nobody had linked (offeredTargetOf and offeredSourceOf of the add-on requests) and coincidental helper shapes. The trial's measuring script returns the same 15 and 7",
    },
    {
        kind: "trial",
        commit: "98ce047f",
        outcome:
            "The trial of issue 2816, planned with its decision rules before measuring: 1,983 production files, each rule in every variant of text, floor and scope. Two independent agent passes, blind to the variants, judged the 438 groups of the widest variants as real copy, pinned copy or coincidence and agree on 395; the maintainer judged none. A kind is reported only in a variant and a place where real copies outnumber coincidences and mixed groups outside the explained group. Counts read real / mixed / coincidence, a range from both passes to either pass. Function bodies, 32 groups: across workspaces 4 / 0 / 3 with 4 explained, reported; inside one workspace 5 / 0 / 5 and inside one file 0 to 1 / 0 / 7 to 4, not reported. Statement runs, 20 groups, 5 of them inside functions with one body: in two files of one workspace 6 to 7 / 0 / 5 to 4, reported; the variant without the floor of 5 held statements failed at 11 to 13 / 0 to 4 / 20 to 14. Restated members, 69 groups: across workspaces 16 to 17 / 5 to 3 / 9 with 13 explained, reported; inside one workspace 12 to 17 / 2 to 0 / 10 to 7, where the passes disagree on parameter types that name members of the type they are called with. Type aliases, 5 groups, each a copy something already holds equal, so nothing is left to count",
    },
    {
        kind: "trial",
        commit: "98ce047f",
        outcome:
            "Pins, over the 349 groups of the widest variants: a type equality pin explains 27, 26 of them pinned copies and 1 real; two specs that call one imported helper explain 2 more, both pinned (NodeInstalledPackages); one spec that imports both sides explains 34 more, of which 18 are real copies, 1 is pinned and 8 are coincidences. The maintainer dropped the last kind. With it, four copies that reviews had reported as unpinned sat in the explained group",
    },
    {
        kind: "trial",
        commit: "98ce047f",
        outcome:
            "The function as built gives the group lists of the trial's variants, occurrence by occurrence: 32 function body groups, 15 statement runs outside them, 5 type alias groups and 69 member groups, with the same groups across workspaces and explained. It reports 73 rows: 7 function bodies, 32 restated members, 1 type alias and 12 statement runs open, and 21 explained (4 function bodies, 13 member groups, 4 type aliases), decideFlushWrite and both NodeInstalledPackages functions among them. About 3 s per tree, 2 of them for parsing, which the other functions share",
    },
    {
        kind: "trial",
        commit: "98ce047f",
        outcome:
            "Replay of the built function on the 35 trees that hold the copies named in the comments of issue 2398 and in six later reviews. Of the 26 copies the rules aim at, 10 show as open rows at their commit. Function bodies: previewCommands.ts of the add-ons, form and template editor webviews beside the BPMN webview's (00e01d05, fd905411), layoutSegments.ts beside polyline.ts (8df7959a), mergeBuildNoteReaders.ts beside mergeBuildNoteTexts.ts (79dc88ac) and TemplateHoverCard.tsx beside TemplatePreview.tsx (1f9d32c3), which shows as restated members too. Restated members: mergePaneMessages.ts beside mergePaneView.ts (2372bd8e). Statement runs: elementTexts.ts and elementSnapshots.ts of libs/bpmn-diff (ffd7e7cd). Type aliases: those of previewCommands.ts in the add-ons, deployment and form webviews and the template editor beside the BPMN webview's (00e01d05, da741584, fd905411), of layoutSpots.ts, layoutSpotRepairs.ts and layoutShapeMoves.ts (fdac0681) and of layoutSegments.ts beside polyline.ts (db69e13f). The other 16 stay unfound, and so do all six review cases (PRs 3003, 3031, 3036, 3050, 3053 and 3076) and the commandStack initializers",
    },
] as const satisfies EvidenceList;
