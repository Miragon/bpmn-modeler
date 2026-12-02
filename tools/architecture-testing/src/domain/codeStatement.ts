export interface CodeStatement {
    /** The names it declares; none for a statement such as a call or an export list. */
    readonly names: readonly string[];
    /** Its tokens joined by a space, so comments and whitespace do not count. */
    readonly code: string;
}
