import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import type { BpmnFeature } from "../kernel/domain/bpmnFeature";
import { moddlePrefixUnderTwoKeys, requireOneKeyPerModdlePrefix } from "./moddlePrefixUnderTwoKeys";

function feature(id: string, extra: Partial<BpmnFeature> = {}): BpmnFeature {
    return { id, modules: [{ [id]: ["value", id] }], ...extra };
}

describe("moddlePrefixUnderTwoKeys", () => {
    const camunda = { name: "Camunda", prefix: "camunda", uri: "a" };
    const camundaOverride = { name: "Camunda", prefix: "camunda", uri: "b" };
    const acme = { name: "Acme", prefix: "acme", uri: "c" };

    it("passes distinct prefixes and a key a later feature lists again", () => {
        expect(
            moddlePrefixUnderTwoKeys([
                feature("engine", { moddleExtensions: { camunda } }),
                feature("caller", { moddleExtensions: { camunda: camundaOverride, acme } }),
            ]),
        ).toBeUndefined();
    });

    it("names a prefix that a second key carries, across features or within one", () => {
        expect(
            moddlePrefixUnderTwoKeys([
                feature("engine", { moddleExtensions: { camunda } }),
                feature("caller", { moddleExtensions: { mine: camundaOverride } }),
            ]),
        ).toBe("camunda");
        expect(
            moddlePrefixUnderTwoKeys([
                feature("caller", {
                    moddleExtensions: { "acme-plugin": acme, "acme-copy": { ...acme } },
                }),
            ]),
        ).toBe("acme");
    });

    // bpmn-js registers its own packages under their prefixes, so the names come from a real moddle.
    const moddle = BpmnModdle() as unknown as { getPackages(): { prefix: string }[] };
    const basePrefixes = moddle.getPackages().map(({ prefix }) => prefix);

    it.each(basePrefixes)(
        "names bpmn-js's own prefix %s when a caller lists it under another key",
        (prefix) => {
            expect(
                moddlePrefixUnderTwoKeys([
                    feature("caller", {
                        moddleExtensions: { mine: { name: "Mine", prefix, uri: "c" } },
                    }),
                ]),
            ).toBe(prefix);
        },
    );

    it("passes a package under the key bpmn-js lists its own under, which replaces it", () => {
        expect(
            moddlePrefixUnderTwoKeys([
                feature("caller", {
                    moddleExtensions: { color: { name: "Mine", prefix: "color", uri: "c" } },
                }),
            ]),
        ).toBeUndefined();
    });

    it("forgets a package whose key a later feature lists with another prefix", () => {
        expect(
            moddlePrefixUnderTwoKeys([
                feature("engine", { moddleExtensions: { camunda } }),
                feature("caller", { moddleExtensions: { camunda: acme, acme } }),
            ]),
        ).toBe("acme");
        expect(
            moddlePrefixUnderTwoKeys([
                feature("engine", { moddleExtensions: { camunda } }),
                feature("caller", { moddleExtensions: { camunda: acme } }),
            ]),
        ).toBeUndefined();
    });
});

describe("requireOneKeyPerModdlePrefix", () => {
    const acme = { name: "Acme", prefix: "acme", uri: "c" };

    it("throws moddle's own message for a prefix under two keys", () => {
        expect(() =>
            requireOneKeyPerModdlePrefix([
                feature("caller", {
                    moddleExtensions: { "acme-plugin": acme, "acme-copy": { ...acme } },
                }),
            ]),
        ).toThrow("package with prefix <acme> already defined");
    });

    it("passes one key per prefix", () => {
        expect(() =>
            requireOneKeyPerModdlePrefix([feature("caller", { moddleExtensions: { acme } })]),
        ).not.toThrow();
    });
});
