import { ONE_PROPERTY_ATTRIBUTES } from "./oneProperty";
import type { ThreeSides } from "./threeSides";
import { type XmlTag, xmlTags } from "./xmlTags";

/** Each attribute's value by its qualified name. */
export type AttributeValues = Readonly<Record<string, string>>;

/**
 * The merged values of a tag both sides changed differently, `clash` to
 * refuse it, or `undefined` to merge it attribute by attribute.
 */
export type ClashResolver = (
    localName: string,
    sides: ThreeSides<AttributeValues>,
) => AttributeValues | "clash" | undefined;

export type TagLineMerge =
    | { readonly kind: "merged"; readonly line: string }
    /** Both sides changed these attributes (`#text` for the text between tags) differently. */
    | { readonly kind: "conflict"; readonly attributes: readonly string[] }
    /** The three lines do not hold the same tags in the same order. */
    | { readonly kind: "notAligned" };

const ATTRIBUTE = /\s([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

interface Attribute {
    readonly name: string;
    readonly value: string;
    /** The attribute with its leading whitespace, as written. */
    readonly raw: string;
    /** Where `raw` starts in its tag. */
    readonly at: number;
    readonly quote: '"' | "'";
}

interface Tag {
    readonly kind: "tag";
    readonly tag: XmlTag;
    readonly attributes: readonly Attribute[];
    readonly raw: string;
}

type Token = { readonly kind: "text"; readonly text: string } | Tag;

function tokensOf(line: string): Token[] {
    const tokens: Token[] = [];
    let at = 0;
    for (const tag of xmlTags(line)) {
        const raw = line.slice(tag.start, tag.end);
        // The attribute text starts at the first whitespace, as a tag's name holds none.
        const attributesAt = raw.search(/\s/);
        tokens.push({ kind: "text", text: line.slice(at, tag.start) });
        tokens.push({
            kind: "tag",
            tag,
            attributes: [...tag.attributes.matchAll(ATTRIBUTE)].map((attribute) => ({
                name: attribute[1],
                value: attribute[2] ?? attribute[3],
                raw: attribute[0],
                at: attributesAt + attribute.index,
                quote: attribute[2] === undefined ? "'" : '"',
            })),
            raw,
        });
        at = tag.end;
    }
    tokens.push({ kind: "text", text: line.slice(at) });
    return tokens;
}

const sameShape = (a: Token, b: Token): boolean =>
    a.kind === "text"
        ? b.kind === "text"
        : b.kind === "tag" &&
          a.tag.localName === b.tag.localName &&
          a.tag.closing === b.tag.closing &&
          a.tag.selfClosing === b.tag.selfClosing;

const valuesOf = (attributes: readonly Attribute[]): Record<string, string> =>
    Object.fromEntries(attributes.map(({ name, value }) => [name, value]));

function quoted(value: string, quote: '"' | "'"): string {
    const used = !value.includes(quote) ? quote : quote === '"' ? "'" : '"';
    return `${used}${value}${used}`;
}

/** The peer's start tag with the merged values: its order and quotes, our added attributes behind. */
function rendered(theirs: Tag, merged: AttributeValues): string {
    let raw = "";
    let at = 0;
    for (const attribute of theirs.attributes) {
        const value = merged[attribute.name];
        if (value === attribute.value) continue;
        raw += theirs.raw.slice(at, attribute.at);
        if (value !== undefined) raw += ` ${attribute.name}=${quoted(value, attribute.quote)}`;
        at = attribute.at + attribute.raw.length;
    }
    raw += theirs.raw.slice(at);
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

/** Three-way merge of one value; `clash` where both changed it differently. */
function mergedValue<T>(base: T, ours: T, theirs: T): { value: T } | "clash" {
    if (ours === base || ours === theirs) return { value: theirs };
    if (theirs === base) return { value: ours };
    return "clash";
}

function namesOf(sides: ThreeSides<AttributeValues>): Set<string> {
    return new Set([
        ...Object.keys(sides.theirs),
        ...Object.keys(sides.ours),
        ...Object.keys(sides.base),
    ]);
}

/** One start tag's attributes merged, or the attributes both sides changed differently. */
function mergedTag(
    tags: ThreeSides<Tag>,
    resolve: ClashResolver | undefined,
): { readonly raw: string } | { readonly clashes: string[] } {
    const sides = {
        base: valuesOf(tags.base.attributes),
        ours: valuesOf(tags.ours.attributes),
        theirs: valuesOf(tags.theirs.attributes),
    };
    const bothChanged =
        tags.ours.raw !== tags.base.raw &&
        tags.theirs.raw !== tags.base.raw &&
        tags.ours.raw !== tags.theirs.raw;
    const resolved = bothChanged ? resolve?.(tags.theirs.tag.localName, sides) : undefined;
    if (resolved === "clash") {
        return {
            clashes: [...namesOf(sides)].filter(
                (name) =>
                    sides.ours[name] !== sides.base[name] ||
                    sides.theirs[name] !== sides.base[name],
            ),
        };
    }
    if (resolved) return { raw: rendered(tags.theirs, resolved) };
    const grouped = clashingGroups(sides);
    const merged: Record<string, string> = {};
    const clashes: string[] = [];
    for (const name of namesOf(sides)) {
        const value = mergedValue(sides.base[name], sides.ours[name], sides.theirs[name]);
        if (value === "clash" || grouped.has(name)) clashes.push(name);
        else if (value.value !== undefined) merged[name] = value.value;
    }
    return clashes.length > 0 ? { clashes } : { raw: rendered(tags.theirs, merged) };
}

/** The changed attributes of each group of one property both sides changed differently. */
function clashingGroups(sides: ThreeSides<AttributeValues>): Set<string> {
    const clashing = new Set<string>();
    for (const group of ONE_PROPERTY_ATTRIBUTES) {
        const valueOf = (values: AttributeValues) =>
            JSON.stringify(group.map((name) => values[name] ?? null));
        if (
            mergedValue(valueOf(sides.base), valueOf(sides.ours), valueOf(sides.theirs)) !== "clash"
        ) {
            continue;
        }
        for (const name of group) {
            const changed =
                sides.ours[name] !== sides.base[name] || sides.theirs[name] !== sides.base[name];
            if (changed) clashing.add(name);
        }
    }
    return clashing;
}

/** What a line changed, read as tags and the texts between them, each counted by its token in order. */
export interface ChangedTagParts {
    /** Each attribute changed, added or removed, as `<token>:<name>`. */
    readonly attributes: ReadonlySet<string>;
    /** Each text changed, by its token, with the text it held before. */
    readonly texts: ReadonlyMap<number, { readonly before: string; readonly after: string }>;
}

/** What `changed` holds otherwise than `base`; `undefined` where the two do not hold the same tags in the same order. */
export function changedTagParts(base: string, changed: string): ChangedTagParts | undefined {
    const [from, to] = [base, changed].map(tokensOf);
    if (from.length !== to.length || !from.every((token, at) => sameShape(token, to[at]))) {
        return undefined;
    }
    const attributes = new Set<string>();
    const texts = new Map<number, { before: string; after: string }>();
    from.forEach((token, at) => {
        // `sameShape` held for every pair, so `other` is of `token`'s kind.
        if (token.kind === "text") {
            const after = (to[at] as typeof token).text;
            if (token.text !== after) texts.set(at, { before: token.text, after });
            return;
        }
        const other = to[at] as typeof token;
        const [before, after] = [valuesOf(token.attributes), valuesOf(other.attributes)];
        for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (before[name] !== after[name]) attributes.add(`${at}:${name}`);
        }
    });
    return { attributes, texts };
}

/**
 * One line merged tag by tag and attribute by attribute where all three hold
 * the same tags in the same order: a value one side changed takes that side's,
 * a value both changed alike goes in once, and a value both changed
 * differently is a conflict, as are attributes of one property
 * (`ONE_PROPERTY_ATTRIBUTES`) both changed differently. A tag both sides changed differently is first
 * put to `resolve`, which may answer its values or refuse it. The peer's line
 * keeps its attribute order and quotes; an attribute only our side added goes
 * behind its attributes.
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
        const [baseToken, ourToken] = [baseTokens[index], ourTokens[index]];
        if (theirToken.kind === "text" || baseToken.kind === "text" || ourToken.kind === "text") {
            const text = (token: Token) => (token.kind === "text" ? token.text : "");
            const merged = mergedValue(text(baseToken), text(ourToken), text(theirToken));
            if (merged !== "clash") return merged.value;
            clashes.push("#text");
            return text(theirToken);
        }
        const merged = mergedTag({ base: baseToken, ours: ourToken, theirs: theirToken }, resolve);
        if ("raw" in merged) return merged.raw;
        clashes.push(...merged.clashes);
        return theirToken.raw;
    });
    if (clashes.length > 0) return { kind: "conflict", attributes: clashes };
    return { kind: "merged", line: parts.join("") };
}
