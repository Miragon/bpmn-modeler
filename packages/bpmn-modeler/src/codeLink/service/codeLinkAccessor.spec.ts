import { describe, expect, it, vi } from "vitest";

import { codeLinkOf } from "./codeLinkAccessor";

function surfaceWith(services: Record<string, unknown>) {
    const injector = { get: (name: string) => services[name] ?? null };
    return { getService: <T>() => injector as T };
}

describe("codeLinkOf", () => {
    it("is undefined on a surface built without code links", () => {
        expect(codeLinkOf(surfaceWith({}))).toBeUndefined();
    });

    it("hands the host's implementation status to the surface's code-link client", () => {
        const applyStatus = vi.fn();
        const resolved = { Task_1: true, Task_2: false };

        codeLinkOf(surfaceWith({ codeLinkMapClient: { applyStatus } }))?.applyImplementationStatus(
            resolved,
        );

        expect(applyStatus).toHaveBeenCalledExactlyOnceWith(resolved);
    });
});
