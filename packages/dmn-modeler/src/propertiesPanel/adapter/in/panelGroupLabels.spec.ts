import { describe, expect, it } from "vitest";

import { PanelGroupLabels } from "./panelGroupLabels";

type Provider = Parameters<
    ConstructorParameters<typeof PanelGroupLabels>[0]["registerProvider"]
>[1];

function registeredProvider(): { priority: number; provider: Provider } {
    let registered: { priority: number; provider: Provider } | undefined;
    new PanelGroupLabels(
        { registerProvider: (priority, provider) => (registered = { priority, provider }) },
        (template) => `de:${template}`,
    );
    return registered!;
}

describe("PanelGroupLabels", () => {
    it("runs after dmn-js-properties-panel's providers, which register at 1000 and 500", () => {
        expect(registeredProvider().priority).toBeLessThan(500);
    });

    it("translates the label of every group", () => {
        const { provider } = registeredProvider();

        const groups = provider.getGroups({})([
            { id: "general", label: "General", entries: [] },
            { id: "documentation", label: "Documentation", entries: [] },
        ]);

        expect(groups.map((group) => group.label)).toEqual(["de:General", "de:Documentation"]);
    });

    it("keeps the rest of each group", () => {
        const entries = [{ id: "name" }];
        const { provider } = registeredProvider();

        const [group] = provider.getGroups({})([{ id: "general", label: "General", entries }]);

        expect(group).toEqual({ id: "general", label: "de:General", entries });
    });

    it("leaves a group without a label alone", () => {
        const { provider } = registeredProvider();

        const [group] = provider.getGroups({})([{ id: "custom", entries: [] }]);

        expect(group).toEqual({ id: "custom", entries: [] });
    });
});
