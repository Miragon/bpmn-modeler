import { CircleX, createElement } from "lucide";

import type { ReadOnlyBannerTexts } from "../../domain/documentReadability";
import type { ReadOnlyBannerView } from "../../port/readOnlyCanvas";

/** Set on the banner's host while the banner shows; the palette's read-only look keys off it. */
export const READ_ONLY_SHOWN_ATTRIBUTE = "data-read-only-shown";

/**
 * The status box that says why the canvas is read-only, mounted once on the
 * canvas's host. The alert is inserted once per episode, so a screen reader
 * announces it once, and a new cause only replaces its text; the polite region that announces the return exists, empty,
 * from the start, since a region inserted together with its text is not
 * announced reliably.
 */
export function mountReadOnlyBanner(
    host: HTMLElement,
    translate: (text: string) => string,
): ReadOnlyBannerView {
    host.classList.add("read-only-host");
    const announcer = document.createElement("div");
    announcer.className = "read-only-announcer";
    announcer.setAttribute("aria-live", "polite");
    host.appendChild(announcer);
    let banner: { readonly box: HTMLElement; readonly text: HTMLElement } | undefined;
    let returned = "";

    return {
        show(texts: ReadOnlyBannerTexts): void {
            returned = texts.returned;
            announcer.textContent = "";
            if (banner) {
                banner.text.textContent = translate(texts.message);
                return;
            }
            const box = document.createElement("div");
            box.className = "read-only-banner";
            box.setAttribute("role", "alert");
            const text = document.createElement("span");
            text.textContent = translate(texts.message);
            box.append(
                createElement(CircleX, {
                    "width": 16,
                    "height": 16,
                    "stroke-width": 2.5,
                    "aria-hidden": "true",
                    "class": "read-only-banner-icon",
                }),
                text,
            );
            banner = { box, text };
            host.appendChild(box);
            host.setAttribute(READ_ONLY_SHOWN_ATTRIBUTE, "");
        },
        hide(announceReturn: boolean): void {
            banner?.box.remove();
            banner = undefined;
            host.removeAttribute(READ_ONLY_SHOWN_ATTRIBUTE);
            if (announceReturn) {
                announcer.textContent = translate(returned);
            }
        },
    };
}
