// Each feature builds on the kernel with only stubs for the names it declares in
// `requires`: a name it injects from another feature without declaring it fails here.
import Modeler from "bpmn-js/lib/Modeler";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import { afterEach, describe, expect, it } from "vitest";

import { elementTemplates } from "../../elementTemplates/adapter/in/elementTemplatesFeature";
import { camunda8 } from "../../engines/adapter/in/camunda8Feature";
import { neutralPanel } from "../../propertiesPanel/adapter/in/neutralPanelFeature";
import { propertiesPanel } from "../../propertiesPanel/adapter/in/propertiesPanelFeature";
import {
    FEATURE_ROWS,
    type FeatureRow,
    READONLY_FEATURE_ROWS,
    stubsFor,
} from "../../testing/featureCatalog";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { createSurface } from "../createSurface";

const labelled = (rows: readonly FeatureRow[]) => rows.map((row) => [row.label, row] as const);

describe("each feature builds alone", () => {
    afterEach(removeMounts);

    it.each(labelled(FEATURE_ROWS))("%s", async (_label, { build }) => {
        const mount = mountWithPanel();
        const { container, panel } = mount;
        const feature = await build(mount);

        const surface = await createSurface(container, {
            base: Modeler,
            features: [stubsFor(feature, mount), feature],
            extraRoots: [panel],
        });

        expect(surface.base).toBe("modeler");
        await afterPaint();
        surface.destroy();
    });

    it.each(labelled(READONLY_FEATURE_ROWS))("%s on the viewer base", async (_label, { build }) => {
        const mount = mountWithPanel();
        const { container, panel } = mount;
        const feature = await build(mount);

        const surface = await createSurface(container, {
            base: NavigatedViewer,
            features: [stubsFor(feature, mount), feature],
            extraRoots: [panel],
        });

        expect(surface.base).toBe("viewer");
        await afterPaint();
        surface.destroy();
    });

    it("fails element templates on the forked panel, which no engine renders in", async () => {
        const { container, panel } = mountWithPanel();
        await expect(
            createSurface(container, {
                base: Modeler,
                features: [
                    neutralPanel(),
                    propertiesPanel({ parent: panel }),
                    await elementTemplates("c7"),
                ],
                extraRoots: [panel],
            }),
        ).rejects.toThrow('feature "elementTemplates" requires "bpmnPropertiesProvider"');
    });

    it("fails element templates built for the other engine", async () => {
        const { container, panel } = mountWithPanel();
        await expect(
            createSurface(container, {
                base: Modeler,
                features: [
                    await camunda8(),
                    propertiesPanel({ parent: panel }),
                    await elementTemplates("c7"),
                ],
                extraRoots: [panel],
            }),
        ).rejects.toThrow('feature "elementTemplates" requires "camunda7Engine"');
    });

    it("fails the forked panel without the properties panel that gives it a parent", async () => {
        const { container, panel } = mountWithPanel();
        await expect(
            createSurface(container, {
                base: Modeler,
                features: [neutralPanel()],
                extraRoots: [panel],
            }),
        ).rejects.toThrow('feature "neutralPanel" requires "propertiesPanelRoot"');
    });
});
