/** Each attribute's value by its qualified name. */
export type AttributeValues = Readonly<Record<string, string>>;

/**
 * The merged values of a tag both sides changed differently, `clash` to
 * refuse it, or `undefined` to merge it attribute by attribute.
 */
export type ClashResolver = (
    localName: string,
    sides: { base: AttributeValues; ours: AttributeValues; theirs: AttributeValues },
) => AttributeValues | "clash" | undefined;

export type TagLineMerge =
    | { readonly kind: "merged"; readonly line: string }
    /** Both sides changed these attributes (`#text` for the text between tags) differently. */
    | { readonly kind: "conflict"; readonly attributes: readonly string[] }
    /** The three lines do not hold the same tags in the same order. */
    | { readonly kind: "notAligned" };

const TAG = /<(\/?)([\w.:-]+)((?:\s(?:"[^"<]*"|'[^'<]*'|[^'"<>])*)?)\/?>/g;
const ATTRIBUTE = /\s([\w.:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

interface Attribute {
    readonly name: string;
    readonly value: string;
    /** The attribute with its leading whitespace, as written. */
    readonly raw: string;
    readonly quote: '"' | "'";
}

type Token =
    | { readonly kind: "text"; readonly text: string }
    | {
          readonly kind: "tag";
          readonly name: string;
          readonly closing: boolean;
          readonly selfClosing: boolean;
          readonly attributes: readonly Attribute[];
          readonly raw: string;
      };

function tokensOf(line: string): Token[] {
    const tokens: Token[] = [];
    let at = 0;
    for (const match of line.matchAll(TAG)) {
        tokens.push({ kind: "text", text: line.slice(at, match.index) });
        tokens.push({
            kind: "tag",
            name: match[2],
            closing: match[1] === "/",
            selfClosing: match[0].endsWith("/>"),
            attributes: [...match[3].matchAll(ATTRIBUTE)].map((attribute) => ({
                name: attribute[1],
                value: attribute[3] ?? attribute[4],
                raw: attribute[0],
                quote: attribute[3] === undefined ? "'" : '"',
            })),
            raw: match[0],
        });
        at = match.index + match[0].length;
    }
    tokens.push({ kind: "text", text: line.slice(at) });
    return tokens;
}

const sameShape = (a: Token, b: Token): boolean =>
    a.kind === "text"
        ? b.kind === "text"
        : b.kind === "tag" &&
          a.name === b.name &&
          a.closing === b.closing &&
          a.selfClosing === b.selfClosing;

const valuesOf = (attributes: readonly Attribute[]): Record<string, string> =>
    Object.fromEntries(attributes.map(({ name, value }) => [name, value]));

/** `theirs` start tag with the merged values: its order and quotes, our added attributes behind. */
function rendered(theirs: Extract<Token, { kind: "tag" }>, merged: AttributeValues): string {
    let raw = theirs.raw;
    for (const attribute of theirs.attributes) {
        const value = merged[attribute.name];
        if (value === attribute.value) continue;
        const replacement =
            value === undefined
                ? ""
                : ` ${attribute.name}=${quoted(value, attribute.quote)}`;
        raw = raw.replace(attribute.raw, replacement);
    }
    const held = new Set(theirs.attributes.map(({ name }) => name));
    const added = Object.entries(merged)
        .filter(([name]) => !held.has(name))
        .map(([name, value]) => ` ${name}=${quoted(value, '"')}`)
        .join("");
    if (!added) return raw;
    const end = raw.endsWith("/>") ? raw.length - 2 : raw.length - 1;
    const beforeEnd = raw.slice(0, end);
    const trimmed = beforeEnd.trimEnd();
    return `${trimmed}${added}${beforeEnd.slice(trimmed.length)}${raw.slice(end)}`;
}

function quoted(value: string, quote: '"' | "'"): string {
    const fits = !value.includes(quote);
    const used = fits ? quote : quote === '"' ? "'" : '"';
    return `${used}${value}${used}`;
}

/** The attributes either side changed, in the peer's order. */
function changedNames(sides: {
    base: AttributeValues;
    ours: AttributeValues;
    theirs: AttributeValues;
}): string[] {
    const names = new Set([...Object.keys(sides.theirs), ...Object.keys(sides.ours), ...Object.keys(sides.base)]);
    return [...names].filter(
        (name) => sides.ours[name] !== sides.base[name] || sides.theirs[name] !== sides.base[name],
    );
}

/** Three-way merge of one value; `clash` where both changed it differently. */
function mergedValue<T>(base: T, ours: T, theirs: T): { value: T } | "clash" {
    if (ours === base || ours === theirs) return { value: theirs };
    if (theirs === base) return { value: ours };
    return "clash";
}

/**
 * One line merged tag by tag and attribute by attribute where all three hold
 * the same tags in the same order: a value one side changed takes that side's,
 * a value both changed alike goes in once, and a value both changed
 * differently is a conflict. A tag both sides changed differently is first
 * put to `resolve`, which may answer its values or refuse it. The
 * peer's line keeps its attribute order and quotes; an attribute only our side
 * added goes behind its attributes.
 */
export function mergeTagLine(
    base: string,
    ours: string,
    theirs: string,
    resolve?: ClashResolver,
): TagLineMerge {
    const [baseTokens, ourTokens, theirTokens] = [base, ours, theirs].map(tokensOf);
    const aligned =
        baseTokens.length === ourTokens.length &&
        baseTokens.length === theirTokens.length &&
        baseTokens.every(
            (token, index) =>
                sameShape(token, ourTokens[index]) && sameShape(token, theirTokens[index]),
        );
    if (!aligned) return { kind: "notAligned" };
    const clashes: string[] = [];
    const parts = theirTokens.map((theirToken, index) => {
        const baseToken = baseTokens[index];
        const ourToken = ourTokens[index];
        if (theirToken.kind === "text" || baseToken.kind === "text" || ourToken.kind === "text") {
            const text = (token: Token) => (token.kind === "text" ? token.text : "");
            const merged = mergedValue(text(baseToken), text(ourToken), text(theirToken));
            if (merged === "clash") {
                clashes.push("#text");
                return text(theirToken);
            }
            return merged.value;
        }
        const sides = {
            base: valuesOf(baseToken.attributes),
            ours: valuesOf(ourToken.attributes),
            theirs: valuesOf(theirToken.attributes),
        };
        const bothChanged =
            ourToken.raw !== baseToken.raw &&
            theirToken.raw !== baseToken.raw &&
            ourToken.raw !== theirToken.raw;
        const resolved = bothChanged
            ? resolve?.(theirToken.name.slice(theirToken.name.indexOf(":") + 1), sides)
            : undefined;
        if (resolved === "clash") {
            clashes.push(...changedNames(sides));
            return theirToken.raw;
        }
        if (resolved) return rendered(theirToken, resolved);
        const names = new Set([
            ...Object.keys(sides.base),
            ...Object.keys(sides.ours),
            ...Object.keys(sides.theirs),
        ]);
        const merged: Record<string, string> = {};
        const tagClashes: string[] = [];
        for (const name of names) {
            const value = mergedValue(sides.base[name], sides.ours[name], sides.theirs[name]);
            if (value === "clash") tagClashes.push(name);
            else if (value.value !== undefined) merged[name] = value.value;
        }
        if (tagClashes.length === 0) return rendered(theirToken, merged);
        clashes.push(...tagClashes);
        return theirToken.raw;
    });
    if (clashes.length > 0) return { kind: "conflict", attributes: clashes };
    return { kind: "merged", line: parts.join("") };
}
