/**
 * GUARD-I18N-EXTRAS-MINIMAL
 *
 * The overlay must carry only keys the shared `@miragon/bpmn-modeler-i18n`
 * library does not ship. When the shared library gains a key the overlay still
 * defines, the local copy is dead weight that also shadows the (authoritative)
 * shared translation via `extend()`'s consumer-wins merge. The failure names the
 * keys to delete from `src/languages/*`, turning "shrink the overlay as the
 * shared library catches up" into a mechanical, enforced step.
 *
 * Keys compare exactly, as the translator looks them up: an overlay `time`
 * beside a shared `Time` is a different key the modeler asks for. A spelling
 * the modeler no longer asks for fails `overlayNeeded` instead.
 */
import { describe, expect, it } from "vitest";

import { dictionaries } from "@miragon/bpmn-modeler-i18n";

import { extras } from "./languages";

describe("i18n extras stay minimal against the shared library", () => {
    const overlayKeys = Object.keys(extras.en ?? {});

    it("defines no key the shared library already ships", () => {
        const sharedEnKeys = new Set(Object.keys(dictionaries.en));
        const nowCovered = overlayKeys.filter((key) => sharedEnKeys.has(key));

        expect(
            nowCovered,
            "these overlay keys are now in the shared library — remove them from src/languages/*",
        ).toEqual([]);
    });
});
