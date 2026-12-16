import { loadBpmnModdle, moddleDescriptor } from "@miragon/bpmn-modeler-diff";
import {
    resolveScriptWriteTarget,
    type ScriptKind,
    type ScriptWriteTarget,
} from "@miragon/bpmn-modeler-types";

import { ScriptIdentity } from "@miragon/bpmn-modeler-types/domain";

import { ScriptWriteDecision } from "../domain/scriptAgreement";

/**
 * One script surface's new content, addressed exactly as the webview addresses
 * it (see `libs/modeler-types/src/scripting/domain/scriptSurface.ts`): element id + kind, plus
 * the filtered listener index for the two listener kinds (`undefined` for a
 * script task).
 */
export interface ScriptContentUpdate {
    elementId: string;
    kind: ScriptKind;
    listenerIndex: number | undefined;
    content: string;
}

/** What a rewrite decided, and the name of the element whose script it read. */
export interface ScriptRewrite {
    readonly decision: ScriptWriteDecision;
    readonly elementName?: string;
}

// One shape for both holders, so a target's property reads and writes as a string.
interface ScriptProperties {
    script?: string;
    scriptFormat?: string;
    value?: string;
}

/** The structural subset of a parsed BPMN element a script body can live on. */
interface ScriptHolder extends ScriptProperties {
    $type: string;
    name?: string;
    extensionElements?: { values?: { $type: string; script?: ScriptProperties }[] };
}

interface ModdleInstance {
    fromXML(xml: string): Promise<{
        rootElement: unknown;
        elementsById: Record<string, ScriptHolder | undefined>;
    }>;
    toXML(element: unknown, options?: { format?: boolean }): Promise<{ xml: string }>;
}

function scriptOf(target: ScriptWriteTarget<ScriptProperties> | undefined): string | undefined {
    return target ? (target.moddleElement[target.propertyName] ?? "") : undefined;
}

/**
 * Writes a script tab's content into BPMN XML without a live modeler, for an
 * edit no page took. It reads the script through the same addressing the
 * page uses (`resolveScriptWriteTarget`) and serialises only on a write; the
 * page exports with `saveXML({ format: true })` over the same `bpmn-moddle`
 * writer, so a rewrite of exported XML changes only the script.
 */
export class ScriptXmlService {
    // The promise is cached so concurrent callers share one moddle construction.
    private moddlePromise: Promise<ModdleInstance> | undefined;

    /**
     * Asks `decide` about the document's script of `update` (unset reads as
     * empty, as the page reads it; `undefined` where the element or its script
     * surface is gone) and returns the XML with `update.content` written only
     * on a `write`.
     */
    async rewriteScript(
        xml: string,
        update: ScriptContentUpdate,
        decide: (inDocument: string | undefined) => ScriptWriteDecision,
    ): Promise<{ text?: string; result: ScriptRewrite }> {
        const { moddle, rootElement, element, target } = await this.locate(xml, update);
        const decision = decide(scriptOf(target));
        const result: ScriptRewrite = {
            decision,
            ...(element?.name !== undefined && { elementName: element.name }),
        };
        if (!target || decision.kind !== "write") return { result };
        target.moddleElement[target.propertyName] = update.content;
        const { xml: text } = await moddle.toXML(rootElement, { format: true });
        return { text, result };
    }

    /** The document's script of `script`, as {@link rewriteScript} reads it. */
    async readScript(xml: string, script: ScriptIdentity): Promise<string | undefined> {
        return scriptOf((await this.locate(xml, script)).target);
    }

    private async locate(xml: string, { elementId, kind, listenerIndex }: ScriptIdentity) {
        const moddle = await this.getModdle();
        const { rootElement, elementsById } = await moddle.fromXML(xml);
        const element = elementsById[elementId];
        const target = element && resolveScriptWriteTarget(element, kind, listenerIndex, "content");
        return { moddle, rootElement, element, target };
    }

    private getModdle(): Promise<ModdleInstance> {
        if (!this.moddlePromise) {
            this.moddlePromise = this.createModdle();
        }
        return this.moddlePromise;
    }

    /**
     * Constructs a moddle with the Camunda 7 descriptor set — the same
     * extension package the C7 webview registers — via dynamic import so the
     * ~200 KB of moddle/descriptors stay off the eager module graph.
     */
    private async createModdle(): Promise<ModdleInstance> {
        const createBpmnModdle = await loadBpmnModdle();
        const camunda = moddleDescriptor(
            await import("camunda-bpmn-moddle/resources/camunda.json"),
        );
        return createBpmnModdle({ camunda });
    }
}
