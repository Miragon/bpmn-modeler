import type { ImportXMLResult, SaveXMLOptions, SaveXMLResult } from "bpmn-js/lib/BaseViewer";
import { DIAGRAM_PATCHED } from "@miragon/bpmn-modeler-types/domain";
import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

import type { DiagramTextVerdict } from "../domain/diagramTextVerdict";
import { type HeldElements, patchSparesHeldInput } from "../domain/heldInputAcrossPatch";
import {
    comparePeerChange,
    type PeerChange,
    patchHolds,
    patchLinksHold,
} from "../domain/peerChange";
import { type PatchCascade, peerAspectsOf } from "../domain/undoAcrossPatch";
import type { ParsedDiagram } from "../port/diagramTextGuard";
import { CanvasPatch, type CanvasPatchServices } from "./canvasPatch";
import type { ImportDiagram } from "./diagramXml";
import type { FileDiOrdering } from "./diOrder";
import { DI_ORDERING_SERVICE } from "./upstreamInternals/diOrderingInternals";
import type { ImportWalk } from "./upstreamInternals/importInternals";
import type { SurfaceServices } from "./surfaceCore";
import { keepUndoAcross } from "./undoAcrossPatch";

type DiagramVerdict = DiagramTextVerdict<ParsedDiagram>;

/** What became of a text a reload tried to patch in. */
export type PatchAttempt =
    | {
          readonly kind: "patched";
          readonly result: ImportXMLResult;
          /** The patch dropped undo or redo steps that held what the peer changed. */
          readonly droppedSteps: boolean;
      }
    | {
          readonly kind: "full";
          /** Unset where no diagram was open to patch. */
          readonly reason?: string;
          /** The guard's verdict on the text, which the full import takes instead of parsing again. */
          readonly inspected?: DiagramVerdict;
          /** What the patch threw after it parsed the text. */
          readonly error?: unknown;
      };

interface ParsedText {
    readonly rootElement: ModdleElement;
    // bpmn-js types the import's warnings, which these are, as strings; they are moddle's warning objects.
    readonly warnings: ImportXMLResult["warnings"];
    readonly walk?: ImportWalk;
}

interface PatchInstance {
    getDefinitions?(): ModdleElement | undefined;
    saveXML(options: SaveXMLOptions): Promise<SaveXMLResult>;
    importXML(xml: string): Promise<ImportXMLResult>;
    get<T>(name: string, strict?: boolean): T;
}

interface SerializingModdle {
    toXML(element: ModdleElement, options: { format: boolean }): Promise<{ xml: string }>;
}

interface CreatingModdle {
    create(type: string): ModdleElement;
}

interface ClearableCommandStack {
    clear(emit?: boolean): void;
    canUndo(): boolean;
    canRedo(): boolean;
}

interface PatchServices extends SurfaceServices {
    readonly instance: PatchInstance;
}

/** What the input the user holds acts on, one entry per kind of input. */
export interface HeldInput {
    heldInput(): readonly HeldElements[];
}

const full = (reason?: string, inspected?: DiagramVerdict): PatchAttempt => ({
    kind: "full",
    reason,
    inspected,
});

/**
 * Takes an outside text into the live diagram without importing it, when it
 * differs only in what the canvas patch covers: parse it, compare it with the
 * live definitions, write the difference onto the drawn elements, and keep that
 * only when our export then equals our own serialization of the text.
 * Otherwise the caller runs the full import.
 */
export class PeerPatch {
    constructor(
        private readonly services: PatchServices,
        private readonly importDiagram: Pick<ImportDiagram, "inspect">,
        private readonly heldInput: HeldInput,
        private readonly reportError: (error: unknown) => void,
    ) {}

    /** @param compare Reads the shown and the incoming definitions before the patch changes the shown ones. */
    async attempt(
        xml: string,
        compare?: (shown: ModdleElement, incoming: ModdleElement) => void,
    ): Promise<PatchAttempt> {
        const instance = this.services.instance;
        if (!instance.getDefinitions?.()) return full();
        const inspected = await this.importDiagram.inspect(instance, xml);
        if (inspected.kind === "rejected") return full("the text is unreadable", inspected);
        const shown = instance.getDefinitions();
        if (shown) compare?.(shown, (inspected.parsed as unknown as ParsedText).rootElement);
        try {
            return await this.patch(xml, inspected);
        } catch (error) {
            return { kind: "full", reason: "the patch threw", inspected, error };
        }
    }

    private async patch(
        xml: string,
        inspected: Extract<DiagramVerdict, { kind: "accepted" }>,
    ): Promise<PatchAttempt> {
        const instance = this.services.instance;
        const parsed = inspected.parsed as unknown as ParsedText;
        const live = instance.getDefinitions?.();
        if (!live) return full(undefined, inspected);
        const moddle = this.services.service<CreatingModdle>("moddle");
        const change = comparePeerChange(live, parsed.rootElement, (type) => moddle.create(type));
        if (change.kind === "full") return full(change.reason, inspected);
        const canvasPatch = new CanvasPatch(this.canvasServices(), change, parsed.walk);
        const refusal =
            canvasPatch.plan() ?? this.inputInTheWay(change, canvasPatch) ?? canvasPatch.apply();
        if (refusal) return full(refusal, inspected);
        if (change.structure && !patchLinksHold(live, parsed.rootElement)) {
            return full("the patched definitions are linked otherwise than the text", inspected);
        }
        const droppedSteps = this.keepUndo(change, canvasPatch.cascade);
        this.services
            .optionalService<Pick<FileDiOrdering, "rememberFileOrder">>(DI_ORDERING_SERVICE)
            ?.rememberFileOrder();
        // Both serialize before their first await, so nothing runs between the patch and them.
        const [exported, expected] = await Promise.all([
            instance.saveXML({ format: true }),
            this.services.service<SerializingModdle>("moddle").toXML(parsed.rootElement, {
                format: true,
            }),
        ]);
        if (!patchHolds(exported.xml ?? "", expected.xml)) {
            return full("the patched export differs from the text", inspected);
        }
        this.services
            .service<{ fire(event: string, data: object): unknown }>("eventBus")
            .fire(DIAGRAM_PATCHED, { xml });
        // The full import would hand the same parse warnings on; the parse is the same.
        return { kind: "patched", result: { warnings: [...parsed.warnings] }, droppedSteps };
    }

    /**
     * Keeps the undo and redo steps that hold nothing the peer changed and
     * drops the others, or every step when the change cannot be told by
     * aspect. No `commandStack.changed`: it would sync the peer's text back as
     * our edit.
     *
     * @returns Whether a step was dropped.
     */
    private keepUndo(
        change: Extract<PeerChange, { kind: "patch" }>,
        cascade: PatchCascade,
    ): boolean {
        const commandStack = this.services.optionalService<ClearableCommandStack>("commandStack");
        if (!commandStack) return false;
        const hadSteps = commandStack.canUndo() || commandStack.canRedo();
        const report = peerAspectsOf(change, cascade);
        if (report.kind === "complete") {
            try {
                const trim = keepUndoAcross(commandStack, report.aspects);
                return trim.dropUndo + trim.dropRedo > 0;
            } catch (error) {
                // A history read otherwise than diagram-js keeps it is cleared, as before.
                this.reportError(error);
            }
        }
        commandStack.clear(false);
        return hadSteps;
    }

    /** Input the user holds on an element the patch changes, or that remembers one it takes away. */
    private inputInTheWay(
        change: Extract<PeerChange, { kind: "patch" }>,
        canvasPatch: CanvasPatch,
    ): string | undefined {
        const drawnAnew = canvasPatch.touched();
        const touched = {
            ids: new Set([...change.touchedIds, ...drawnAnew]),
            holdingIds: new Set([...change.holdingIds, ...drawnAnew]),
            drops: (element: unknown) => canvasPatch.drops(element),
        };
        return patchSparesHeldInput(touched, this.heldInput.heldInput())
            ? undefined
            : "the change touches input the user holds";
    }

    private canvasServices(): CanvasPatchServices {
        const services = this.services;
        return {
            elementRegistry: services.service("elementRegistry"),
            moddle: services.service("moddle"),
            textRenderer: services.service("textRenderer"),
            eventBus: services.service("eventBus"),
            graphicsFactory: services.service("graphicsFactory"),
            canvas: services.service("canvas"),
            bpmnImporter: services.service("bpmnImporter"),
            drilldownOverlayBehavior: services.optionalService("drilldownOverlayBehavior"),
            selection: services.optionalService("selection"),
            contextPad: services.optionalService("contextPad"),
        };
    }
}
