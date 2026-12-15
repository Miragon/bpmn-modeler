import { buildMerged, computeMerge, MergeDecisions, prepareMergeSources } from "@miragon/bpmn-modeler-merge";
import { describe, expect, it } from "vitest";

import { GATEWAY_PAIRS_XML } from "../__fixtures__/pairModels";

describe("libs/bpmn-merge in the browser project", () => {
    it("merges two renames of different elements", async () => {
        const theirs = GATEWAY_PAIRS_XML.replace('name="Review request"', 'name="Review [P]"');
        const ours = GATEWAY_PAIRS_XML.replace('name="Fulfil request"', 'name="Fulfil [L]"');
        const versions = { base: GATEWAY_PAIRS_XML, current: theirs, incoming: ours };
        const [result, sources] = await Promise.all([computeMerge(versions), prepareMergeSources(versions)]);
        const decisions = MergeDecisions.from(result);
        expect(decisions.canBuild).toBe(true);
        const { xml } = await buildMerged(sources, decisions);
        expect(xml).toContain('name="Review [P]"');
        expect(xml).toContain('name="Fulfil [L]"');
    });
});
