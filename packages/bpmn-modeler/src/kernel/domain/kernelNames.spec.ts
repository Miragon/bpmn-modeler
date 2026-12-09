import { describe, expect, it } from "vitest";

import {
    kernelVocabularyFor,
    RESERVED_KERNEL_NAMES,
    SURFACE_MODE_SERVICE,
    SURFACE_ROOTS,
} from "./kernelNames";

describe("kernelVocabularyFor", () => {
    it("lets a feature require the mode service only on a surface built with a mode", () => {
        expect(kernelVocabularyFor(true).kernelNames).toEqual([
            SURFACE_ROOTS,
            SURFACE_MODE_SERVICE,
        ]);
        expect(kernelVocabularyFor(false).kernelNames).toEqual([SURFACE_ROOTS]);
    });

    it("reserves the kernel's names whether or not the surface has a mode", () => {
        expect(kernelVocabularyFor(true).reservedNames).toBe(RESERVED_KERNEL_NAMES);
        expect(kernelVocabularyFor(false).reservedNames).toBe(RESERVED_KERNEL_NAMES);
    });
});
