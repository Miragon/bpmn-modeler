/** One moddle package as moddle keeps it apart: by prefix and by URI. */
export interface ModdlePackageId {
    readonly prefix: string;
    readonly uri: string;
}

/** The packages bpmn-js's moddle carries before any feature adds one. */
export const BPMN_JS_MODDLE_PACKAGES: readonly ModdlePackageId[] = [
    { prefix: "bpmn", uri: "http://www.omg.org/spec/BPMN/20100524/MODEL" },
    { prefix: "bpmndi", uri: "http://www.omg.org/spec/BPMN/20100524/DI" },
    { prefix: "dc", uri: "http://www.omg.org/spec/DD/20100524/DC" },
    { prefix: "di", uri: "http://www.omg.org/spec/DD/20100524/DI" },
    { prefix: "bioc", uri: "http://bpmn.io/schema/bpmn/biocolor/1.0" },
    { prefix: "color", uri: "http://www.omg.org/spec/BPMN/non-normative/color/1.0" },
];
