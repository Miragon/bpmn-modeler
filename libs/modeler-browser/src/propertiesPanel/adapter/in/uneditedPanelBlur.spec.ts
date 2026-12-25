import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { holdUneditedPanelBlur } from "./uneditedPanelBlur";

type FieldTag = "input" | "textarea";

let stop: () => void;

beforeEach(() => {
    stop = holdUneditedPanelBlur();
});

afterEach(() => {
    stop();
    document.body.replaceChildren();
});

function drawField(tag: FieldTag = "input", containerClass = "bio-properties-panel") {
    const container = document.createElement("div");
    container.className = containerClass;
    const entry = document.createElement("div");
    entry.dataset.entryId = "query";
    const field = document.createElement(tag);
    field.name = "query";
    entry.append(field);
    container.append(entry);
    document.body.append(container);
    return field;
}

/** The panel library's blur handler: preact/compat registers an input's `onBlur` as `focusout`. */
function commitsOnBlur(field: HTMLElement): string[] {
    const commits: string[] = [];
    field.addEventListener("focusout", () => commits.push("commit"));
    return commits;
}

describe("a properties panel field that loses the focus", () => {
    it.each<FieldTag>(["input", "textarea"])("commits nothing for an unedited %s", (tag) => {
        const field = drawField(tag);
        const commits = commitsOnBlur(field);

        field.focus();
        field.blur();

        expect(commits).toEqual([]);
    });

    it("commits after an input event", () => {
        const field = drawField();
        const commits = commitsOnBlur(field);

        field.focus();
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.blur();

        expect(commits).toEqual(["commit"]);
    });

    it("commits nothing when it is visited again after an edit", () => {
        const field = drawField();
        const commits = commitsOnBlur(field);
        field.focus();
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.blur();

        field.focus();
        field.blur();

        expect(commits).toEqual(["commit"]);
    });

    // An undo puts the stored value back into the field, which may not show all of it.
    it("commits nothing once the field shows another text than the edited one", () => {
        const field = drawField();
        const commits = commitsOnBlur(field);
        field.focus();
        field.value = "typed";
        field.dispatchEvent(new Event("input", { bubbles: true }));

        field.value = "put back";
        // The browser tells a text that differs from the one at the focus right before the blur.
        field.dispatchEvent(new Event("change", { bubbles: true }));
        field.blur();

        expect(commits).toEqual([]);
    });

    // The library draws a pasted text itself, so no input event follows.
    it.each([
        { paste: "commits a pasted text", drawn: "pasted", left: "pasted", expected: ["commit"] },
        {
            paste: "commits nothing once a pasted text is undone",
            drawn: "pasted",
            left: "stored",
            expected: [],
        },
        {
            paste: "commits nothing after a paste that brought no text",
            drawn: "stored",
            left: "stored",
            expected: [],
        },
    ])("$paste", async ({ drawn, left, expected }) => {
        const field = drawField();
        const commits = commitsOnBlur(field);
        field.value = "stored";
        field.focus();
        field.dispatchEvent(new Event("paste", { bubbles: true }));
        field.value = drawn;
        await new Promise((resolve) => setTimeout(resolve));

        field.value = left;
        field.blur();

        expect(commits).toEqual(expected);
    });

    describe("whose text its pop-up edits", () => {
        /** The library writes the pop-up's text into the field itself and gives it the focus back. */
        function editInPopup(field: HTMLInputElement | HTMLTextAreaElement, entryId: string): void {
            const popup = document.createElement("div");
            popup.className = "bio-properties-panel-popup";
            const editor = document.createElement("textarea");
            editor.name = entryId;
            popup.append(editor);
            document.body.append(popup);
            editor.focus();
            editor.value = "Approve order\n";
            editor.dispatchEvent(new Event("input", { bubbles: true }));
            field.value = editor.value;
            popup.remove();
        }

        it("commits the text of the pop-up once", () => {
            const field = drawField("textarea");
            const commits = commitsOnBlur(field);

            editInPopup(field, field.name);
            field.focus();
            field.blur();
            expect(commits).toEqual(["commit"]);

            field.focus();
            field.blur();
            expect(commits).toEqual(["commit"]);
        });

        it("commits nothing for the field of another entry", () => {
            const field = drawField("textarea");
            const commits = commitsOnBlur(field);

            editInPopup(field, "documentation");
            field.focus();
            field.blur();

            expect(commits).toEqual([]);
        });
    });

    it("commits a toggled checkbox", () => {
        const field = drawField() as HTMLInputElement;
        field.type = "checkbox";
        const commits = commitsOnBlur(field);

        field.focus();
        field.click();
        field.blur();

        expect(commits).toEqual(["commit"]);
    });

    it("still tells a combobox, which closes its list on blur", () => {
        const field = drawField();
        field.setAttribute("role", "combobox");
        const closes = commitsOnBlur(field);

        field.focus();
        field.blur();

        expect(closes).toEqual(["commit"]);
    });

    it("still tells a field outside the panel", () => {
        const field = drawField("input", "some-other-form");
        const blurs = commitsOnBlur(field);

        field.focus();
        field.blur();

        expect(blurs).toEqual(["commit"]);
    });

    it("commits again once the hold has stopped", () => {
        const visitedBefore = drawField();
        const commitsBefore = commitsOnBlur(visitedBefore);
        visitedBefore.focus();

        stop();
        visitedBefore.blur();
        visitedBefore.focus();
        visitedBefore.blur();

        expect(commitsBefore).toEqual(["commit", "commit"]);
    });
});
