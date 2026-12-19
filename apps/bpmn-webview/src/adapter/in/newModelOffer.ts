import { i18n } from "@miragon/bpmn-modeler-i18n";

import { NEW_MODEL_OFFER_TEXTS } from "../../domain/newModelOfferTexts";
import "./newModelOffer.css";

export interface NewModelOffer {
    show(): void;
    remove(): void;
}

/**
 * The page's only content while an empty file has no execution platform
 * because the user dismissed the prompt: a way to be asked again.
 */
export function createNewModelOffer(root: HTMLElement, onChoose: () => void): NewModelOffer {
    let offer: HTMLElement | undefined;

    function remove(): void {
        offer?.remove();
        offer = undefined;
    }

    function show(): void {
        remove();
        offer = document.createElement("section");
        offer.className = "new-model-offer";
        const message = document.createElement("p");
        message.textContent = i18n.translate(NEW_MODEL_OFFER_TEXTS.empty);
        const choose = document.createElement("button");
        choose.type = "button";
        choose.textContent = i18n.translate(NEW_MODEL_OFFER_TEXTS.choose);
        choose.addEventListener("click", onChoose);
        offer.append(message, choose);
        root.append(offer);
        choose.focus();
    }

    return { show, remove };
}
