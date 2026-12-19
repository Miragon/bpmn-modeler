import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it } from "vitest";

import { createDesigner } from "../composition/createDesigner";
import { createViewer } from "../composition/createViewer";
import { mountWithPanel, removeMounts } from "../testing/surfaceMount";
import { FAR_FROM_ORIGIN_XML } from "./bpmnXml";

type Sheet = "viewer.css" | "design.css";

interface Surface {
    loadDiagram(xml: string): Promise<unknown>;
    destroy(): void;
}

const surfaces: Surface[] = [];

async function mount(sheet: Sheet, theme: "light" | "dark"): Promise<HTMLElement> {
    const { container, panel } = mountWithPanel(1000, 700);
    const surface: Surface =
        sheet === "viewer.css"
            ? await createViewer(container, { theme })
            : await createDesigner(container, { propertiesPanel: { parent: panel }, theme });
    surfaces.push(surface);
    await surface.loadDiagram(FAR_FROM_ORIGIN_XML);
    return container;
}

function role(container: HTMLElement, name: string): string {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    container.querySelector(".djs-container")!.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
}

/** Simulate's states, with a sheet that loads the island's rules after token simulation's chrome. */
export function describeSimulateSheet(sheet: Sheet): void {
    afterEach(async () => {
        await userEvent.unhover(document.body);
        surfaces.splice(0).forEach((surface) => surface.destroy());
        removeMounts();
    });

    describe(`Simulate with ${sheet}`, () => {
        it.each(["light", "dark"] as const)(
            "reads Stop on the accent, also while hovered, in %s",
            async (theme) => {
                const container = await mount(sheet, theme);
                const button = container.querySelector<HTMLElement>(
                    ".simulate-island .bts-toggle-mode",
                )!;
                await userEvent.click(button);
                const stop = () => getComputedStyle(button);
                expect([stop().backgroundColor, stop().color]).toEqual([
                    role(container, "--modeler-accent"),
                    role(container, "--modeler-on-accent"),
                ]);
                await userEvent.hover(button);
                expect([stop().backgroundColor, stop().color]).toEqual([
                    role(container, "--modeler-accent"),
                    role(container, "--modeler-on-accent"),
                ]);
            },
        );

        it("keeps token simulation's palette out of sight while idle", async () => {
            const container = await mount(sheet, "light");

            expect(getComputedStyle(container.querySelector(".bts-palette")!).display).toBe("none");
        });
    });
}
