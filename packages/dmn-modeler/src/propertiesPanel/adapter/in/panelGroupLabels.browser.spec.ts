import { afterEach, describe, expect, it } from "vitest";

import { createModeler } from "../../../composition/createModeler";
import { decisionXml } from "../../../diff/__fixtures__/diffXml";
import type { DmnModelerHandle } from "../../../modeler/port/publicApi";

const modelers: DmnModelerHandle[] = [];
const mounts: HTMLElement[] = [];

async function germanModelerPanel(): Promise<HTMLElement> {
    const container = document.createElement("div");
    container.style.cssText = "position: relative; width: 800px; height: 500px;";
    const panelParent = document.createElement("div");
    document.body.append(container, panelParent);
    mounts.push(container, panelParent);
    const modeler = await createModeler(container, {
        locale: "de",
        propertiesPanel: { parent: panelParent },
    });
    modelers.push(modeler);
    await modeler.loadDiagram(decisionXml());
    return panelParent;
}

const groupTitles = (panel: HTMLElement) =>
    Array.from(
        panel.querySelectorAll(".bio-properties-panel-group-header-title"),
        (title) => title.textContent,
    );

afterEach(async () => {
    // The locale is page-global.
    await modelers[0]?.setLocale("en");
    modelers.splice(0).forEach((modeler) => modeler.destroy());
    mounts.splice(0).forEach((mount) => mount.remove());
});

describe("the DRD properties panel (real dmn-js-properties-panel)", () => {
    it("shows its group headings in the modeler's language", async () => {
        const panel = await germanModelerPanel();

        await expect.poll(() => groupTitles(panel)).toEqual(["Allgemein", "Dokumentation"]);
    });
});
