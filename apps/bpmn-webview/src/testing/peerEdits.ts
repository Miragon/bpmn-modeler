import BpmnModeler from "bpmn-js/lib/Modeler";
import { BpmnModdle } from "bpmn-moddle";

/**
 * A live-sync peer's edits as text. `renameElement` and `moveShape` change
 * only the attributes they must, on the text as our own modeler formats it:
 * a peer that serializes like us, the best case for a merge.
 * `foreignSerialization` is how a peer with another serializer writes,
 * `bpmnJsSerialization` and `removeElement` how a peer's bpmn-js Modeler does.
 * `nameIn` and `shapePositionIn` read a text back the same way.
 */

interface TagMatch {
    readonly start: number;
    readonly end: number;
    readonly source: string;
}

export interface ShapePosition {
    readonly x: number;
    readonly y: number;
}

/** Sets the `name` of the element with `elementId`, adding the attribute when it has none. */
export function renameElement(text: string, elementId: string, name: string): string {
    const tag = matchOrThrow(
        text,
        elementTagPattern(elementId),
        `No element with id "${elementId}"`,
    );
    const nameAttribute = `name="${escapeAttribute(name)}"`;
    const renamed = /\sname="[^"]*"/.test(tag.source)
        ? tag.source.replace(/\sname="[^"]*"/, () => ` ${nameAttribute}`)
        : tag.source.replace(` id="${elementId}"`, () => ` id="${elementId}" ${nameAttribute}`);
    return splice(text, tag, renamed);
}

/**
 * Moves the shape of `elementId` and its label by `dx`/`dy`. Its connections
 * keep their waypoints, where a peer's modeler would lay them out again.
 */
export function moveShape(text: string, elementId: string, dx: number, dy: number): string {
    const shape = matchOrThrow(text, shapePattern(elementId), `No shape for "${elementId}"`);
    const moved = shape.source.replace(
        /(<(?:[\w-]+:)?Bounds\s+x=")([^"]+)("\s+y=")([^"]+)"/g,
        (_match, open: string, x: string, between: string, y: string) =>
            `${open}${Number(x) + dx}${between}${Number(y) + dy}"`,
    );
    return splice(text, shape, moved);
}

/** The `name` of the element with `elementId`; `undefined` when it has none or is missing. */
export function nameIn(text: string, elementId: string): string | undefined {
    const tag = elementTagPattern(elementId).exec(text)?.[0];
    const name = tag ? /\sname="([^"]*)"/.exec(tag)?.[1] : undefined;
    return name === undefined ? undefined : unescapeAttribute(name);
}

/** Where the text places the shape of `elementId`; `undefined` when it draws none. */
export function shapePositionIn(text: string, elementId: string): ShapePosition | undefined {
    const shape = shapePattern(elementId).exec(text)?.[0];
    const bounds = shape ? /<(?:[\w-]+:)?Bounds\s+x="([^"]+)"\s+y="([^"]+)"/.exec(shape) : null;
    return bounds ? { x: Number(bounds[1]), y: Number(bounds[2]) } : undefined;
}

interface PlainModdle {
    fromXML(xml: string): Promise<{ rootElement: unknown }>;
    toXML(element: unknown, options: { format: boolean }): Promise<{ xml: string }>;
}

/**
 * The text as a peer writes it that serializes with bpmn-moddle and none of
 * the Camunda or Zeebe packages, as designIQ's web app does: their attributes
 * and extension elements survive as unknown ones, in another order. The web
 * app runs a bpmn-js Modeler, whose save also reorders the DI first.
 */
export async function foreignSerialization(text: string): Promise<string> {
    const moddle = BpmnModdle() as unknown as PlainModdle;
    const { rootElement } = await moddle.fromXML(text);
    const { xml } = await moddle.toXML(rootElement, { format: true });
    return xml;
}

interface RemovableElements {
    get(id: string): unknown;
}

interface Modeling {
    removeElements(elements: unknown[]): void;
}

async function throughBpmnJs(xml: string, edit?: (modeler: BpmnModeler) => void): Promise<string> {
    const container = document.createElement("div");
    container.style.cssText = "position: absolute; left: -10000px; width: 800px; height: 600px";
    document.body.append(container);
    const modeler = new BpmnModeler({ container });
    try {
        await modeler.importXML(xml);
        edit?.(modeler);
        const { xml: serialized } = await modeler.saveXML({ format: true });
        if (serialized === undefined) throw new Error("bpmn-js exported no XML");
        return serialized;
    } finally {
        modeler.destroy();
        container.remove();
    }
}

/**
 * The text as a peer writes it through a bpmn-js Modeler without the Camunda
 * moddle: its import adds DI the plain moddle round trip leaves out, such as an
 * exclusive gateway's `isMarkerVisible`.
 */
export function bpmnJsSerialization(xml: string): Promise<string> {
    return throughBpmnJs(xml);
}

/** Removes the element with `elementId` and its connections, as a peer's bpmn-js Modeler does. */
export function removeElement(xml: string, elementId: string): Promise<string> {
    return throughBpmnJs(xml, (modeler) => {
        const element = modeler.get<RemovableElements>("elementRegistry").get(elementId);
        if (!element) throw new Error(`No element with id "${elementId}"`);
        modeler.get<Modeling>("modeling").removeElements([element]);
    });
}

function elementTagPattern(elementId: string): RegExp {
    return new RegExp(`<[\\w.:-]+[^>]*?\\sid="${escapeRegExp(elementId)}"[^>]*>`);
}

function shapePattern(elementId: string): RegExp {
    return new RegExp(
        `<([\\w-]+:)?BPMNShape[^>]*?\\sbpmnElement="${escapeRegExp(elementId)}"[^>]*>[\\s\\S]*?</([\\w-]+:)?BPMNShape>`,
    );
}

function matchOrThrow(text: string, pattern: RegExp, missing: string): TagMatch {
    const match = pattern.exec(text);
    if (!match) throw new Error(missing);
    return { start: match.index, end: match.index + match[0].length, source: match[0] };
}

function splice(text: string, match: TagMatch, replacement: string): string {
    return text.slice(0, match.start) + replacement + text.slice(match.end);
}

// `>` too: the tag patterns end a tag at the first `>`.
function escapeAttribute(value: string): string {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

const NAMED_REFERENCES: Readonly<Record<string, string>> = {
    quot: '"',
    apos: "'",
    lt: "<",
    gt: ">",
    amp: "&",
};

// Our modeler's export writes numeric references (`&#34;`), a peer may write named ones.
function unescapeAttribute(value: string): string {
    return value.replace(/&(?:#(\d+)|(quot|apos|lt|gt|amp));/g, (_reference, code, name) =>
        code === undefined ? NAMED_REFERENCES[name as string] : String.fromCodePoint(Number(code)),
    );
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
