/**
 * GUARD-I18N-EXTRAS-TWINS
 *
 * The modeler asks for some keys in another spelling than the shared library
 * ships: the properties panel header asks for `Service Task`, the library has
 * `Service task`. The overlay then carries the key with the twin's translation.
 * That value is a copy, so this keeps it in step: when the library corrects a
 * twin, the overlay must follow, or the panel header keeps the old text while
 * the palette shows the new one.
 *
 * Twins are keys spelled alike apart from case and hyphens. Values compare
 * ignoring case, since a lower-case type name (`time`) follows its locale's
 * casing.
 */
import { describe, expect, it } from "vitest";

import { dictionaries } from "@miragon/bpmn-modeler-i18n";

import { extras } from "./languages";

const DIFFERS_ON_PURPOSE: Readonly<Record<string, string>> = {
    // Its twins label the palette entry, which creates the exclusive variant.
    "Event Based Gateway":
        "the panel header shows it for every event-based gateway, so it names the generic type",
};

const fold = (key: string) => key.toLowerCase().replace(/-/g, " ");

const sharedKeysByFold = new Map<string, string[]>();
for (const key of Object.keys(dictionaries.en)) {
    sharedKeysByFold.set(fold(key), [...(sharedKeysByFold.get(fold(key)) ?? []), key]);
}

describe("the overlay's copies of shared translations", () => {
    it("carry the translation of their shared twin", () => {
        const shared = dictionaries as Record<string, Record<string, string>>;
        const drifted = Object.entries(extras).flatMap(([locale, dictionary]) =>
            Object.entries(dictionary ?? {}).flatMap(([key, value]) => {
                const twins = sharedKeysByFold.get(fold(key)) ?? [];
                if (twins.length === 0 || key in DIFFERS_ON_PURPOSE) return [];
                const matches = twins.some(
                    (twin) => shared[locale]?.[twin]?.toLowerCase() === value.toLowerCase(),
                );
                return matches ? [] : [`${locale} ${key}: ${value} (twins: ${twins.join(", ")})`];
            }),
        );

        expect(drifted, "copy the twin's current translation into src/languages/*").toEqual([]);
    });

    it("names only keys that still have a twin as differing on purpose", () => {
        expect(
            Object.keys(DIFFERS_ON_PURPOSE).filter((key) => !sharedKeysByFold.has(fold(key))),
        ).toEqual([]);
    });
});
