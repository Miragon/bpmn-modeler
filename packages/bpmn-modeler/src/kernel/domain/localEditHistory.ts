import type { LocalEditStep } from "./localEditStep";

/** What one root command of the command stack stands for. */
export type RecordedEdit =
    | { readonly kind: "steps"; readonly steps: readonly LocalEditStep[] }
    /** Follows from other edits and runs again on its own, such as align-to-origin. */
    | { readonly kind: "derived" }
    /** An edit no step can describe, such as a create. */
    | { readonly kind: "opaque"; readonly command: string };

export type ReplayableEdits =
    | { readonly kind: "steps"; readonly edits: readonly (readonly LocalEditStep[])[] }
    | { readonly kind: "notReplayable"; readonly command: string };

/**
 * The root commands since the last import, aligned with the command stack:
 * an undo takes the last one off, a redo puts it back, a new edit ends the redos.
 */
export class LocalEditHistory {
    private constructor(
        private readonly done: readonly RecordedEdit[],
        private readonly undoneEdits: readonly RecordedEdit[],
    ) {}

    static empty(): LocalEditHistory {
        return new LocalEditHistory([], []);
    }

    recorded(edit: RecordedEdit): LocalEditHistory {
        return new LocalEditHistory([...this.done, edit], []);
    }

    undone(): LocalEditHistory {
        const last = this.done.at(-1);
        return last === undefined
            ? this
            : new LocalEditHistory(this.done.slice(0, -1), [...this.undoneEdits, last]);
    }

    redone(): LocalEditHistory {
        const next = this.undoneEdits.at(-1);
        return next === undefined
            ? this
            : new LocalEditHistory([...this.done, next], this.undoneEdits.slice(0, -1));
    }

    /** The steps to apply again, in order; one edit no step describes makes the whole window unreplayable. */
    replayable(): ReplayableEdits {
        const opaque = this.done.find((edit) => edit.kind === "opaque");
        if (opaque?.kind === "opaque") {
            return { kind: "notReplayable", command: opaque.command };
        }
        return {
            kind: "steps",
            edits: this.done.flatMap((edit) => (edit.kind === "steps" ? [edit.steps] : [])),
        };
    }
}
