import { describe, expect, it } from "vitest";

import {
    LOADING_STARTUP_FOCUS,
    type StartupFocus,
    type StartupFocusEvent,
    startupFocusAfter,
} from "./startupFocus";

const asked = (pageHeldFocus: boolean): StartupFocus => ({
    stage: "loading",
    hostAsked: true,
    pageHeldFocus,
});
const ready: StartupFocus = { stage: "ready" };
const hostAskedForFocus: StartupFocusEvent = { kind: "hostAskedForFocus" };
const pageFocused: StartupFocusEvent = { kind: "pageFocused" };
const canvasReady = (pageHasFocus: boolean): StartupFocusEvent => ({
    kind: "canvasReady",
    pageHasFocus,
});

describe("startup focus rules", () => {
    it("holds the focus on the page when the host asks before the canvas exists", () => {
        expect(startupFocusAfter(LOADING_STARTUP_FOCUS, hostAskedForFocus)).toEqual({
            state: asked(false),
            effects: ["holdFocusOnPage"],
        });
    });

    it.each([false, true])(
        "holds the focus afresh when the host asks again (page held focus before: %s)",
        (pageHeldFocus) => {
            expect(startupFocusAfter(asked(pageHeldFocus), hostAskedForFocus)).toEqual({
                state: asked(false),
                effects: ["holdFocusOnPage"],
            });
        },
    );

    it("focuses the canvas at once when the host asks after it is ready", () => {
        expect(startupFocusAfter(ready, hostAskedForFocus)).toEqual({
            state: ready,
            effects: ["focusCanvas"],
        });
    });

    it.each<[string, StartupFocus, StartupFocus]>([
        ["after the host asked", asked(false), asked(true)],
        ["when the page already held it", asked(true), asked(true)],
        ["before the host asked", LOADING_STARTUP_FOCUS, LOADING_STARTUP_FOCUS],
        ["once the canvas is ready", ready, ready],
    ])("records the page gaining focus only while a request is held: %s", (_, state, next) => {
        expect(startupFocusAfter(state, pageFocused)).toEqual({ state: next, effects: [] });
    });

    describe("when the canvas becomes ready", () => {
        it.each<[string, boolean, boolean]>([
            ["the page has the focus it held, kept or got back", true, true],
            ["the focus never reached the page", false, false],
            ["the page got focus only now", false, true],
        ])("moves the held focus to the canvas: %s", (_, pageHeldFocus, pageHasFocus) => {
            expect(startupFocusAfter(asked(pageHeldFocus), canvasReady(pageHasFocus))).toEqual({
                state: ready,
                effects: ["releasePage", "focusCanvas"],
            });
        });

        it("leaves the focus where the user took it after the page held it", () => {
            expect(startupFocusAfter(asked(true), canvasReady(false))).toEqual({
                state: ready,
                effects: ["releasePage"],
            });
        });

        it.each([false, true])(
            "does nothing when the host has not asked (page has focus: %s)",
            (pageHasFocus) => {
                expect(startupFocusAfter(LOADING_STARTUP_FOCUS, canvasReady(pageHasFocus))).toEqual(
                    { state: ready, effects: [] },
                );
            },
        );

        it("ignores a second ready", () => {
            expect(startupFocusAfter(ready, canvasReady(true))).toEqual({
                state: ready,
                effects: [],
            });
        });
    });
});
