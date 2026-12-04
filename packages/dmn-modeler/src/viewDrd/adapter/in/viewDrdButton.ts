import { ARROW_LEFT, createButton, createElement, islandIcon } from "@miragon/bpmn-modeler-browser";
import type { Translate } from "@miragon/bpmn-modeler-types";

import type { DrdLink } from "../../domain/drdLink";

// dmn-js attaches only the open view's container, so at most one of these is in the instance.
const VIEW_CONTAINERS =
    ".dmn-decision-table-container, .dmn-literal-expression-container, .dmn-boxed-expression-container";

/** The way back from a decision's view to the DRD: one button at the top left, named by the DRD. */
export class ViewDrdButton<Link extends DrdLink> {
    private readonly island = createElement("div", "dmn-view-drd modeler-island");
    private readonly label = createElement("span", "dmn-view-drd__label");
    private link?: Link;

    constructor(onBack: (link: Link) => void) {
        const button = createButton("dmn-view-drd__button modeler-island-button", () => {
            if (this.link) {
                onBack(this.link);
            }
        });
        button.append(islandIcon(ARROW_LEFT), this.label);
        this.island.append(button);
    }

    /**
     * Shows `link` atop the open view inside `container`, labelled in the view's language. It sits
     * beside the view's container, not in it: dmn-js re-renders that container when it reopens the
     * view (`setLocale`) and would drop it.
     */
    show(link: Link, container: HTMLElement, translate: Translate): void {
        const parent = container.querySelector<HTMLElement>(VIEW_CONTAINERS)?.parentElement;
        if (!parent) {
            this.hide();
            return;
        }
        this.link = link;
        this.label.textContent = translate("View DRD: {name}", { name: link.drdName });
        if (parent.firstElementChild !== this.island) {
            parent.prepend(this.island);
        }
    }

    hide(): void {
        this.link = undefined;
        this.island.remove();
    }
}
