/**
 * bpmn-js DI service that intercepts the `elementTemplates.select` event
 * from the properties panel and opens a modern overlay for template selection.
 *
 * Renders a Preact component tree into a container appended to the canvas
 * parent (`.bjs-container`), which it covers and no more, providing search,
 * category filtering, and a parameter preview before applying a chosen template.
 */
import { render, h } from "preact";
import { ChooserOverlay } from "./components/ChooserOverlay";
import { chooserRequest } from "../../domain/chooserSession";
import { fallbackTranslate } from "../../domain/translate";
import type { TemplateOffer } from "./templateOffer";
import type { ElementTemplateView, Translate } from "@miragon/bpmn-modeler-types";
import { getBusinessObject } from "bpmn-js/lib/util/ModelUtil";
import type { Element } from "bpmn-js/lib/model/Types";
import type EventBus from "diagram-js/lib/core/EventBus";
import type Canvas from "diagram-js/lib/core/Canvas";

/** The `config.connectorsExtension` value injected into the chooser. */
interface ElementTemplateChooserConfig {
    elementTemplateChooser?: boolean;
}

/** Minimal surface of the bpmn-js element-templates service used by the chooser. */
interface ElementTemplatesService {
    getLatest(element: Element): ElementTemplateView[];
    applyTemplate(element: Element, template: ElementTemplateView): void;
}

interface InjectorLike {
    get<T = unknown>(name: string, strict: false): T | null;
}

/** The one open chooser: the element it was opened for and how to act on it. */
interface ChooserSession {
    element: Element;
    focusSearch(): void;
    cancel(): void;
}

/**
 * Opens the element template chooser overlay when the properties panel
 * fires an `elementTemplates.select` event.
 *
 * Resolves the matching templates for the selected element, renders the
 * overlay, and applies the chosen template when the user confirms. At most
 * one chooser is open; it closes when the selection changes, its element
 * leaves the diagram, or the diagram is destroyed.
 */
class ElementTemplateChooser {
    static $inject = [
        "config.connectorsExtension",
        "eventBus",
        "elementTemplates",
        "canvas",
        "injector",
    ];

    private session: ChooserSession | null = null;

    constructor(
        config: ElementTemplateChooserConfig | null,
        eventBus: EventBus,
        elementTemplates: ElementTemplatesService,
        canvas: Canvas,
        injector: InjectorLike,
    ) {
        const enableChooser = !config || config.elementTemplateChooser !== false;

        if (!enableChooser) {
            return;
        }

        const translate = injector.get<Translate>("translate", false) ?? fallbackTranslate;
        const offer = injector.get<TemplateOffer>("elementTemplateOffer", false);

        eventBus.on<{ element: Element }>("elementTemplates.select", (event) => {
            const { element } = event;
            const request = chooserRequest(this.session?.element.id, element.id);

            if (request.kind === "keep") {
                this.session?.focusSearch();
                return;
            }
            if (request.kind === "replace") {
                this.session?.cancel();
            }

            this.open(element, elementTemplates, canvas, translate, offer)
                .then((template) => {
                    elementTemplates.applyTemplate(element, template);
                })
                .catch((err: unknown) => {
                    if (err !== "user-canceled") {
                        console.error("elementTemplate.select :: error", err);
                    }
                });
        });

        eventBus.on(["selection.changed", "diagram.destroy"], () => this.session?.cancel());
        eventBus.on<{ element: Element }>(["shape.remove", "connection.remove"], (event) => {
            if (event.element === this.session?.element) {
                this.session.cancel();
            }
        });
    }

    /**
     * Opens the chooser overlay for the given BPMN element.
     *
     * @param element The selected BPMN element.
     * @param elementTemplates The bpmn-js element templates service.
     * @param canvas The bpmn-js canvas service.
     * @param offer Narrows the templates to the offered ones; every template without it.
     * @returns A promise that resolves with the chosen template or rejects on cancel.
     */
    private open(
        element: Element,
        elementTemplates: ElementTemplatesService,
        canvas: Canvas,
        translate: Translate,
        offer: TemplateOffer | null,
    ): Promise<ElementTemplateView> {
        return new Promise((resolve, reject) => {
            const templates: ElementTemplateView[] = elementTemplates
                .getLatest(element)
                .filter((t: ElementTemplateView) => !isTemplateApplied(element, t))
                .filter((t: ElementTemplateView) => offer?.isOffered(t) ?? true);

            const container = document.createElement("div");
            container.className = "etc-overlay-root";
            const canvasContainer: HTMLElement = canvas.getContainer();
            // The overlay mounts on the canvas parent, outside the instance's
            // themed container, so copy the instance's `data-bpmn-theme` and
            // `data-bpmn-contrast` onto its own root — otherwise a dark instance
            // would show a light chooser.
            const themedRoot = canvasContainer.closest("[data-bpmn-theme]");
            for (const attribute of ["data-bpmn-theme", "data-bpmn-contrast"]) {
                const value = themedRoot?.getAttribute(attribute);
                if (value) {
                    container.setAttribute(attribute, value);
                }
            }
            canvasContainer.parentElement!.appendChild(container);

            const close = () => {
                this.session = null;
                render(null, container);
                container.remove();
            };

            const onSelect = (template: ElementTemplateView) => {
                close();
                resolve(template);
            };

            const onCancel = () => {
                close();
                reject("user-canceled");
            };

            this.session = {
                element,
                focusSearch: () =>
                    container.querySelector<HTMLInputElement>(".etc-search-input")?.focus(),
                cancel: onCancel,
            };
            render(h(ChooserOverlay, { templates, translate, onSelect, onCancel }), container);
        });
    }
}

/**
 * Checks whether the given template is already applied to the element.
 *
 * @param element The BPMN element to check.
 * @param template The template to check against.
 * @returns `true` if the template is currently applied.
 */
function isTemplateApplied(element: Element, template: ElementTemplateView): boolean {
    const bo = getBusinessObject(element);
    return bo ? bo.get("modelerTemplate") === template.id : false;
}

export { ElementTemplateChooser };
