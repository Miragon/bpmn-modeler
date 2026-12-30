// Text readers over the soak's fixture as designIQ's room holds it: no
// escaping, `dc:`/`bpmndi:` prefixes, Bounds first in a shape. The fuller
// readers of apps/bpmn-webview/src/testing/peerEdits.ts sit in a module that
// imports bpmn-js, which cannot be loaded here.

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function namePattern(elementId: string): RegExp {
    return new RegExp(`(id="${escaped(elementId)}"[^>]*?name=")([^"]*)(")`);
}

export function nameIn(text: string, elementId: string): string | null {
    return namePattern(elementId).exec(text)?.[2] ?? null;
}

export interface ShapeBounds {
    readonly x: number;
    readonly y: number;
}

export function shapeBoundsIn(text: string, elementId: string): ShapeBounds | null {
    const match = new RegExp(
        `bpmnElement="${escaped(elementId)}"[^>]*>\\s*<dc:Bounds x="([^"]+)" y="([^"]+)"`,
    ).exec(text);
    return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
}

export function shapeIdsIn(text: string): string[] {
    return [...text.matchAll(/<bpmndi:BPMNShape [^>]*bpmnElement="([^"]+)"/g)].map(
        (match) => match[1],
    );
}

/** Every id of the text, the drawing's too. */
export function idsIn(text: string): string[] {
    return [...text.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
}

/** A whole diagram: definitions with a diagram, closed. */
export function isDiagramText(text: string): boolean {
    return (
        /<bpmn:definitions[\s>]/.test(text) &&
        text.includes("<bpmndi:BPMNDiagram") &&
        text.trimEnd().endsWith("</bpmn:definitions>")
    );
}

export function renameIn(text: string, elementId: string, name: string): string {
    const pattern = namePattern(elementId);
    if (!pattern.test(text)) throw new Error(`the text holds no name of ${elementId}`);
    return text.replace(
        pattern,
        (_whole, head: string, _old: string, tail: string) => head + name + tail,
    );
}

/** The element's flow node, not its shape: `<bpmndi:` does not match. */
export function holdsElement(text: string, elementId: string): boolean {
    return new RegExp(`<bpmn:\\w+ id="${escaped(elementId)}"[\\s/>]`).test(text);
}

interface ElementSpan {
    readonly indent: string;
    /** Just after the start tag. */
    readonly bodyStart: number;
    readonly bodyEnd: number;
}

function elementSpanIn(text: string, elementId: string): ElementSpan | null {
    const start = new RegExp(`^([ \\t]*)<bpmn:(\\w+) id="${escaped(elementId)}"[^>]*?>`, "m").exec(
        text,
    );
    if (!start || start[0].endsWith("/>")) return null;
    const bodyStart = start.index + start[0].length;
    const bodyEnd = text.indexOf(`</bpmn:${start[2]}>`, bodyStart);
    return bodyEnd < 0 ? null : { indent: start[1], bodyStart, bodyEnd };
}

const INPUT_PARAMETER_NAME = /(<camunda:inputParameter name=")([^"]*)(")/;

/** The name of the element's first C7 input parameter. */
export function inputParameterNameIn(text: string, elementId: string): string | null {
    const span = elementSpanIn(text, elementId);
    if (!span) return null;
    return INPUT_PARAMETER_NAME.exec(text.slice(span.bodyStart, span.bodyEnd))?.[2] ?? null;
}

/** Adds a C7 input parameter as the element's first child, indented as our editor writes it. */
export function withInputParameter(
    text: string,
    elementId: string,
    name: string,
    value: string,
): string {
    const span = elementSpanIn(text, elementId);
    if (!span) throw new Error(`the text holds no element ${elementId} with a body`);
    if (text.slice(span.bodyStart, span.bodyEnd).includes("<bpmn:extensionElements")) {
        throw new Error(`${elementId} already has extension elements`);
    }
    const indent = (depth: number) => `\n${span.indent}${"  ".repeat(depth)}`;
    const added =
        `${indent(1)}<bpmn:extensionElements>` +
        `${indent(2)}<camunda:inputOutput>` +
        `${indent(3)}<camunda:inputParameter name="${name}">${value}</camunda:inputParameter>` +
        `${indent(2)}</camunda:inputOutput>` +
        `${indent(1)}</bpmn:extensionElements>`;
    return text.slice(0, span.bodyStart) + added + text.slice(span.bodyStart);
}

export function renameInputParameterIn(text: string, elementId: string, name: string): string {
    const span = elementSpanIn(text, elementId);
    const body = span ? text.slice(span.bodyStart, span.bodyEnd) : "";
    if (!span || !INPUT_PARAMETER_NAME.test(body)) {
        throw new Error(`${elementId} has no input parameter`);
    }
    return (
        text.slice(0, span.bodyStart) +
        body.replace(
            INPUT_PARAMETER_NAME,
            (_whole, head: string, _old: string, tail: string) => head + name + tail,
        ) +
        text.slice(span.bodyEnd)
    );
}
