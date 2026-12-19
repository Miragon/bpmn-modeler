import { hasFileExtension } from "../../kernel/domain/modelerFileExtension";
import type { ChoicePrompt } from "../../kernel/domain/prompts";
import { uriDisplayName } from "../../kernel/domain/workspacePath";
import { PICK_DIAGRAM_DIFF_PLACEHOLDER } from "./compareTexts";
import type { DiffFileExtension } from "./diffFileExtension";

/** The two versions of one file a multi-file diff compares, by URI. */
export interface ComparedVersions {
    readonly before: string;
    readonly after: string;
    /** The newer version's absolute path, as the host reads it from its URI. */
    readonly path: string;
}

/** A changed diagram of a multi-file diff that the diagram diff of its format opens. */
export interface DiagramDiffChoice extends ComparedVersions {
    readonly extension: DiffFileExtension;
    readonly fileName: string;
}

/**
 * The diagrams of a multi-file diff (a commit or branch comparison) that a
 * diagram diff opens, since VS Code's multi diff editor renders every file as
 * text. Both versions must be diagrams of the format: a file renamed into one
 * has no diagram to compare it with.
 */
export function diagramDiffChoices(
    pairs: readonly ComparedVersions[],
    extensions: readonly DiffFileExtension[],
): DiagramDiffChoice[] {
    return pairs.flatMap((pair) => {
        const fileName = uriDisplayName(pair.after);
        const extension = extensions.find(
            (candidate) =>
                hasFileExtension(fileName, candidate) &&
                hasFileExtension(uriDisplayName(pair.before), candidate),
        );
        return extension ? [{ ...pair, extension, fileName }] : [];
    });
}

/**
 * What a multi-file diff's diagrams leave to do: tell the user, open the only
 * one, or let them pick. A diagram is named by its newer version's URI, which
 * a multi-file diff lists once.
 */
export type DiagramDiffOffer =
    | { readonly kind: "none" }
    | { readonly kind: "single"; readonly after: string }
    | { readonly kind: "several"; readonly prompt: ChoicePrompt<string> };

export function diagramDiffOffer(choices: readonly DiagramDiffChoice[]): DiagramDiffOffer {
    if (choices.length === 0) {
        return { kind: "none" };
    }
    if (choices.length === 1) {
        return { kind: "single", after: choices[0].after };
    }
    return {
        kind: "several",
        prompt: {
            id: "diagramDiff",
            placeholder: PICK_DIAGRAM_DIFF_PLACEHOLDER,
            items: choices.map(({ fileName, path, after }) => ({
                label: fileName,
                path,
                value: after,
            })),
        },
    };
}
