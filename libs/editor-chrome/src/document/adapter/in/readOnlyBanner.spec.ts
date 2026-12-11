// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { READ_ONLY_SHOWN_ATTRIBUTE, mountReadOnlyBanner } from "./readOnlyBanner";

const TEXTS = {
    message: "This file isn't a valid BPMN diagram right now.",
    returned: "The diagram can be edited again.",
};

function mount(translate = (text: string) => text) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    return { host, view: mountReadOnlyBanner(host, translate) };
}

const alertOf = (host: HTMLElement) => host.querySelector<HTMLElement>("[role='alert']");
const announcerOf = (host: HTMLElement) => host.querySelector<HTMLElement>("[aria-live='polite']");

afterEach(() => {
    document.body.replaceChildren();
});

describe("mountReadOnlyBanner", () => {
    it("mounts an empty polite region and no banner, so the return is announced reliably", () => {
        const { host } = mount();

        expect(alertOf(host)).toBeNull();
        expect(announcerOf(host)?.textContent).toBe("");
        expect(host.hasAttribute(READ_ONLY_SHOWN_ATTRIBUTE)).toBe(false);
    });

    it("shows one alert with the translated text and an icon, and marks its host", () => {
        const { host, view } = mount((text) => `[de] ${text}`);

        view.show(TEXTS);
        view.show(TEXTS);

        expect(host.querySelectorAll("[role='alert']")).toHaveLength(1);
        expect(alertOf(host)?.textContent).toBe(`[de] ${TEXTS.message}`);
        expect(alertOf(host)?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
        expect(host.hasAttribute(READ_ONLY_SHOWN_ATTRIBUTE)).toBe(true);
    });

    it("removes the banner at once and announces the return when asked", () => {
        const { host, view } = mount();
        view.show(TEXTS);

        view.hide(true);

        expect(alertOf(host)).toBeNull();
        expect(host.hasAttribute(READ_ONLY_SHOWN_ATTRIBUTE)).toBe(false);
        expect(announcerOf(host)?.textContent).toBe(TEXTS.returned);
    });

    it("announces nothing for a banner that never showed", () => {
        const { host, view } = mount();

        view.hide(false);

        expect(announcerOf(host)?.textContent).toBe("");
    });

    it("clears the last announcement when it shows again", () => {
        const { host, view } = mount();
        view.show(TEXTS);
        view.hide(true);

        view.show(TEXTS);

        expect(announcerOf(host)?.textContent).toBe("");
    });

    it("updates the text of a shown banner in place, so the alert is not inserted again", () => {
        const { host, view } = mount();
        view.show(TEXTS);
        const shown = alertOf(host);

        view.show({ message: "This file is empty right now.", returned: TEXTS.returned });

        expect(host.querySelectorAll("[role='alert']")).toHaveLength(1);
        expect(alertOf(host)).toBe(shown);
        expect(alertOf(host)?.textContent).toBe("This file is empty right now.");
    });
});
