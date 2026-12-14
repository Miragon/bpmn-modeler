import { describe, expect, it } from "vitest";

import { diOrderOnExport, type PlaneAtExport } from "./diOrder";

interface Plane {
    readonly canvas: string;
    readonly follows?: Record<string, string[]>;
    readonly replaced?: Record<string, string>;
    readonly followedOnOpen?: Record<string, string[]>;
}

const ids = (order: string) => (order === "" ? [] : order.split(" "));

function plane({
    canvas,
    follows = {},
    replaced = {},
    followedOnOpen = {},
}: Plane): PlaneAtExport<string> {
    return {
        canvasOrder: ids(canvas),
        mustFollow: (di) => follows[di] ?? [],
        replaced: (di) => replaced[di],
        followedOnOpen: (di) => followedOnOpen[di] ?? [],
    };
}

function exported(remembered: string, at: Plane) {
    const { remembered: kept, written } = diOrderOnExport(ids(remembered), plane(at));
    return { remembered: kept.join(" "), written: written.join(" ") };
}

describe("diOrderOnExport", () => {
    it.each<{ name: string; remembered: string; plane: Plane; written: string }>([
        {
            name: "writes the canvas order when nothing is remembered",
            remembered: "",
            plane: { canvas: "A B C" },
            written: "A B C",
        },
        {
            name: "keeps the remembered order of a canvas a drag reordered",
            remembered: "A B C",
            plane: { canvas: "B C A" },
            written: "A B C",
        },
        {
            name: "leaves out a remembered DI the canvas no longer holds",
            remembered: "A B C",
            plane: { canvas: "C A" },
            written: "A C",
        },
        {
            name: "puts a new DI right after its canvas predecessor",
            remembered: "B A C",
            plane: { canvas: "A N B C" },
            written: "B A N C",
        },
        {
            name: "puts a new DI first when it is first on the canvas",
            remembered: "B A",
            plane: { canvas: "N A B" },
            written: "N B A",
        },
        {
            name: "keeps a run of new DI in canvas order after their predecessor",
            remembered: "B A",
            plane: { canvas: "A N1 N2 B" },
            written: "B A N1 N2",
        },
        {
            name: "puts a type change's new DI in the place of the DI it replaced",
            remembered: "A B C",
            plane: { canvas: "A C B2", replaced: { B2: "B" } },
            written: "A B2 C",
        },
        {
            name: "puts a DI that replaced a new one in the place of the remembered DI that started the chain",
            remembered: "A B C",
            plane: { canvas: "A C B3", replaced: { B3: "B2", B2: "B" } },
            written: "A B3 C",
        },
        {
            name: "puts a new DI after its canvas predecessor when the replaced DI is unknown",
            remembered: "A C",
            plane: { canvas: "C A B2", replaced: { B2: "B" } },
            written: "A B2 C",
        },
        {
            name: "puts a DI right after a container whose DI came later",
            remembered: "T X S",
            plane: { canvas: "X S T", follows: { T: ["S"] } },
            written: "X S T",
        },
        {
            name: "keeps a DI that already follows its container in place",
            remembered: "S X T",
            plane: { canvas: "X S T", follows: { T: ["S"] } },
            written: "S X T",
        },
        {
            name: "puts a boundary event's DI after its host's",
            remembered: "C E A",
            plane: { canvas: "C A E", follows: { E: ["A"] } },
            written: "C A E",
        },
        {
            name: "puts a DI after the later of its container and its host",
            remembered: "E H P",
            plane: { canvas: "P H E", follows: { E: ["P", "H"], H: ["P"] } },
            written: "P H E",
        },
        {
            name: "puts a DI after the later of its host and its container, in either order",
            remembered: "E H P",
            plane: { canvas: "P H E", follows: { E: ["H", "P"], H: ["P"] } },
            written: "P H E",
        },
        {
            name: "puts a DI after its container whatever the canvas order",
            remembered: "T S",
            plane: { canvas: "T S", follows: { T: ["S"] } },
            written: "S T",
        },
        {
            name: "ignores a container the canvas no longer holds though its place is remembered",
            remembered: "T B S",
            plane: { canvas: "B T", follows: { T: ["S"] } },
            written: "T B",
        },
        {
            name: "puts new DI that replaced the same one after it in canvas order",
            remembered: "A B C",
            plane: { canvas: "A C N1 N2", replaced: { N1: "B", N2: "B" } },
            written: "A N1 N2 C",
        },
        {
            name: "keeps the remembered order of DI moved after one container",
            remembered: "T2 T1 S",
            plane: { canvas: "S T1 T2", follows: { T1: ["S"], T2: ["S"] } },
            written: "S T2 T1",
        },
        {
            name: "keeps a moved container's children after it",
            remembered: "X C P",
            plane: { canvas: "P C X", follows: { C: ["P"], X: ["C"] } },
            written: "P C X",
        },
        {
            name: "keeps a child that already lies after its moved container in place",
            remembered: "C P X",
            plane: { canvas: "P C X", follows: { C: ["P"], X: ["C"] } },
            written: "P C X",
        },
        {
            name: "puts a moved DI before a DI the file had after its container",
            remembered: "T S Y",
            plane: { canvas: "S T Y", follows: { T: ["S"] } },
            written: "S T Y",
        },
        {
            name: "ignores a container the canvas does not hold",
            remembered: "T B",
            plane: { canvas: "B T", follows: { T: ["S"] } },
            written: "T B",
        },
        {
            name: "puts a type change's new DI after its host when its old place lay before it",
            remembered: "I H",
            plane: { canvas: "H E", replaced: { E: "I" }, follows: { E: ["H"] } },
            written: "H E",
        },
        {
            name: "keeps a DI the file had before its container in place",
            remembered: "T S",
            plane: { canvas: "S T", follows: { T: ["S"] }, followedOnOpen: { T: ["S"] } },
            written: "T S",
        },
        {
            name: "keeps a boundary event's DI the file had before its host in place",
            remembered: "E H",
            plane: { canvas: "H E", follows: { E: ["H"] }, followedOnOpen: { E: ["H"] } },
            written: "E H",
        },
        {
            name: "puts a DI after a container it was not in when the file was opened",
            remembered: "T S Q",
            plane: { canvas: "Q S T", follows: { T: ["Q"] }, followedOnOpen: { T: ["S"] } },
            written: "S Q T",
        },
        {
            name: "keeps a type change's DI in place when the DI it replaced lay before its container in the file",
            remembered: "T S",
            plane: {
                canvas: "S T2",
                replaced: { T2: "T" },
                follows: { T2: ["S"] },
                followedOnOpen: { T: ["S"] },
            },
            written: "T2 S",
        },
        {
            name: "keeps a DI in place before its container when the container's type changed",
            remembered: "T S",
            plane: {
                canvas: "S2 T",
                replaced: { S2: "S" },
                follows: { T: ["S2"] },
                followedOnOpen: { T: ["S"] },
            },
            written: "T S2",
        },
    ])("$name", ({ remembered, plane: at, written }) => {
        expect(exported(remembered, at).written).toBe(written);
    });

    it.each<{ name: string; remembered: string; plane: Plane; kept: string }>([
        {
            name: "keeps a deleted DI's place, so its undo gets it back",
            remembered: "A B C",
            plane: { canvas: "A C" },
            kept: "A B C",
        },
        {
            name: "remembers a new DI where it was written",
            remembered: "B A C",
            plane: { canvas: "A N B C" },
            kept: "B A N C",
        },
        {
            name: "remembers a new DI first when it is first on the canvas",
            remembered: "B A",
            plane: { canvas: "N A B" },
            kept: "N B A",
        },
        {
            name: "remembers a type change's new DI right after the one it replaced",
            remembered: "A B C",
            plane: { canvas: "A C B2", replaced: { B2: "B" } },
            kept: "A B B2 C",
        },
        {
            name: "does not remember the place a container gave a DI",
            remembered: "T S",
            plane: { canvas: "S T", follows: { T: ["S"] } },
            kept: "T S",
        },
        {
            name: "remembers a new DI after its predecessor's remembered place, not its written one",
            remembered: "T S",
            plane: { canvas: "S T N", follows: { T: ["S"] } },
            kept: "T N S",
        },
    ])("$name", ({ remembered, plane: at, kept }) => {
        expect(exported(remembered, at).remembered).toBe(kept);
    });

    it("gives the file order back when an undo takes a DI out of the container it was moved into", () => {
        const moved = exported("T S", { canvas: "S T", follows: { T: ["S"] } });
        const undone = exported(moved.remembered, { canvas: "S T" });

        expect([moved.written, undone.written]).toEqual(["S T", "T S"]);
    });

    it("keeps a new DI in place when a later drag reorders the canvas", () => {
        const added = exported("A B", { canvas: "A N B" });
        const dragged = exported(added.remembered, { canvas: "B A N" });

        expect(dragged.written).toBe("A N B");
    });
});
