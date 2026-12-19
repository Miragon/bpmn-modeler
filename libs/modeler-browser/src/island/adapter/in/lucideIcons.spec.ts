import {
    ArrowLeft,
    CircleX,
    Map,
    Maximize,
    Minus,
    Pause,
    Play,
    Plus,
    RotateCcw,
    ScrollText,
    Square,
    TriangleAlert,
    X as Close,
} from "lucide";
import { describe, expect, it } from "vitest";

import {
    ARROW_LEFT,
    CIRCLE_X,
    MAP,
    MAXIMIZE,
    MINUS,
    PAUSE,
    PLAY,
    PLUS,
    ROTATE_CCW,
    SCROLL_TEXT,
    SQUARE,
    TRIANGLE_ALERT,
    X,
} from "./lucideIcons";

// The nodes are copied, not imported, so the packages ship these icons and not the whole set.
describe("the vendored Lucide icons", () => {
    it.each([
        ["play", PLAY, Play],
        ["square", SQUARE, Square],
        ["circle-x", CIRCLE_X, CircleX],
        ["triangle-alert", TRIANGLE_ALERT, TriangleAlert],
        ["pause", PAUSE, Pause],
        ["rotate-ccw", ROTATE_CCW, RotateCcw],
        ["scroll-text", SCROLL_TEXT, ScrollText],
        ["x", X, Close],
        ["minus", MINUS, Minus],
        ["plus", PLUS, Plus],
        ["maximize", MAXIMIZE, Maximize],
        ["map", MAP, Map],
        ["arrow-left", ARROW_LEFT, ArrowLeft],
    ])("keep %s as the pinned Lucide release draws it", (_, vendored, lucide) => {
        expect(vendored).toEqual(lucide);
    });
});
