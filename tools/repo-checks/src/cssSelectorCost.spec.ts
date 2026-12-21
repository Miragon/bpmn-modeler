import { requireMatches } from "@miragon/architecture-testing";
import { readFileSync } from "node:fs";
import { join, normalize, relative } from "node:path";
import { describe, expect, it } from "vitest";

import { PostcssSelectorSource } from "./cssSelectors/adapter/out/postcssSelectorSource";
import {
    type SelectorCostAllowList,
    selectorCostViolations,
    staleAllowListEntries,
    unlistedViolations,
    violationMessage,
} from "./cssSelectors/domain/selectorCost";

/**
 * Chromium files a style rule under the key of its rightmost compound and
 * tries a rule without one on every element at every restyle; on a canvas of
 * ~100k nodes that turns a drag into seconds of style recalculation. The
 * allow-list holds today's selectors that break a rule and may only shrink.
 */
const REPO_ROOT = normalize(join(__dirname, "../../.."));
const ALLOW_LIST_PATH = join(__dirname, "cssSelectorCost.allowList.json");

const allowList = JSON.parse(readFileSync(ALLOW_LIST_PATH, "utf8")) as SelectorCostAllowList;
const violations = selectorCostViolations(
    requireMatches(
        "selectors of the repo's stylesheets",
        new PostcssSelectorSource().read(REPO_ROOT),
    ),
);

describe("the cost of the repo's CSS selectors", () => {
    it("adds no selector Chromium tries on every node of the page", () => {
        expect(unlistedViolations(violations, allowList).map(violationMessage)).toEqual([]);
    });

    it("allows no selector the stylesheets no longer hold", () => {
        expect(
            staleAllowListEntries(violations, allowList).map(
                ({ rule, file, selector }) =>
                    `${file}: \`${selector}\` no longer breaks ${rule}; remove it from ${relative(REPO_ROOT, ALLOW_LIST_PATH)}, which only shrinks`,
            ),
        ).toEqual([]);
    });
});
