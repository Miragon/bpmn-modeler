import type { EvidenceList } from "../../fitness/domain/fitnessFunction";

export const MUTATION_SCORE_EVIDENCE = [
    {
        kind: "published",
        reference:
            "Stryker, mutant states and metrics (https://stryker-mutator.io/docs/mutation-testing-elements/mutant-states-and-metrics/)",
    },
    {
        kind: "published",
        reference:
            "Jia, Harman, An Analysis and Survey of the Development of Mutation Testing, IEEE Transactions on Software Engineering, 2011",
    },
    {
        kind: "trial",
        commit: "89250994",
        outcome:
            "the weekly run of 2026-11-02 (41384596015): 94.3 % over 4,502 mutants (4,247 detected, 255 undetected), template-marketplace lowest at 85.3 %, modeler/dmn without mutants; the summary matches the replaced mutation-summary.mjs in every context",
    },
    {
        kind: "trial",
        commit: "ffeef6ef",
        outcome:
            "version 2's scope, run locally per workspace on 2026-12-02 with --concurrency 4 (a 4-vCPU runner's) under a load average of 12 to 35: 13 of the 14 workspaces finished, 19,574 mutants in 55.7 minutes of Stryker time, the core in 23.5 against 24.0 in CI's weekly run of 2026-11-30, every other one in 6.3 or less; first scores: modeler-core 96.0 % (8,237 mutants), bpmn-webview 94.7 % (1,444), repo-checks 94.1 % (3,065), add-ons-webview 95.4 % (988), element-template-builder 88.9 % (1,771), bpmn-diff 84.7 % (893), packages/bpmn-modeler 83.4 % (1,008), modeler-types 82.5 % (1,514), modeler-bridge 90.0 % (110), vscode-plugin 93.5 % (261), dmn-webview 97.9 % (144), deployment-webview 97.4 % (77), form-webview 95.2 % (62); bpmn-merge did not finish: its dry run took 6.5 minutes and its first 121 of 8,581 mutants 15, so a full run is estimated at 18 hours or more; of 41 survivors read in bpmn-webview and bpmn-diff, 13 were equivalent (32 %), 26 untested behaviour and 2 undecided; estimated, not measured: a weekly run takes as long as merge's job, which times out at 60 minutes, and about 75 runner minutes for the rest",
    },
] as const satisfies EvidenceList;
