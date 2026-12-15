import { describe, expect, it } from "vitest";

import { PICK_DIAGRAM_DIFF_PLACEHOLDER } from "./compareTexts";
import {
    type ComparedVersions,
    type DiagramDiffChoice,
    diagramDiffChoices,
    diagramDiffOffer,
} from "./multiDiffDiagrams";

const pathOf = (uri: string) =>
    decodeURIComponent(uri.replace(/^[a-z]+:(\/\/)?/, "").split("?")[0]);

const pair = (before: string, after: string): ComparedVersions => ({
    before,
    after,
    path: pathOf(after),
});

const MASTER_ORDER = 'git:/repo/order.bpmn?{"path":"/repo/order.bpmn","ref":"master"}';
const FEATURE_ORDER = 'git:/repo/order.bpmn?{"path":"/repo/order.bpmn","ref":"feature"}';
const MASTER_RATES = 'git:/repo/rates.dmn?{"path":"/repo/rates.dmn","ref":"master"}';
const FEATURE_RATES = 'git:/repo/rates.dmn?{"path":"/repo/rates.dmn","ref":"feature"}';
const MASTER_JAVA = 'git:/repo/Handler.java?{"path":"/repo/Handler.java","ref":"master"}';
const FEATURE_JAVA = 'git:/repo/Handler.java?{"path":"/repo/Handler.java","ref":"feature"}';

describe("diagramDiffChoices", () => {
    it("offers each changed diagram of a format the diagram diff opens, in the multi diff's order", () => {
        const choices = diagramDiffChoices(
            [
                pair(MASTER_JAVA, FEATURE_JAVA),
                pair(MASTER_RATES, FEATURE_RATES),
                pair(MASTER_ORDER, FEATURE_ORDER),
            ],
            [".bpmn", ".dmn"],
        );

        expect(choices).toEqual([
            {
                before: MASTER_RATES,
                after: FEATURE_RATES,
                path: "/repo/rates.dmn",
                extension: ".dmn",
                fileName: "rates.dmn",
            },
            {
                before: MASTER_ORDER,
                after: FEATURE_ORDER,
                path: "/repo/order.bpmn",
                extension: ".bpmn",
                fileName: "order.bpmn",
            },
        ]);
    });

    it("leaves out a diagram whose format has no diagram diff here", () => {
        const choices = diagramDiffChoices(
            [pair(MASTER_RATES, FEATURE_RATES), pair(MASTER_ORDER, FEATURE_ORDER)],
            [".bpmn"],
        );

        expect(choices.map(({ fileName }) => fileName)).toEqual(["order.bpmn"]);
    });

    it("names a renamed diagram by its newer name and keeps both versions", () => {
        const renamed = "file:///repo/shipping.bpmn";

        expect(diagramDiffChoices([pair(MASTER_ORDER, renamed)], [".bpmn"])).toEqual([
            {
                before: MASTER_ORDER,
                after: renamed,
                path: "/repo/shipping.bpmn",
                extension: ".bpmn",
                fileName: "shipping.bpmn",
            },
        ]);
    });

    it("leaves out a file that became a diagram, since the older version is no diagram to compare", () => {
        const choices = diagramDiffChoices(
            [pair("file:///repo/order.xml", "file:///repo/order.bpmn")],
            [".bpmn"],
        );

        expect(choices).toEqual([]);
    });

    it("reads the extension from the decoded file name, not from a query", () => {
        const choices = diagramDiffChoices(
            [pair("git:/repo/my%20order.bpmn?x.dmn", "file:///repo/my%20order.bpmn")],
            [".dmn", ".bpmn"],
        );

        expect(choices).toEqual([
            {
                before: "git:/repo/my%20order.bpmn?x.dmn",
                after: "file:///repo/my%20order.bpmn",
                path: "/repo/my order.bpmn",
                extension: ".bpmn",
                fileName: "my order.bpmn",
            },
        ]);
    });

    it("offers a diagram whose extension is written in another case, as VS Code opens it in the diagram editor", () => {
        const choices = diagramDiffChoices(
            [pair("git:/repo/Order.BPMN?master", "file:///repo/Order.BPMN")],
            [".dmn", ".bpmn"],
        );

        expect(choices.map(({ fileName, extension }) => [fileName, extension])).toEqual([
            ["Order.BPMN", ".bpmn"],
        ]);
    });
});

describe("diagramDiffOffer", () => {
    const choice = (
        after: string,
        extension: DiagramDiffChoice["extension"],
    ): DiagramDiffChoice => ({
        before: `git:${pathOf(after)}?master`,
        after,
        path: pathOf(after),
        extension,
        fileName: pathOf(after).split("/").pop()!,
    });
    const ORDER = choice("file:///repo/flows/order.bpmn", ".bpmn");
    const RATES = choice("file:///repo/rates.dmn", ".dmn");

    it("offers nothing for a comparison without a diagram", () => {
        expect(diagramDiffOffer([])).toEqual({ kind: "none" });
    });

    it("opens the only diagram without asking", () => {
        expect(diagramDiffOffer([ORDER])).toEqual({ kind: "single", after: ORDER.after });
    });

    it("lets the user pick among several diagrams, each by its name and told apart by its path", () => {
        expect(diagramDiffOffer([ORDER, RATES])).toEqual({
            kind: "several",
            prompt: {
                id: "diagramDiff",
                placeholder: PICK_DIAGRAM_DIFF_PLACEHOLDER,
                items: [
                    { label: "order.bpmn", path: "/repo/flows/order.bpmn", value: ORDER.after },
                    { label: "rates.dmn", path: "/repo/rates.dmn", value: RATES.after },
                ],
            },
        });
    });
});
