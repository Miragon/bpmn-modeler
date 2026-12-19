/** A call or `new` named as written: `this.logger.info(…)` calls `info` on `logger`. */
export interface CallSite {
    readonly construct: boolean;
    /** Unset when the callee is neither a name nor a property, such as `handlers[0]`. */
    readonly callee?: string;
    /**
     * Unset for a bare name and for a property of `this`. A property of a call's
     * result has none in TypeScript; in Kotlin it has that call's callee, the
     * `thisLogger` of `thisLogger().warn`.
     */
    readonly receiver?: string;
    /** Kotlin, which constructs without `new`: the call is what a `throw` raises. */
    readonly thrown?: boolean;
}

export interface TextLiteral {
    readonly line: number;
    /** One for a plain literal; a template's literal stretches around its placeholders, in order. */
    readonly parts: readonly string[];
    /**
     * Every call and `new` whose arguments hold the literal, outermost first, up to
     * the nearest function or lambda around it: code a callee runs is no value it is handed.
     */
    readonly argumentOf: readonly CallSite[];
    /**
     * Kotlin: the call whose parentheses the nearest lambda around the literal
     * follows, `require` in `require(ok) { "…" }`. A class body after a
     * supertype's constructor call counts as such a lambda.
     */
    readonly trailingLambdaOf?: CallSite;
}
