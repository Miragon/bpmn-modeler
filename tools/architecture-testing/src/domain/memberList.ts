export interface MemberList {
    readonly line: number;
    /** An interface's name, or the alias whose type is the type literal, alone or as a part of an intersection; unset for any other type literal. */
    readonly name?: string;
    /** Each member's text once, in source order: without comments, line breaks, a leading `readonly` and the closing `;` or `,`. */
    readonly members: readonly string[];
    /** Every name in an interface's `extends` clause or in the other parts of a type literal's intersection. */
    readonly relatedNames: readonly string[];
}
