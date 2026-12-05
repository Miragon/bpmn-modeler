// Copied from Lucide 1.81.0 (ISC, https://lucide.dev), so the packages ship these icons and not the set.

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

export const MINUS: IconNode = [["path", { d: "M5 12h14" }]];

export const PLUS: IconNode = [
    ["path", { d: "M5 12h14" }],
    ["path", { d: "M12 5v14" }],
];

export const MAXIMIZE: IconNode = [
    ["path", { d: "M8 3H5a2 2 0 0 0-2 2v3" }],
    ["path", { d: "M21 8V5a2 2 0 0 0-2-2h-3" }],
    ["path", { d: "M3 16v3a2 2 0 0 0 2 2h3" }],
    ["path", { d: "M16 21h3a2 2 0 0 0 2-2v-3" }],
];

export const MAP: IconNode = [
    [
        "path",
        {
            d: "M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z",
        },
    ],
    ["path", { d: "M15 5.764v15" }],
    ["path", { d: "M9 3.236v15" }],
];

export const ARROW_LEFT: IconNode = [
    ["path", { d: "m12 19-7-7 7-7" }],
    ["path", { d: "M19 12H5" }],
];
