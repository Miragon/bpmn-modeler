// Reads of our page that Playwright runs inside it: each is serialised on its
// own, so it may use no import and no value of this module.

/* global document */

export function isDragUnderWayInPage(): boolean {
    return (
        document.querySelector(".djs-drag-group, .djs-dragging") !== null ||
        [...document.body.classList].some((name) => name.startsWith("djs-cursor"))
    );
}

export function shapeCountInPage(): number {
    return document.querySelectorAll(".djs-container .djs-element.djs-shape").length;
}
