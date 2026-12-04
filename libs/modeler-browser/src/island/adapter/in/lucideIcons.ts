// Copied from Lucide 1.81.0 (ISC, https://lucide.dev), so the packages ship these four icons and not the set.

/** A Lucide icon: its SVG children as tag and attributes. */
export type IconNode = ReadonlyArray<readonly [string, Readonly<Record<string, string>>]>;

export const PLAY: IconNode = [
    [
        "path",
        { d: "M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" },
    ],
];

export const SQUARE: IconNode = [["rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }]];

export const CIRCLE_X: IconNode = [
    ["circle", { cx: "12", cy: "12", r: "10" }],
    ["path", { d: "m15 9-6 6" }],
    ["path", { d: "m9 9 6 6" }],
];

export const TRIANGLE_ALERT: IconNode = [
    ["path", { d: "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" }],
    ["path", { d: "M12 9v4" }],
    ["path", { d: "M12 17h.01" }],
];
