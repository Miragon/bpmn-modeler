import BpmnModeler from "bpmn-js/lib/Modeler";
import { BpmnModdle } from "bpmn-moddle";
import camundaModdle from "camunda-bpmn-moddle/resources/camunda.json";
import { decodeXmlEntities } from "@miragon/bpmn-modeler-types/domain";

/**
 * A live-sync peer's edits as text. Each changes only the lines it must, on
 * the text as our own modeler formats it, and writes new lines where our
 * modeler would: a peer that serializes like us, the best case for a merge.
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

/** Sets the documentation of `elementId` to `documentation`, as its first child. */
export function setDocumentation(text: string, elementId: string, documentation: string): string {
    const element = elementRangeOrThrow(text, elementId);
    const prefix = prefixOf(element.source);
    const line = `<${prefix}documentation>${escapeText(documentation)}</${prefix}documentation>`;
    const existing = new RegExp(
        `<${escapeRegExp(prefix)}documentation>[\\s\\S]*?</${escapeRegExp(prefix)}documentation>`,
    );
    const startTag = element.source.slice(0, element.source.indexOf(">") + 1);
    const body = element.source.slice(startTag.length);
    if (!startTag.endsWith("/>") && existing.test(body)) {
        return splice(text, element, startTag + body.replace(existing, () => line));
    }
    return insertFirstChild(text, element, line);
}

/**
 * Gives the activity `elementId` the compensation marker or takes it away: a
 * change of what the canvas draws, which no canvas patch covers.
 */
export function toggleCompensation(text: string, elementId: string): string {
    const tag = matchOrThrow(
        text,
        elementTagPattern(elementId),
        `No element with id "${elementId}"`,
    );
    const marked = /\sisForCompensation="true"/;
    const toggled = marked.test(tag.source)
        ? tag.source.replace(marked, "")
        : tag.source.replace(
              ` id="${elementId}"`,
              () => ` id="${elementId}" isForCompensation="true"`,
          );
    return splice(text, tag, toggled);
}

/**
 * Moves the shape of `elementId` and its label as {@link moveShape} does, and
 * the end of each drawn flow at it with them, so its flows stay on it.
 */
export function moveShapeWithEdges(
    text: string,
    elementId: string,
    dx: number,
    dy: number,
): string {
    let moved = moveShape(text, elementId, dx, dy);
    for (const flow of flowsIn(text)) {
        const end =
            flow.source === elementId ? "first" : flow.target === elementId ? "last" : undefined;
        if (!end) continue;
        const edge = edgePattern(flow.id).exec(moved);
        if (!edge) continue;
        const points = [...edge[0].matchAll(WAYPOINT)];
        const point = end === "first" ? points[0] : points.at(-1);
        if (!point || point.index === undefined) continue;
        const shifted = `${point[1]}${Number(point[2]) + dx}${point[3]}${Number(point[4]) + dy}"`;
        const source =
            edge[0].slice(0, point.index) + shifted + edge[0].slice(point.index + point[0].length);
        moved = splice(
            moved,
            { start: edge.index, end: edge.index + edge[0].length, source: edge[0] },
            source,
        );
    }
    return moved;
}

/** Adds a bend point after the first waypoint of `flowId`, between its ends and `dy` below. */
export function addBendpoint(text: string, flowId: string, dy: number): string {
    const edge = matchOrThrow(text, edgePattern(flowId), `No edge for "${flowId}"`);
    const points = [...edge.source.matchAll(WAYPOINT)];
    const [first, last] = [points[0], points.at(-1)];
    if (!first || !last || first.index === undefined)
        throw new Error(`No waypoints for "${flowId}"`);
    const x = Math.round((Number(first[2]) + Number(last[2])) / 2);
    const y = Math.round((Number(first[4]) + Number(last[4])) / 2) + dy;
    const lineStart = edge.source.lastIndexOf("\n", first.index) + 1;
    const firstLine = edge.source.slice(lineStart, edge.source.indexOf("\n", first.index));
    const bend = firstLine.replace(
        WAYPOINT,
        (_match, open: string, _x, between: string) => `${open}${x}${between}${y}"`,
    );
    const at = edge.source.indexOf("\n", first.index);
    return splice(text, edge, `${edge.source.slice(0, at)}\n${bend}${edge.source.slice(at)}`);
}

interface TaskTypes {
    getType(type: string): {
        readonly $descriptor: {
            readonly properties: ReadonlyArray<{
                readonly default?: unknown;
                readonly ns: { readonly prefix: string; readonly localName: string };
            }>;
        };
    };
}

let camunda7Types: TaskTypes | undefined;

/**
 * The attributes the task `elementId` loses when it becomes a task of `kind`,
 * a user task's assignee, say: `BpmnReplace` copies the properties a Camunda 7
 * modeler knows of the new kind, but none that has a default.
 */
export function attributesDropped(text: string, elementId: string, kind: string): string[] {
    const tag = matchOrThrow(
        text,
        elementTagPattern(elementId),
        `No element with id "${elementId}"`,
    );
    camunda7Types ??= BpmnModdle({ camunda: camundaModdle }) as unknown as TaskTypes;
    const type = `bpmn:${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;
    const copied = new Set(
        camunda7Types
            .getType(type)
            .$descriptor.properties.filter((property) => !property.default)
            .map(({ ns }) =>
                ns.prefix === "bpmn" ? ns.localName : `${ns.prefix}:${ns.localName}`,
            ),
    );
    return [...tag.source.matchAll(/\s([\w.:-]+)="[^"]*"/g)]
        .map(([, name]) => name)
        .filter((name) => !copied.has(name) && !name.startsWith("xmlns"));
}

/**
 * Turns the task `elementId` into a task of `kind`, such as `userTask`, as our
 * modeler's replace writes it: the task moves to the end of its container, its
 * shape keeps its place and gets `diId`, and it keeps all it holds but its
 * {@link attributesDropped}.
 */
export function replaceTaskType(
    text: string,
    elementId: string,
    kind: string,
    diId: string,
): string {
    const element = elementRangeOrThrow(text, elementId);
    const tag = /^<([\w.-]+:)?([\w.-]+)/.exec(element.source);
    if (!tag) throw new Error(`No tag for "${elementId}"`);
    const prefix = tag[1] ?? "";
    const startTagEnd = element.source.indexOf(">") + 1;
    const startTag = attributesDropped(text, elementId, kind).reduce(
        (source, name) => source.replace(new RegExp(`\\s${escapeRegExp(name)}="[^"]*"`), ""),
        element.source.slice(0, startTagEnd),
    );
    const replaced = `${startTag}${element.source.slice(startTagEnd)}`
        .replace(`<${prefix}${tag[2]}`, `<${prefix}${kind}`)
        .replace(new RegExp(`</${escapeRegExp(prefix + tag[2])}>$`), `</${prefix}${kind}>`);
    const moved = moveToEnd(text, element, replaced, containerOf(text, elementId));
    const shape = matchOrThrow(moved, shapePattern(elementId), `No shape for "${elementId}"`);
    return splice(moved, shape, shape.source.replace(/\sid="[^"]*"/, ` id="${diId}"`));
}

export interface AppendedIds {
    readonly task: string;
    readonly flow: string;
}

/**
 * Appends a task named `name` to `sourceId`, `dy` below the source's centre,
 * with a flow to it, where our modeler writes them: the task and flow last in
 * the source's container, the outgoing reference after the source's others,
 * the task's shape after the plane's last shape and the flow's edge last.
 */
export function appendTask(
    text: string,
    sourceId: string,
    ids: AppendedIds,
    name: string,
    dy: number,
): string {
    const source = elementRangeOrThrow(text, sourceId);
    const bounds = shapeBoundsIn(text, sourceId);
    if (!bounds) throw new Error(`No shape for "${sourceId}"`);
    const prefix = prefixOf(source.source);
    const withOutgoing = addReference(text, source, `${prefix}outgoing`, ids.flow);
    const container = containerOf(withOutgoing, sourceId);
    const childIndent = `${indentOf(withOutgoing, container.start)}  `;
    const model = [
        `${childIndent}<${prefix}task id="${ids.task}" name="${escapeAttribute(name)}">`,
        `${childIndent}  <${prefix}incoming>${ids.flow}</${prefix}incoming>`,
        `${childIndent}</${prefix}task>`,
        `${childIndent}<${prefix}sequenceFlow id="${ids.flow}" sourceRef="${sourceId}" targetRef="${ids.task}" />`,
    ];
    const withModel = insertBeforeClose(withOutgoing, container, model);
    const centre = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 + dy };
    const task = { x: centre.x - 50, y: centre.y - 40, width: 100, height: 80 };
    const down = dy >= 0;
    const plane = matchOrThrow(withModel, PLANE, "No plane");
    const diPrefix = /^<([\w-]+:)?/.exec(plane.source)?.[1] ?? "";
    const dcPrefix = /<([\w-]+:)?Bounds\b/.exec(withModel)?.[1] ?? "dc:";
    const diWaypointPrefix = /<([\w-]+:)?waypoint\b/.exec(withModel)?.[1] ?? "di:";
    const indent = `${indentOf(withModel, plane.start)}  `;
    const shape = [
        `${indent}<${diPrefix}BPMNShape id="${ids.task}_di" bpmnElement="${ids.task}">`,
        `${indent}  <${dcPrefix}Bounds x="${task.x}" y="${task.y}" width="${task.width}" height="${task.height}" />`,
        `${indent}</${diPrefix}BPMNShape>`,
    ].join("\n");
    const edge = [
        `${indent}<${diPrefix}BPMNEdge id="${ids.flow}_di" bpmnElement="${ids.flow}">`,
        `${indent}  <${diWaypointPrefix}waypoint x="${centre.x}" y="${down ? bounds.y + bounds.height : bounds.y}" />`,
        `${indent}  <${diWaypointPrefix}waypoint x="${centre.x}" y="${down ? task.y : task.y + task.height}" />`,
        `${indent}</${diPrefix}BPMNEdge>`,
    ];
    const withEdge = insertBeforeClose(withModel, plane, edge);
    const shapes = [...withEdge.slice(plane.start).matchAll(/<\/([\w-]+:)?BPMNShape>/g)];
    const lastShape = shapes.at(-1);
    if (!lastShape || lastShape.index === undefined) {
        const planeAgain = matchOrThrow(withEdge, PLANE, "No plane");
        const openEnd = planeAgain.source.indexOf(">") + 1;
        return splice(
            withEdge,
            planeAgain,
            `${planeAgain.source.slice(0, openEnd)}\n${shape}${planeAgain.source.slice(openEnd)}`,
        );
    }
    const at = plane.start + lastShape.index + lastShape[0].length;
    return `${withEdge.slice(0, at)}\n${shape}${withEdge.slice(at)}`;
}

/** Removes a task {@link appendTask} added: the task, its flows, the references to them and their drawings. */
export function removeAppendedTask(text: string, taskId: string): string {
    const flows = flowsIn(text).filter((flow) => flow.source === taskId || flow.target === taskId);
    let removed = removeLines(text, elementRangeOrThrow(text, taskId));
    for (const flow of flows) {
        removed = removeLines(removed, elementRangeOrThrow(removed, flow.id));
        const reference = new RegExp(
            `\\n[ \\t]*<([\\w-]+:)?(?:incoming|outgoing)>${escapeRegExp(flow.id)}</([\\w-]+:)?(?:incoming|outgoing)>`,
            "g",
        );
        removed = removed.replace(reference, "");
        const edge = edgePattern(flow.id).exec(removed);
        if (edge)
            removed = removeLines(removed, {
                start: edge.index,
                end: edge.index + edge[0].length,
                source: edge[0],
            });
    }
    const shape = shapePattern(taskId).exec(removed);
    return shape
        ? removeLines(removed, {
              start: shape.index,
              end: shape.index + shape[0].length,
              source: shape[0],
          })
        : removed;
}

/** The `name` of the element with `elementId`; `undefined` when it has none or is missing. */
export function nameIn(text: string, elementId: string): string | undefined {
    const tag = elementTagPattern(elementId).exec(text)?.[0];
    const name = tag ? /\sname="([^"]*)"/.exec(tag)?.[1] : undefined;
    return name === undefined ? undefined : decodeXmlEntities(name);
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

const PLANE = /<([\w-]+:)?BPMNPlane\b[\s\S]*?<\/([\w-]+:)?BPMNPlane>/;

function moveToEnd(
    text: string,
    block: TagMatch,
    replacement: string,
    container: TagMatch,
): string {
    const indent = indentOf(text, block.start);
    const without = removeLines(text, block);
    const shrunk = container.end - (text.length - without.length);
    const range = {
        start: container.start,
        end: shrunk,
        source: without.slice(container.start, shrunk),
    };
    return insertBeforeClose(without, range, [`${indent}${replacement}`]);
}

const WAYPOINT = /(<(?:[\w-]+:)?waypoint\s+x=")([^"]+)("\s+y=")([^"]+)"/g;

function flowsIn(text: string): Array<{ id: string; source: string; target: string }> {
    return [
        ...text.matchAll(
            /<[\w.:-]+\s[^>]*?\bid="([^"]+)"[^>]*?\ssourceRef="([^"]+)"[^>]*?\stargetRef="([^"]+)"/g,
        ),
    ].map((match) => ({ id: match[1], source: match[2], target: match[3] }));
}

function edgePattern(flowId: string): RegExp {
    return new RegExp(
        `<([\\w-]+:)?BPMNEdge[^>]*?\\sbpmnElement="${escapeRegExp(flowId)}"[^>]*>[\\s\\S]*?</([\\w-]+:)?BPMNEdge>`,
    );
}

function shapeBoundsIn(
    text: string,
    elementId: string,
): { x: number; y: number; width: number; height: number } | undefined {
    const shape = shapePattern(elementId).exec(text)?.[0];
    const bounds = shape
        ? /<(?:[\w-]+:)?Bounds\s+x="([^"]+)"\s+y="([^"]+)"\s+width="([^"]+)"\s+height="([^"]+)"/.exec(
              shape,
          )
        : null;
    return bounds
        ? {
              x: Number(bounds[1]),
              y: Number(bounds[2]),
              width: Number(bounds[3]),
              height: Number(bounds[4]),
          }
        : undefined;
}

function elementRange(text: string, elementId: string): TagMatch | undefined {
    const start = elementTagPattern(elementId).exec(text);
    return start ? rangeFrom(text, start) : undefined;
}

/** The element whose start tag is `start`, to its end tag, nested elements of its tag counted. */
function rangeFrom(text: string, start: RegExpExecArray): TagMatch | undefined {
    if (start[0].endsWith("/>")) {
        return { start: start.index, end: start.index + start[0].length, source: start[0] };
    }
    const name = /^<([\w.:-]+)/.exec(start[0])?.[1] ?? "";
    const tags = new RegExp(`<(/?)${escapeRegExp(name)}(?=[\\s>/])[^>]*?(/?)>`, "g");
    tags.lastIndex = start.index + start[0].length;
    let depth = 1;
    for (let tag = tags.exec(text); tag; tag = tags.exec(text)) {
        if (tag[2]) continue;
        depth += tag[1] ? -1 : 1;
        if (depth === 0) {
            const end = tag.index + tag[0].length;
            return { start: start.index, end, source: text.slice(start.index, end) };
        }
    }
    return undefined;
}

function elementRangeOrThrow(text: string, elementId: string): TagMatch {
    const range = elementRange(text, elementId);
    if (!range) throw new Error(`No element with id "${elementId}"`);
    return range;
}

// The innermost element holding `elementId` that has an id: its process or subprocess.
// Each candidate's range starts at the tag already found: a search by its id took seconds at 2000 nodes.
function containerOf(text: string, elementId: string): TagMatch {
    const target = elementRangeOrThrow(text, elementId);
    const opens = [
        ...text.slice(0, target.start).matchAll(/<([\w.:-]+)\s[^>]*?\bid="([^"]+)"[^>]*?(\/?)>/g),
    ];
    for (const open of opens.reverse()) {
        if (open[3]) continue;
        const range = rangeFrom(text, open);
        if (range && range.end > target.end) return range;
    }
    throw new Error(`No container for "${elementId}"`);
}

function prefixOf(startTag: string): string {
    return /^<([\w-]+:)?/.exec(startTag)?.[1] ?? "";
}

function indentOf(text: string, at: number): string {
    const lineStart = text.lastIndexOf("\n", at - 1) + 1;
    return /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? "";
}

function insertBeforeClose(text: string, range: TagMatch, lines: readonly string[]): string {
    const closeAt = range.source.lastIndexOf("</");
    const lineStart = range.source.lastIndexOf("\n", closeAt) + 1;
    const source = `${range.source.slice(0, lineStart)}${lines.join("\n")}\n${range.source.slice(lineStart)}`;
    return splice(text, range, source);
}

/** Inserts `line` as the element's first child, opening a self-closing element. */
function insertFirstChild(text: string, element: TagMatch, line: string): string {
    const indent = indentOf(text, element.start);
    const startTagEnd = element.source.indexOf(">") + 1;
    const startTag = element.source.slice(0, startTagEnd);
    if (startTag.endsWith("/>")) {
        const name = /^<([\w.:-]+)/.exec(startTag)?.[1] ?? "";
        const opened = `${startTag.slice(0, -2).trimEnd()}>\n${indent}  ${line}\n${indent}</${name}>`;
        return splice(text, element, opened);
    }
    return splice(
        text,
        element,
        `${startTag}\n${indent}  ${line}${element.source.slice(startTagEnd)}`,
    );
}

/** Adds `<tag>id</tag>` after the element's last child of that tag, or of the tags schema order puts first. */
function addReference(text: string, element: TagMatch, tag: string, id: string): string {
    const before = ["outgoing", "incoming", "extensionElements", "documentation"].map(
        (name) => `${prefixOf(element.source)}${name}`,
    );
    for (const name of before.slice(before.indexOf(tag) === -1 ? 0 : before.indexOf(tag))) {
        const closes = [...element.source.matchAll(new RegExp(`</${escapeRegExp(name)}>`, "g"))];
        const last = closes.at(-1);
        if (!last || last.index === undefined) continue;
        const at = last.index + last[0].length;
        const line = `${indentOf(text, element.start)}  <${tag}>${id}</${tag}>`;
        return splice(
            text,
            element,
            `${element.source.slice(0, at)}\n${line}${element.source.slice(at)}`,
        );
    }
    return insertFirstChild(text, element, `<${tag}>${id}</${tag}>`);
}

function removeLines(text: string, range: TagMatch): string {
    const start = text.lastIndexOf("\n", range.start - 1);
    return text.slice(0, start) + text.slice(range.end);
}

function escapeText(value: string): string {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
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

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
