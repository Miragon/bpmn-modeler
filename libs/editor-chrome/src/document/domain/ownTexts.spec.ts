import { describe, expect, it } from "vitest";

import { EARLIER_IMPORTS_KEPT, OwnTexts, TEXTS_KEPT_PER_IMPORT } from "./ownTexts";

function pageShowing(content: string): OwnTexts {
    const texts = new OwnTexts();
    texts.imported(content, 0);
    return texts;
}

describe("OwnTexts", () => {
    it("names nothing while the page edited nothing", () => {
        expect(pageShowing("base").around(0)).toEqual([]);
    });

    it("gives the text the edits were made on for a text that accounts for none of them", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.sent(2, "two");

        expect(texts.around(0)).toEqual([{ shown: "two", expected: "base" }]);
    });

    it("starts from the last settled edit while the canvas shows it", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.sent(2, "two");

        expect(texts.around(1)).toEqual([{ shown: "two", expected: "one" }]);
        expect(texts.around(2)).toEqual([]);
    });

    it("keeps an import's texts until a text accounts for each of its edits", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.sent(2, "two");
        texts.imported("peer", 0);

        expect(texts.around(1)).toEqual([{ shown: "base", expected: "one" }]);
        texts.imported("peer+one", 1);
        expect(texts.around(2)).toEqual([{ shown: "one", expected: "two" }]);
        texts.imported("peer+two", 2);
        expect(texts.around(2)).toEqual([]);
    });

    it("tells the edits before and after an import apart", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.imported("peer", 0);
        texts.sent(2, "peer+two");

        expect(texts.around(1)).toEqual([
            { shown: "base", expected: "one" },
            { shown: "peer+two", expected: "peer" },
        ]);
    });

    it("explains nothing by an edit that is off the canvas and stays off", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.imported("peer", 0);

        expect(texts.around(0)).toEqual([]);
    });

    it("drops the texts of a taken off edit once the host was done with it and sent no text", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.imported("peer", 0);
        texts.answered(1);

        expect(texts.around(1)).toEqual([]);
    });

    it("keeps the texts of a taken off edit the host still works on", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.sent(2, "two");
        texts.imported("peer", 0);
        texts.answered(1);

        expect(texts.around(2)).toEqual([{ shown: "one", expected: "two" }]);
    });

    it("goes on from a refused edit the canvas still shows", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.answered(1);
        texts.sent(2, "two");

        expect(texts.around(1)).toEqual([{ shown: "two", expected: "one" }]);
    });

    it("keeps the newest texts of a page whose edits nobody answers", () => {
        const texts = pageShowing("base");
        const last = TEXTS_KEPT_PER_IMPORT + 3;
        for (let n = 1; n <= last; n++) texts.sent(n, `edit ${n}`);
        const oldest = last - TEXTS_KEPT_PER_IMPORT + 1;

        expect(texts.around(last - 1)).toEqual([
            { shown: `edit ${last}`, expected: `edit ${last - 1}` },
        ]);
        // Too long ago to tell our edits apart, so they count as an outside change.
        expect(texts.around(oldest - 1)).toEqual([]);
        expect(texts.around(oldest)).toHaveLength(1);
    });

    it("keeps the texts of the last imports only", () => {
        const texts = pageShowing("base");
        const imports = EARLIER_IMPORTS_KEPT + 2;
        for (let n = 1; n <= imports; n++) {
            texts.sent(n, `edit ${n}`);
            texts.imported(`peer ${n}`, 0);
        }

        expect(texts.around(imports).map(({ expected }) => expected)).toEqual(
            Array.from({ length: EARLIER_IMPORTS_KEPT }, (_, at) => `edit ${at + 3}`),
        );
    });

    it("spends none of the kept imports on one without edits", () => {
        const texts = pageShowing("base");
        texts.sent(5, "late");
        texts.imported("peer", 0);
        for (let n = 1; n <= EARLIER_IMPORTS_KEPT; n++) texts.imported(`peer ${n}`, 0);

        expect(texts.around(5)).toEqual([{ shown: "base", expected: "late" }]);
    });

    it("keeps no text of a page that has imported none", () => {
        const texts = new OwnTexts();
        texts.sent(1, "one");
        texts.sent(2, "two");

        expect(texts.around(1)).toEqual([]);
    });

    it("forgets every text", () => {
        const texts = pageShowing("base");
        texts.sent(1, "one");
        texts.imported("peer", 0);
        texts.sent(2, "two");
        texts.forget();

        expect(texts.around(2)).toEqual([]);
        texts.sent(3, "three");
        expect(texts.around(2)).toEqual([]);
    });
});
