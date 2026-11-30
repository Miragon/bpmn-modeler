import { describe, expect, it } from "vitest";

import {
    referencedElementOutcome,
    templateIdAttribute,
    unlinkedTemplateProperties,
} from "./templateUnlinking";

describe("templateIdAttribute", () => {
    it.each([
        ["c7", "camunda:modelerTemplate"],
        ["c8", "zeebe:modelerTemplate"],
    ] as const)("names the %s template id", (engine, attribute) => {
        expect(templateIdAttribute(engine)).toBe(attribute);
    });
});

describe("unlinkedTemplateProperties", () => {
    it.each([
        [
            "c7",
            {
                "camunda:modelerTemplate": undefined,
                "camunda:modelerTemplateVersion": undefined,
            },
        ],
        [
            "c8",
            {
                "zeebe:modelerTemplate": undefined,
                "zeebe:modelerTemplateVersion": undefined,
                "zeebe:modelerTemplateIcon": undefined,
            },
        ],
    ] as const)("unsets the id, the version and on c8 the icon (%s)", (engine, properties) => {
        const unlinked = unlinkedTemplateProperties(engine);

        expect(unlinked).toStrictEqual(properties);
        expect(Object.keys(unlinked)).toEqual(Object.keys(properties));
    });
});

describe("referencedElementOutcome", () => {
    it.each([
        ["c7", true, true, "keep"],
        ["c7", true, false, "keep"],
        ["c7", false, false, "keep"],
        ["c8", false, true, "keep"],
        ["c8", false, false, "keep"],
        ["c8", true, true, "unlink"],
        ["c8", true, false, "remove"],
    ] as const)(
        "on %s, templated %s and kept by the replacement %s: %s",
        (engine, templated, keptByReplacement, outcome) => {
            expect(referencedElementOutcome(engine, { templated, keptByReplacement })).toBe(
                outcome,
            );
        },
    );
});
