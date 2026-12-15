import { describe, expect, it } from "vitest";

import { compareTabLabel, mergeResultTabLabel, mergeTabLabel } from "./diffTabLabel";
import { diffTabAwaitsPaneOf, diffTabsWantingNoPaneOf, type OpenTabs } from "./diffTabPanes";

const ORDER = "file:///repo/order.bpmn";
const HEAD = 'git:/repo/order.bpmn?{"path":"/repo/order.bpmn","ref":"HEAD"}';
const PARENT = 'git:/repo/order.bpmn?{"path":"/repo/order.bpmn","ref":"1a2b3c4^"}';
const COMMIT = 'git:/repo/order.bpmn?{"path":"/repo/order.bpmn","ref":"1a2b3c4"}';
const RATES_PARENT = 'git:/repo/rates.bpmn?{"path":"/repo/rates.bpmn","ref":"1a2b3c4^"}';
const RATES_COMMIT = 'git:/repo/rates.bpmn?{"path":"/repo/rates.bpmn","ref":"1a2b3c4"}';

describe("diffTabsWantingNoPaneOf", () => {
    it.each<[string, string[][], number]>([
        ["no diff tab", [], 0],
        ["a diff that shows the file", [[HEAD, ORDER]], 1],
        ["a diff whose pane of the file came first", [[ORDER]], 1],
        ["a diff still waiting for the file's pane", [[HEAD]], 0],
        ["a diff of two commits of the file", [[PARENT, COMMIT]], 1],
        ["a diff of two commits whose second pane has not come", [[PARENT]], 0],
        ["a diff of two commits of another file", [[RATES_PARENT, RATES_COMMIT]], 0],
        ["a diff of a renamed file, by its newer name", [[RATES_PARENT, COMMIT]], 1],
        [
            "a merge view, whose panes name its sides",
            [["bpmn-merge:/repo/order.current.bpmn", "bpmn-merge:/repo/order.incoming.bpmn"]],
            0,
        ],
        [
            "each diff of the file once",
            [[HEAD, ORDER], [PARENT, COMMIT], [HEAD], [RATES_PARENT, RATES_COMMIT]],
            2,
        ],
    ])("counts %s", (_case, paneUrisByTab, expected) => {
        expect(diffTabsWantingNoPaneOf(ORDER, paneUrisByTab)).toBe(expected);
    });
});

const WORKING_TREE_LABEL = "order.bpmn (Working Tree)";
const COMMIT_LABEL = "order.bpmn (1a2b3c4^) ↔ order.bpmn (1a2b3c4)";
const MERGE_LABEL = mergeTabLabel("order.bpmn", {
    current: { side: "current", role: "branch", ref: "main" },
    incoming: { side: "incoming", role: "upstream", ref: "feature" },
});
const MERGE_PANES = ["bpmn-merge:/repo/order.current.bpmn", "bpmn-merge:/repo/order.incoming.bpmn"];
const OTHER = "file:///repo/other.bpmn";

describe("diffTabAwaitsPaneOf", () => {
    it.each<[string, Omit<OpenTabs, "editorTabUri">, boolean]>([
        ["no diff tab is open", { labels: [], paneUrisByDiff: [] }, false],
        [
            "its working tree diff opens, the Git side first",
            { labels: [WORKING_TREE_LABEL], paneUrisByDiff: [[HEAD]] },
            true,
        ],
        [
            "its working tree diff opens, the file first",
            { labels: [WORKING_TREE_LABEL], paneUrisByDiff: [] },
            true,
        ],
        [
            "its working tree diff shows it already",
            { labels: [WORKING_TREE_LABEL], paneUrisByDiff: [[HEAD, ORDER]] },
            false,
        ],
        [
            "its pane of a working tree diff waits for the Git side",
            { labels: [WORKING_TREE_LABEL], paneUrisByDiff: [[ORDER]] },
            false,
        ],
        [
            "a second working tree diff of it opens beside the first",
            {
                labels: [WORKING_TREE_LABEL, WORKING_TREE_LABEL],
                paneUrisByDiff: [[HEAD, ORDER], [HEAD]],
            },
            true,
        ],
        [
            "a diff of two commits shows two other versions of it",
            { labels: [COMMIT_LABEL], paneUrisByDiff: [[PARENT, COMMIT]] },
            false,
        ],
        [
            "its working tree diff opens beside a diff of two commits",
            { labels: [COMMIT_LABEL, WORKING_TREE_LABEL], paneUrisByDiff: [[PARENT, COMMIT]] },
            true,
        ],
        [
            "a diff of two commits and its working tree diff both show their panes",
            {
                labels: [COMMIT_LABEL, WORKING_TREE_LABEL],
                paneUrisByDiff: [
                    [PARENT, COMMIT],
                    [HEAD, ORDER],
                ],
            },
            false,
        ],
        [
            "a compare of it with another file shows both",
            {
                labels: [compareTabLabel("order.bpmn", "other.bpmn")],
                paneUrisByDiff: [[ORDER, OTHER]],
            },
            false,
        ],
        [
            "a compare tab of it was restored and has no pane yet",
            { labels: [compareTabLabel("order.bpmn", "other.bpmn")], paneUrisByDiff: [] },
            true,
        ],
        [
            "a compare tab names two other files",
            { labels: [compareTabLabel("a.bpmn", "other.bpmn")], paneUrisByDiff: [] },
            false,
        ],
        ["its merge view is open", { labels: [MERGE_LABEL], paneUrisByDiff: [MERGE_PANES] }, false],
        [
            "its merge result is compared with a side",
            { labels: [mergeResultTabLabel("order.bpmn", "incoming")], paneUrisByDiff: [] },
            false,
        ],
        [
            "its working tree diff opens beside its merge view",
            { labels: [MERGE_LABEL, WORKING_TREE_LABEL], paneUrisByDiff: [MERGE_PANES] },
            true,
        ],
    ])("when %s", (_case, tabs, expected) => {
        expect(diffTabAwaitsPaneOf(ORDER, { ...tabs, editorTabUri: undefined })).toBe(expected);
    });

    it.each<[string, OpenTabs, boolean]>([
        [
            "its own editor tab shows the panel beside a restored diff tab without panes",
            { editorTabUri: ORDER, labels: [WORKING_TREE_LABEL], paneUrisByDiff: [] },
            false,
        ],
        [
            "its own editor tab shows the panel beside two diff tabs, one still opening",
            {
                editorTabUri: ORDER,
                labels: [WORKING_TREE_LABEL, COMMIT_LABEL],
                paneUrisByDiff: [[PARENT, COMMIT]],
            },
            false,
        ],
        [
            "the tab that shows the panel is the editor of another file",
            { editorTabUri: OTHER, labels: [WORKING_TREE_LABEL], paneUrisByDiff: [] },
            true,
        ],
        [
            "the tab that shows the panel is the editor of a file of its name in another folder",
            {
                editorTabUri: "file:///repo/drafts/order.bpmn",
                labels: [WORKING_TREE_LABEL],
                paneUrisByDiff: [],
            },
            true,
        ],
    ])("when %s", (_case, tabs, expected) => {
        expect(diffTabAwaitsPaneOf(ORDER, tabs)).toBe(expected);
    });
});
