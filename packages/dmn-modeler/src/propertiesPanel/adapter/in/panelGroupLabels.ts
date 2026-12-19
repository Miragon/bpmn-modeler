import type { Translate } from "@miragon/bpmn-modeler-types";

interface PanelGroup {
    readonly label?: string;
    readonly [property: string]: unknown;
}

type GroupsUpdater = (groups: PanelGroup[]) => PanelGroup[];

interface PanelProvider {
    getGroups(element: unknown): GroupsUpdater;
}

interface PropertiesPanel {
    registerProvider(priority: number, provider: PanelProvider): void;
}

// Below the 500 of dmn-js-properties-panel's Camunda provider, so every group it adds is in.
const AFTER_DMN_PROVIDERS = 100;

/**
 * dmn-js-properties-panel writes its group labels ("General", "Documentation", …)
 * as plain English and translates only the entries, so the headings are translated here.
 */
export class PanelGroupLabels implements PanelProvider {
    static readonly $inject = ["propertiesPanel", "translate"];

    constructor(
        propertiesPanel: PropertiesPanel,
        private readonly translate: Translate,
    ) {
        propertiesPanel.registerProvider(AFTER_DMN_PROVIDERS, this);
    }

    getGroups(): GroupsUpdater {
        return (groups) =>
            groups.map((group) =>
                group.label === undefined
                    ? group
                    : { ...group, label: this.translate(group.label) },
            );
    }
}

export const PanelGroupLabelsModule = {
    __init__: ["panelGroupLabels"],
    panelGroupLabels: ["type", PanelGroupLabels],
};
