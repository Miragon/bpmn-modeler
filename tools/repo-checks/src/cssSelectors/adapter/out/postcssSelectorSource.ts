import { readFileSync } from "node:fs";
import { join } from "node:path";
import postcss, { type Rule } from "postcss";
import selectorParser from "postcss-selector-parser";

import { trackedFiles } from "../../../fitness/adapter/out/git";
import {
    type ComplexSelector,
    type Compound,
    isCheckedStylesheet,
    type SimpleSelector,
    type WrittenSelector,
} from "../../domain/selectorCost";
import type { CssSelectorSource } from "../../port/CssSelectorSource";

export class PostcssSelectorSource implements CssSelectorSource {
    read(repoRoot: string): readonly WrittenSelector[] {
        return trackedFiles(repoRoot)
            .filter(isCheckedStylesheet)
            .sort()
            .flatMap((file) => readSelectors(file, readFileSync(join(repoRoot, file), "utf8")));
    }
}

/** Every complex selector of the style rules in `css`, keyframe stops left out. */
export function readSelectors(file: string, css: string): WrittenSelector[] {
    const selectors: WrittenSelector[] = [];
    postcss.parse(css, { from: file }).walkRules((rule) => {
        if (isKeyframeStop(rule)) {
            return;
        }
        for (const selector of selectorParser().astSync(rule.selector).nodes) {
            selectors.push({
                file,
                text: String(selector).trim().replace(/\s+/g, " "),
                compounds: complexSelectorOf(selector),
            });
        }
    });
    return selectors;
}

function isKeyframeStop(rule: Rule): boolean {
    const parent = rule.parent;
    return parent?.type === "atrule" && /keyframes$/i.test((parent as postcss.AtRule).name);
}

function complexSelectorOf(selector: selectorParser.Selector): ComplexSelector {
    const compounds: SimpleSelector[][] = [[]];
    for (const node of selector.nodes) {
        if (node.type === "combinator") {
            compounds.push([]);
        } else if (node.type !== "comment") {
            compounds[compounds.length - 1].push(simpleSelectorOf(node));
        }
    }
    return compounds satisfies readonly Compound[];
}

function simpleSelectorOf(node: selectorParser.Node): SimpleSelector {
    switch (node.type) {
        case "id":
        case "class":
        case "tag":
        case "universal":
            return { kind: node.type, name: node.value };
        case "attribute":
            return { kind: "attribute", name: node.attribute, operator: node.operator };
        case "pseudo":
            return {
                kind: "pseudo",
                name: node.value.toLowerCase(),
                arguments: node.nodes.map(complexSelectorOf),
            };
        default:
            return { kind: "other" };
    }
}
