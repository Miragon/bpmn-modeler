// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UNDO_HISTORY_HINT_SHOWN_MS, mountUndoHistoryHint } from "./undoHistoryHint";

const TEXT = "Undo history was reset by a change made outside this editor.";

function mount() {
    const host = document.body.appendChild(document.createElement("div"));
    return { host, view: mountUndoHistoryHint(host, (text) => `[de] ${text}`) };
}

const regionOf = (host: HTMLElement) => host.querySelector<HTMLElement>("[role='status']");

beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
});

describe("mountUndoHistoryHint", () => {
    it("mounts an empty, hidden polite status region, so the hint is announced reliably", () => {
        const { host } = mount();

        expect(regionOf(host)?.getAttribute("aria-live")).toBe("polite");
        expect(regionOf(host)?.textContent).toBe("");
        expect(regionOf(host)?.hidden).toBe(true);
    });

    it("shows the translated text, then hides it again", () => {
        const { host, view } = mount();

        view.show(TEXT);

        expect(regionOf(host)?.textContent).toBe(`[de] ${TEXT}`);
        expect(regionOf(host)?.hidden).toBe(false);
        vi.advanceTimersByTime(UNDO_HISTORY_HINT_SHOWN_MS);
        expect(regionOf(host)?.hidden).toBe(true);
        expect(regionOf(host)?.textContent).toBe("");
    });

    it("shows a hint shown again for its full time", () => {
        const { host, view } = mount();

        view.show(TEXT);
        vi.advanceTimersByTime(UNDO_HISTORY_HINT_SHOWN_MS - 1);
        view.show(TEXT);
        vi.advanceTimersByTime(UNDO_HISTORY_HINT_SHOWN_MS - 1);

        expect(regionOf(host)?.hidden).toBe(false);
        expect(host.querySelectorAll("[role='status']")).toHaveLength(1);
    });
});
