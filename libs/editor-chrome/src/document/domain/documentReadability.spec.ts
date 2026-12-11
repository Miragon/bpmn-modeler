import { describe, expect, it } from "vitest";

import {
    emptyDocument,
    HostDocumentReadability,
    lockReasonOf,
    readOnlyBannerDueAt,
    READ_ONLY_BANNER_DELAY_MS,
    READ_ONLY_BANNER_KEYS,
    readOnlyBannerTexts,
    unreadableCauseOf,
} from "./documentReadability";

describe("HostDocumentReadability", () => {
    it("becomes unreadable on the first rejected text", () => {
        const readability = new HostDocumentReadability();
        readability.textImported();

        expect(readability.textRejected("unreadableText")).toEqual({
            kind: "becameUnreadable",
            cause: "unreadableText",
        });
        expect(readability.isUnreadable).toBe(true);
    });

    it("stays unreadable through a stream of rejected texts without saying so again", () => {
        const readability = new HostDocumentReadability();
        readability.textImported();
        readability.textRejected("unreadableText");

        expect(readability.textRejected("unreadableText")).toBeUndefined();
        expect(readability.textRejected("unreadableText")).toBeUndefined();
    });

    it("becomes readable with the next imported text", () => {
        const readability = new HostDocumentReadability();
        readability.textRejected("unreadableText");

        expect(readability.textImported()).toEqual({ kind: "becameReadable" });
        expect(readability.isUnreadable).toBe(false);
    });

    it("says when the cause changes while unreadable, and not when it stays", () => {
        const readability = new HostDocumentReadability();
        readability.textRejected("emptyDocument");

        expect(readability.textRejected("unreadableText")).toEqual({
            kind: "causeChanged",
            cause: "unreadableText",
        });
        expect(readability.textRejected("unreadableText")).toBeUndefined();
        expect(readability.textRejected("emptyDocument")).toEqual({
            kind: "causeChanged",
            cause: "emptyDocument",
        });
        expect(readability.isUnreadable).toBe(true);
    });

    it("becomes readable with the next imported text after an emptied document", () => {
        const readability = new HostDocumentReadability();
        readability.textRejected("emptyDocument");

        expect(readability.textImported()).toEqual({ kind: "becameReadable" });
    });

    it("changes nothing on an imported text while readable", () => {
        const readability = new HostDocumentReadability();

        expect(readability.textImported()).toBeUndefined();
    });
});

describe("unreadableCauseOf", () => {
    it.each([
        {
            name: "a text the editor rejected",
            error: { code: "unreadableText" },
            cause: "unreadableText",
        },
        {
            name: "a failure of the editor itself",
            error: new Error("Modeler is not initialized!"),
            cause: undefined,
        },
        { name: "an emptied document", error: emptyDocument(), cause: "emptyDocument" },
        { name: "nothing", error: undefined, cause: undefined },
        { name: "a null rejection", error: null, cause: undefined },
    ])("$name: $cause", ({ error, cause }) => {
        expect(unreadableCauseOf(error)).toBe(cause);
    });
});

describe("emptyDocument", () => {
    it("says in the page's log that the document is empty", () => {
        expect(emptyDocument().message).toBe("The document is empty.");
    });
});

describe("lockReasonOf", () => {
    it.each(["unreadableText", "emptyDocument"] as const)(
        "locks %s as an unreadable document",
        (cause) => {
            expect(lockReasonOf(cause)).toBe("documentUnreadable");
        },
    );
});

describe("readOnlyBannerDueAt", () => {
    it.each([
        { name: "no refusal", refusedAt: undefined, due: 1000 + READ_ONLY_BANNER_DELAY_MS },
        { name: "a refused edit before the delay", refusedAt: 1200, due: 1200 },
        {
            name: "a refused edit after the delay",
            refusedAt: 2500,
            due: 1000 + READ_ONLY_BANNER_DELAY_MS,
        },
    ])("shows the banner 800 ms after the rejection, or at $name", ({ refusedAt, due }) => {
        expect(READ_ONLY_BANNER_DELAY_MS).toBe(800);
        expect(readOnlyBannerDueAt(1000, refusedAt)).toBe(due);
    });
});

describe("readOnlyBannerTexts", () => {
    it("says what holds and until when, without promising the last valid version", () => {
        expect(readOnlyBannerTexts("unreadableText")).toEqual({
            message:
                "This file isn't a valid BPMN diagram right now. The diagram is read-only until the text is valid again.",
            returned: "The diagram can be edited again.",
        });
    });
});

describe("readOnlyBannerTexts of an emptied document", () => {
    it("says the file is empty and returns with the same words", () => {
        expect(readOnlyBannerTexts("emptyDocument")).toEqual({
            message:
                "This file is empty right now. The diagram is read-only until the file has a diagram again.",
            returned: "The diagram can be edited again.",
        });
    });
});

describe("READ_ONLY_BANNER_KEYS", () => {
    it("lists every banner text once", () => {
        const unreadable = readOnlyBannerTexts("unreadableText");
        const empty = readOnlyBannerTexts("emptyDocument");

        expect(READ_ONLY_BANNER_KEYS).toEqual([
            unreadable.message,
            unreadable.returned,
            empty.message,
        ]);
    });
});
