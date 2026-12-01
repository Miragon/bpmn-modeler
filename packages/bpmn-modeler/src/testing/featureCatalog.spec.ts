import { describe, expect, it } from "vitest";

import { COVERED_THROUGH, FEATURE_ROWS, READONLY_FEATURE_ROWS } from "./featureCatalog";

// A factory is any function a feature folder's `adapter/in/*Feature.ts` exports.
const factoryFiles = import.meta.glob<Record<string, unknown>>("../*/adapter/in/*Feature.ts", {
    eager: true,
});

const exportedFactories = Object.values(factoryFiles).flatMap((moduleExports) =>
    Object.entries(moduleExports).filter(([, value]) => typeof value === "function"),
);

const rows = [...FEATURE_ROWS, ...READONLY_FEATURE_ROWS];

describe("the feature catalog", () => {
    it("reads the factory files", () => {
        expect(exportedFactories.length).toBeGreaterThan(rows.length / 2);
    });

    it("has a row for every exported feature factory", () => {
        const factoriesWithRows = new Set<unknown>(rows.map(({ factory }) => factory));

        const missing = exportedFactories
            .filter(
                ([name, factory]) => !factoriesWithRows.has(factory) && !(name in COVERED_THROUGH),
            )
            .map(([name]) => name);

        expect(missing).toEqual([]);
    });

    it("lists only rows that build an exported factory", () => {
        const exported = new Set(exportedFactories.map(([, factory]) => factory));

        expect(
            rows.filter(({ factory }) => !exported.has(factory)).map(({ label }) => label),
        ).toEqual([]);
    });

    it.each(Object.entries(COVERED_THROUGH))(
        "covers %s through factories that exist and have rows",
        (name, coveringFactories) => {
            const rowFactoryNames = rows.map(({ factory }) => factory.name);

            expect(exportedFactories.map(([exportedName]) => exportedName)).toContain(name);
            expect(rowFactoryNames).toEqual(expect.arrayContaining([...coveringFactories]));
        },
    );
});
