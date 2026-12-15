export interface ListedStatement {
    readonly line: number;
    /** The statements it holds at any depth, itself included; a block is none. */
    readonly statements: number;
    /** Its syntax with identifiers erased; property names, literals and types stay. */
    readonly shape: string;
}

/** The statements of one block, `case` or `default` clause inside a function. */
export interface StatementList {
    /** The functions around it by their index among the file's functions in source order, outermost first. */
    readonly enclosing: readonly number[];
    readonly statements: readonly ListedStatement[];
}
