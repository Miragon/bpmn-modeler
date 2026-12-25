import { afterEach, describe, expect, it } from "vitest";

import { createModeler } from "./createModeler";
import { decisionXml } from "../diff/__fixtures__/diffXml";
import type { DmnModelerHandle } from "../modeler/port/publicApi";

const modelers: DmnModelerHandle[] = [];
const mounts: HTMLElement[] = [];

afterEach(() => {
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    mounts.splice(0).forEach((mount) => mount.remove());
});

const nameField = (panel: HTMLElement) =>
    panel.querySelector<HTMLTextAreaElement>('[data-entry-id="name"] textarea');

describe("a field of the DRD properties panel left without an edit", () => {
    // The panel library commits the trimmed text on blur, which renames the decision's variable too.
    it("keeps the space at the end of a decision's name", async () => {
        const container = document.createElement("div");
        container.style.cssText = "position: relative; width: 800px; height: 500px;";
        const panel = document.createElement("div");
        document.body.append(container, panel);
        mounts.push(container, panel);
        const modeler = await createModeler(container, { propertiesPanel: { parent: panel } });
        modelers.push(modeler);
        await modeler.loadDiagram(decisionXml().replace('name="Surcharge"', 'name="Surcharge "'));
        const stored = await modeler.exportDiagram();
        const decision = modeler
            .getService<{ get(id: string): unknown }>("elementRegistry")
            .get("Decision_2");
        modeler.getService<{ select(element: unknown): void }>("selection").select(decision);
        await expect.poll(() => nameField(panel)?.value).toBe("Surcharge ");

        nameField(panel)!.focus();
        nameField(panel)!.blur();

        expect(await modeler.exportDiagram()).toBe(stored);
    });
});
