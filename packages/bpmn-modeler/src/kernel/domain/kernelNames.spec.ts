import { describe, expect, it } from "vitest";

import {
    kernelVocabularyOf,
    RESERVED_KERNEL_NAMES,
    SURFACE_MODE_SERVICE,
    SURFACE_ROOTS,
} from "./kernelNames";

describe("kernelVocabularyOf", () => {
    it("offers features exactly the names the kernel's modules register", () => {
        const roots = { __init__: [() => undefined], [SURFACE_ROOTS]: ["value", []] };
        const mode = { [SURFACE_MODE_SERVICE]: ["factory", () => undefined] };

        expect(kernelVocabularyOf([mode, roots]).kernelNames).toEqual([
            SURFACE_MODE_SERVICE,
            SURFACE_ROOTS,
        ]);
        expect(kernelVocabularyOf([roots]).kernelNames).toEqual([SURFACE_ROOTS]);
    });

    it("reserves the kernel's names whatever modules it registers", () => {
        expect(kernelVocabularyOf([]).reservedNames).toBe(RESERVED_KERNEL_NAMES);
    });
});
