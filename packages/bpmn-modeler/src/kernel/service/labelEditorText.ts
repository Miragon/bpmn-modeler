import type { TextRange } from "../domain/labelEditAcrossImport";

// Offsets count the characters of the editor's text nodes, read and written the same way.
function offsetIn(content: HTMLElement, node: Node, offset: number): number {
    const prefix = document.createRange();
    prefix.selectNodeContents(content);
    prefix.setEnd(node, offset);
    return prefix.toString().length;
}

function positionAt(content: HTMLElement, offset: number): { node: Node; offset: number } {
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let remaining = offset;
    let last: Text | undefined;
    for (
        let node = walker.nextNode() as Text | null;
        node;
        node = walker.nextNode() as Text | null
    ) {
        if (remaining <= node.length) {
            return { node, offset: remaining };
        }
        remaining -= node.length;
        last = node;
    }
    return last ? { node: last, offset: last.length } : { node: content, offset: 0 };
}

/** The editor's raw text, untrimmed, and the selection in it when it has one. */
export function readTextAndCaret(content: HTMLElement): { text: string; caret?: TextRange } {
    const text = content.innerText;
    const selection = window.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : undefined;
    if (
        !range ||
        !content.contains(range.startContainer) ||
        !content.contains(range.endContainer)
    ) {
        return { text };
    }
    return {
        text,
        caret: {
            start: offsetIn(content, range.startContainer, range.startOffset),
            end: offsetIn(content, range.endContainer, range.endOffset),
        },
    };
}

/** Puts `text` into the editor, focuses it and selects `caret`. */
export function writeTextAndCaret(content: HTMLElement, text: string, caret: TextRange): void {
    content.innerText = text;
    // The text box grows with its text only on input.
    content.dispatchEvent(new Event("input", { bubbles: true }));
    content.focus();
    const start = positionAt(content, caret.start);
    const end = positionAt(content, caret.end);
    const range = document.createRange();
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
}
