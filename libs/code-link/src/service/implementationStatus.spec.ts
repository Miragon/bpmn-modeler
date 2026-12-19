import { describe, expect, it, vi } from "vitest";

import { CODE_LINK_MAP_CLIENT } from "../domain/codeLinkNames";
import { applyImplementationStatus, hasSurfaceCodeLink } from "./implementationStatus";

describe("applyImplementationStatus", () => {
    it("hands the host's status to the surface's map client", () => {
        const applyStatus = vi.fn();

        applyImplementationStatus({ get: () => ({ applyStatus }) as never }, { "class:a.B": true });

        expect(applyStatus).toHaveBeenCalledWith({ "class:a.B": true });
    });

    it("tolerates a status push on a surface without code link", () => {
        expect(() => applyImplementationStatus({ get: () => null }, {})).not.toThrow();
    });
});

describe("hasSurfaceCodeLink", () => {
    it.each([
        {
            name: "with",
            services: { [CODE_LINK_MAP_CLIENT]: { applyStatus: () => undefined } },
            has: true,
        },
        { name: "without", services: {}, has: false },
    ])("tells a surface built $name code links", ({ services, has }) => {
        const injector = {
            get: (name: string) => (services as Record<string, unknown>)[name] ?? null,
        } as never;
        expect(hasSurfaceCodeLink(injector)).toBe(has);
    });
});
