export interface TypeAliasBody {
    readonly name: string;
    readonly line: number;
    /** The nodes of the type the alias names. */
    readonly nodes: number;
    /** The type's syntax with the alias's own name and its type parameters numbered; every other name and literal stays. */
    readonly shape: string;
    /** One string literal type or a union of them: a value set, not a shape. */
    readonly stringLiteralsOnly: boolean;
}
