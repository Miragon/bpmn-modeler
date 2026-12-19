import { describe, expect, expectTypeOf, it, vi } from "vitest";

import type { AppendMenuOverride } from "../adapter/in/AppendMenuOverride";
import { applyFavouriteBpmnElements, hasAppendMenu, type AppendMenuFavourites } from "./favourites";

describe("applyFavouriteBpmnElements", () => {
    it("calls a slice the append menu's service has", () => {
        expectTypeOf<AppendMenuOverride>().toExtend<AppendMenuFavourites>();
    });

    it("hands the append menu a copy of the types", () => {
        const setFavourites = vi.fn();
        const types = ["bpmn:UserTask"];

        applyFavouriteBpmnElements({ get: () => ({ setFavourites }) as never }, types);

        expect(setFavourites).toHaveBeenCalledWith(["bpmn:UserTask"]);
        expect(setFavourites.mock.calls[0]![0]).not.toBe(types);
    });

    it("ignores favourites on a surface built without the append menu", () => {
        expect(() =>
            applyFavouriteBpmnElements({ get: () => null }, ["bpmn:UserTask"]),
        ).not.toThrow();
    });
});

describe("hasAppendMenu", () => {
    it("tells a surface built with the append menu from one without", () => {
        expect(
            hasAppendMenu({ get: (name) => (name === "appendMenuOverride" ? {} : null) as never }),
        ).toBe(true);
        expect(hasAppendMenu({ get: () => null })).toBe(false);
    });
});
