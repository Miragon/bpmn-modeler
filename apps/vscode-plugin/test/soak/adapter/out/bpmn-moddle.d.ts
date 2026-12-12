/** `bpmn-moddle` ships no types; this declares only what the soak's fixture needs. */
declare module "bpmn-moddle" {
    interface ModdleElement {
        readonly $type: string;
    }

    export class BpmnModdle {
        constructor(packages?: Record<string, unknown>);
        fromXML(xml: string): Promise<{ rootElement: ModdleElement; warnings: unknown[] }>;
        toXML(element: ModdleElement, options?: { format?: boolean }): Promise<{ xml: string }>;
    }
}
