import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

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

async function openWithDecisionNamed(name: string) {
    const container = document.createElement("div");
    container.style.cssText = "position: relative; width: 800px; height: 500px;";
    const panel = document.createElement("div");
    document.body.append(container, panel);
    mounts.push(container, panel);
    const modeler = await createModeler(container, { propertiesPanel: { parent: panel } });
    modelers.push(modeler);
    await modeler.loadDiagram(decisionXml().replace('name="Surcharge"', `name="${name}"`));
    const decision = modeler
        .getService<{ get(id: string): unknown }>("elementRegistry")
        .get("Decision_2");
    modeler.getService<{ select(element: unknown): void }>("selection").select(decision);
    await expect.poll(() => nameField(panel)?.value).toBe(name);
    return { modeler, panel };
}

describe("a field of the DRD properties panel that loses the focus", () => {
    // The panel library commits the trimmed text on blur, which renames the decision's variable too.
    it("keeps the space at the end of a decision's name nobody edited", async () => {
        const { modeler, panel } = await openWithDecisionNamed("Surcharge ");
        const stored = await modeler.exportDiagram();

        nameField(panel)!.focus();
        nameField(panel)!.blur();

        expect(await modeler.exportDiagram()).toBe(stored);
    });

    it("still trims a name entered in the pop-up editor", async () => {
        const { modeler, panel } = await openWithDecisionNamed("Surcharge");
        panel
            .querySelector<HTMLElement>(
                '[data-entry-id="name"] .bio-properties-panel-open-feel-popup',
            )!
            .click();
        const editor = () =>
            document.querySelector<HTMLTextAreaElement>(".bio-properties-panel-popup textarea");
        await expect.poll(() => document.activeElement === editor()).toBe(true);

        editor()!.select();
        await userEvent.keyboard("Extra charge{Enter}{Escape}");
        await expect.poll(() => document.activeElement === nameField(panel)).toBe(true);
        nameField(panel)!.blur();

        expect(await modeler.exportDiagram()).toContain('id="Decision_2" name="Extra charge"');
    });
});
