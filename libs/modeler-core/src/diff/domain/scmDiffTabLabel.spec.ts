import { describe, expect, it } from "vitest";

import { DiffRevision, DiffSideVersion } from "./DiffRevision";
import { diffTabLabelNamesFile } from "./diffTabLabel";
import { scmDiffTabLabel } from "./scmDiffTabLabel";

const ref = (name: string): DiffRevision => ({ kind: "ref", ref: name });
const side = (uri: string, revision: DiffRevision): DiffSideVersion => ({ uri, revision });

const MASTER = side("git:/repo/order.bpmn?ref=master", ref("master"));
const FEATURE = side("git:/repo/order.bpmn?ref=feature", ref("feature"));

describe("scmDiffTabLabel", () => {
    it.each<[string, DiffSideVersion, DiffSideVersion, string]>([
        [
            "names the file and both branches of a branch comparison",
            MASTER,
            FEATURE,
            "order.bpmn (master) ↔ order.bpmn (feature)",
        ],
        [
            "names only the working tree against a change's base, as VS Code does",
            side("git:/repo/order.bpmn?ref=~", { kind: "index-or-head" }),
            side("file:///repo/order.bpmn", { kind: "working-tree" }),
            "order.bpmn (Working Tree)",
        ],
        [
            "names both files of a renamed diagram",
            MASTER,
            side("git:/repo/shipping.bpmn?ref=feature", ref("feature")),
            "order.bpmn ↔ shipping.bpmn",
        ],
    ])("%s", (_case, before, after, expected) => {
        expect(scmDiffTabLabel(before, after)).toBe(expected);
    });

    it.each<[string, DiffSideVersion, DiffSideVersion, string]>([
        [
            "a provider's versions it cannot name",
            side("review:/repo/order.bpmn?base", { kind: "unknown" }),
            side("review:/repo/order.bpmn?head", { kind: "unknown" }),
            "order.bpmn ↔ order.bpmn",
        ],
        [
            "the working tree against a version it cannot name",
            side("review:/repo/order.bpmn?base", { kind: "unknown" }),
            side("file:///repo/order.bpmn", { kind: "working-tree" }),
            "order.bpmn ↔ order.bpmn",
        ],
    ])("titles %s as VS Code titles a diff given no title", (_case, before, after, expected) => {
        expect(scmDiffTabLabel(before, after)).toBe(expected);
    });

    it.each<[string, DiffSideVersion, DiffSideVersion]>([
        ["two branches", MASTER, FEATURE],
        [
            "a change's base and the working tree",
            side("git:/repo/order.bpmn?ref=~", { kind: "index-or-head" }),
            side("file:///repo/order.bpmn", { kind: "working-tree" }),
        ],
        [
            "HEAD and the index",
            side("git:/repo/order.bpmn?ref=HEAD", ref("HEAD")),
            side("git:/repo/order.bpmn?ref=", { kind: "index" }),
        ],
        [
            "versions it cannot name",
            side("review:/repo/order.bpmn?base", { kind: "unknown" }),
            side("review:/repo/order.bpmn?head", { kind: "unknown" }),
        ],
    ])(
        "names the file for %s, so a diff tab restored with it still opens its panes as a diff",
        (_case, before, after) => {
            expect(diffTabLabelNamesFile(scmDiffTabLabel(before, after), "order.bpmn")).toBe(true);
        },
    );
});
