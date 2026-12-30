import type { ImportXMLResult } from "bpmn-js/lib/BaseViewer";
import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";
import { DisposableStore, type Disposer, NoModelerError } from "@miragon/bpmn-modeler-types";
import {
    type EditableSurfaceMode,
    type OwnEditTexts,
    parseEditableMode,
    SURFACE_MODE_SERVICE,
} from "@miragon/bpmn-modeler-types/domain";

import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { DiagramTextVerdict } from "../domain/diagramTextVerdict";
import { NOTHING_CHANGED, type OutsideChange, outsideChangeBetween } from "../domain/outsideChange";
import { DIAGRAM_TEMPLATE, kernelVocabularyOf } from "../domain/kernelNames";
import { type SurfaceBaseKind, surfaceBaseKind } from "../domain/surfaceBase";
import type { ContrastMode, ThemeMode } from "../domain/themeMode";
import type { ViewState } from "../domain/viewState";
import type { FeatureEntry } from "../port/bpmnSurface";
import type { RootElementManager, SelectionManager, ViewportManager } from "../port/canvasManagers";
import type { ParsedDiagram } from "../port/diagramTextGuard";
import type { DiagramTemplate } from "../port/kernelServices";
import type { SurfaceLossOptions } from "../port/surfaceLossOptions";
import { subscribeCommandStackChanged } from "./commandStackChanged";
import {
    createDiagramImport,
    exportFormattedXml,
    exportSvg,
    type ImportDiagram,
} from "./diagramXml";
import { createDiagramTextGuardModule } from "./diagramTextGuard";
import { createEditingLockModule, EditingGuard } from "./editingLock";
import { createMinimalWritesModule } from "./minimalWrites";
import { ElementNames } from "./elementNames";
import { GestureCarry } from "./gestureCarry";
import { ImportCarry } from "./importCarry";
import { InstanceWiring } from "./instanceWiring";
import { LabelEditorCarry } from "./labelEditorCarry";
import { MissingEngineModdleReport } from "./missingEngineModdleReport";
import { PanelInputCarry } from "./panelInputCarry";
import { PendingPanelInput } from "./pendingPanelInput";
import { createDiagramReloadsModule, type DiagramReloads } from "./diagramReloads";
import { outsideChangeBesideOwnEdits } from "./ownEditsAfterReload";
import { PeerPatch } from "./peerPatch";
import { createReporter, type SurfaceReporter } from "./reporting";
import { ScriptTabHolding } from "./scriptTabHolding";
import { SearchPadCarry } from "./searchPadCarry";
import { type BaseConstructor, type KernelInstance, loadSurfaceBase } from "./surfaceBase";
import { SurfaceCore } from "./surfaceCore";
import { mergeSurfaceFeatures } from "./surfaceFeatures";
import { createSurfaceModeModule, type KernelSurfaceMode } from "./surfaceMode";

/** What `createSurface` hands the kernel; the base is a constructor or a lazy loader of one. */
export interface KernelSurfaceOptions extends SurfaceLossOptions {
    readonly base: unknown;
    readonly features: readonly FeatureEntry[];
    readonly plugins?: readonly FeatureEntry[];
    readonly mode?: EditableSurfaceMode;
    readonly extraRoots?: readonly HTMLElement[];
    readonly theme?: ThemeMode;
    readonly contrast?: ContrastMode;
    readonly reportMissingEngineModdle?: boolean;
    onWarning?(message: string): void;
    onError?(error: unknown): void;
    onModeChanged?(mode: EditableSurfaceMode): void;
}

/**
 * The one kernel: builds bpmn-js from a base and the merged features, and owns
 * the surface's lifecycle, document I/O, view state, theme and mode. Two-phase
 * like the presets, so a `destroy()` while `init()` awaits leaves nothing behind.
 */
export class KernelSurface {
    private readonly core: SurfaceCore<KernelInstance>;

    private readonly reporter: SurfaceReporter;

    private readonly pendingInput: PendingPanelInput;

    // Resumes in this order: panel input, the gesture, the search pad, then the label
    // editor, which a later command or selection change, such as the pad's preselect,
    // would complete. Panel input finishes later, once the panel drew its field again.
    private readonly carry: ImportCarry;

    private readonly wiring: InstanceWiring;

    private readonly editing: EditingGuard;

    private readonly missingEngineModdle: MissingEngineModdleReport;

    // Every import goes through the guard here, so a rejected text leaves the diagram as it was.
    private readonly importDiagram: ImportDiagram;

    private readonly peerPatch: PeerPatch;

    // Replaced on every init(), so a destroy() or a second init() during the await is seen.
    private store = new DisposableStore();

    private kind: SurfaceBaseKind | undefined;

    private modal = false;

    /**
     * @param defaultModules The modules composition hands every surface, registered
     *   right after the kernel's own and before the features.
     */
    constructor(
        private readonly container: HTMLElement,
        private readonly options: KernelSurfaceOptions,
        private readonly defaultModules: readonly unknown[],
    ) {
        this.core = new SurfaceCore(
            container,
            Object.freeze([container, ...(options.extraRoots ?? [])]),
        );
        this.reporter = createReporter({
            onWarning: options.onWarning,
            onError: options.onError,
            onEditLost: options.onEditLost,
        });
        this.pendingInput = new PendingPanelInput(this.core);
        this.carry = new ImportCarry(
            [
                new PanelInputCarry(this.pendingInput, this.core),
                new GestureCarry(this.core),
                new SearchPadCarry(this.core),
                new LabelEditorCarry(this.core),
                new ScriptTabHolding(this.core),
            ],
            this.reporter,
            new ElementNames(this.core),
        );
        this.wiring = new InstanceWiring(this.core, this.carry, this.reporter, options);
        this.editing = new EditingGuard(this.core, this.carry, this.reporter);
        this.importDiagram = createDiagramImport((error) => this.reporter.reportError(error));
        this.peerPatch = new PeerPatch(this.core, this.importDiagram, this.carry, (error) =>
            this.reporter.reportError(error),
        );
        this.missingEngineModdle = new MissingEngineModdleReport(
            this.core,
            this.reporter,
            options.reportMissingEngineModdle !== false,
        );
    }

    /** Whether `init()` built the surface with a mode. */
    get isModal(): boolean {
        return this.modal;
    }

    /** @throws {NoModelerError} Before `init()` has built an instance. */
    get base(): SurfaceBaseKind {
        if (!this.kind) {
            throw new NoModelerError();
        }
        return this.kind;
    }

    get viewport(): ViewportManager {
        return this.core.viewport;
    }

    get selection(): SelectionManager {
        return this.core.selection;
    }

    get rootElement(): RootElementManager {
        return this.core.rootElement;
    }

    async init(): Promise<void> {
        this.store.dispose();
        const store = new DisposableStore();
        this.store = store;
        const features = this.options.features;
        const [base, ...outcomes] = await Promise.allSettled<unknown>([
            loadSurfaceBase(this.options.base),
            ...features,
            ...(this.options.plugins ?? []),
        ]);
        if (this.store !== store || store.isDisposed) {
            return;
        }
        if (base.status === "rejected") {
            throw new Error("the surface base failed to load", { cause: base.reason });
        }
        const Base = base.value as BaseConstructor;
        const kind = surfaceBaseKind(Base);
        const mode = this.modeOn(kind);
        const kernelModules = [
            ...(mode === undefined ? [] : [createSurfaceModeModule(mode)]),
            ...(kind === "modeler"
                ? [
                      createEditingLockModule(),
                      createMinimalWritesModule(),
                      createDiagramReloadsModule(),
                  ]
                : []),
            createDiagramTextGuardModule(),
            this.core.rootsModule(),
        ];
        const merged = mergeSurfaceFeatures(
            outcomes.slice(0, features.length),
            outcomes.slice(features.length),
            kernelVocabularyOf(kernelModules),
            this.reporter,
        );
        const additionalModules = [...kernelModules, ...this.defaultModules, ...merged.modules];
        this.core.allocate(
            store,
            () =>
                new Base({
                    ...merged.config,
                    container: this.container,
                    moddleExtensions: merged.moddleExtensions,
                    additionalModules,
                }),
        );
        this.kind = kind;
        this.modal = mode !== undefined;
        this.wiring.wire(store, mode);
        // After the wiring, so its guard wraps the command stack outside the recovery.
        this.editing.wire(store, this.core.roots);
    }

    private modeOn(kind: SurfaceBaseKind): EditableSurfaceMode | undefined {
        const { mode, onModeChanged } = this.options;
        if (mode !== undefined && kind !== "modeler") {
            this.reporter.warn("mode needs a modeler base; this surface is built without one");
            return undefined;
        }
        if (mode === undefined && onModeChanged) {
            this.reporter.warn("onModeChanged needs a mode on a modeler base; it is never called");
        }
        return mode === undefined ? undefined : parseEditableMode(mode);
    }

    destroy(): void {
        this.store.dispose();
        this.core.releaseManagers();
    }

    getService<T = unknown>(name: string): T {
        return this.core.service<T>(name);
    }

    /** `undefined` when the instance was built without the service. */
    optionalService<T>(name: string): T | undefined {
        return this.core.optionalService<T>(name);
    }

    /** Replaces the document: input carried across the import is dropped. */
    loadDiagram(xml: string): Promise<ImportXMLResult> {
        return this.editing.duringImport(() =>
            this.replacing(() => this.carry.discardAcross(() => this.importAndArm(xml))),
        );
    }

    private async replacing<R>(replace: () => Promise<R>): Promise<R> {
        const store = this.store;
        const result = await replace();
        this.announce(store, () => this.reloads()?.announceReplacement());
        return result;
    }

    /** Tells the reload listeners, unless the surface was destroyed meanwhile; one that throws fails no import. */
    private announce(store: DisposableStore, tell: () => void): void {
        if (store.isDisposed) return;
        try {
            tell();
        } catch (error) {
            this.reporter.reportError(error);
        }
    }

    private reloads(): DiagramReloads | undefined {
        return this.core.optionalService<DiagramReloads>(DIAGRAM_RELOADS);
    }

    private async importAndArm(
        xml: string,
        inspected?: DiagramTextVerdict<ParsedDiagram>,
    ): Promise<ImportXMLResult> {
        const result = await this.importDiagram(this.core.instance, xml, inspected);
        this.core.armInitialViewport();
        this.missingEngineModdle.check(xml, this.kind);
        return result;
    }

    /**
     * A revision of the same document: a change the canvas patch covers is written
     * onto the drawn elements; otherwise the text is imported, and carried input
     * resumes once the view is back.
     */
    reloadDiagram(xml: string): Promise<ImportXMLResult> {
        return this.editing.duringImport(async () => {
            const reloads = this.reloads();
            if (!reloads) return this.takeOutsideText(xml, undefined);
            const store = this.store;
            const ownEdits = reloads.ownEdits;
            let change = NOTHING_CHANGED;
            const result = await reloads.whileReloading(() =>
                this.takeOutsideText(xml, reloads, (found) => (change = found)),
            );
            if (ownEdits.length === 0 || change === NOTHING_CHANGED) {
                this.announce(store, () => reloads.announceReload(change));
            } else {
                // The redraw is told now, its change once our own edits are told apart from it.
                this.announce(store, () => reloads.announceReload(NOTHING_CHANGED));
                void this.announceBesideOwnEdits(store, reloads, { change, xml, ownEdits });
            }
            return result;
        });
    }

    /** Where our texts cannot be read, their edits are marked like any other change. */
    private async announceBesideOwnEdits(
        store: DisposableStore,
        reloads: DiagramReloads,
        reload: {
            readonly change: OutsideChange;
            readonly xml: string;
            readonly ownEdits: readonly OwnEditTexts[];
        },
    ): Promise<void> {
        if (store.isDisposed) return;
        const { replacements } = reloads;
        const outside = await outsideChangeBesideOwnEdits(
            this.core.service("moddle"),
            reload.change,
            reload.xml,
            reload.ownEdits,
        ).catch((error: unknown) => {
            this.reporter.reportError(error);
            return reload.change;
        });
        if (reloads.replacements !== replacements) return;
        this.announce(store, () => reloads.announceReload(outside));
    }

    private async takeOutsideText(
        xml: string,
        reloads: DiagramReloads | undefined,
        found?: (change: OutsideChange) => void,
    ): Promise<ImportXMLResult> {
        const compare = (shown: ModdleElement, incoming: ModdleElement): void => {
            try {
                found?.(outsideChangeBetween(shown, incoming));
            } catch (error) {
                this.reporter.reportError(error);
            }
        };
        const attempt = reloads?.patches
            ? await this.peerPatch
                  .attempt(xml, reloads.watched ? compare : undefined)
                  .catch((error: unknown) => {
                      this.reporter.reportError(error);
                      return { kind: "full" as const, inspected: undefined, error: undefined };
                  })
            : { kind: "full" as const, inspected: undefined, error: undefined };
        if (attempt.kind === "full" && attempt.error !== undefined) {
            this.reporter.reportError(attempt.error);
        }
        if (reloads) {
            reloads.lastReload = attempt.kind === "patched" ? "patched" : "imported";
            reloads.droppedSteps = attempt.kind === "patched" && attempt.droppedSteps;
        }
        if (attempt.kind === "patched") {
            return attempt.result;
        }
        return this.carry.carryAcross(() =>
            this.core.keepViewAcross(() => this.importAndArm(xml, attempt.inspected)),
        );
    }

    newDiagram(): Promise<ImportXMLResult> {
        return this.editing.duringImport(() =>
            this.replacing(() =>
                this.carry.discardAcross(async () => {
                    const instance = this.core.instance;
                    const template = this.core.optionalService<DiagramTemplate>(DIAGRAM_TEMPLATE);
                    const result = template
                        ? await this.importDiagram(instance, template.newDiagramXml())
                        : await instance.createDiagram!();
                    this.core.armInitialViewport();
                    return result;
                }),
            ),
        );
    }

    async exportDiagram(): Promise<string> {
        return exportFormattedXml(this.core.instance);
    }

    async getDiagramSvg(): Promise<string> {
        return exportSvg(this.core.instance);
    }

    captureViewState(): ViewState {
        return this.core.captureViewState();
    }

    applyViewState(state: ViewState): void {
        this.core.applyViewState(state);
    }

    setTheme(theme: ThemeMode): void {
        this.core.setTheme(this.store, theme);
    }

    setContrast(contrast: ContrastMode): void {
        this.core.setContrast(this.store, contrast);
    }

    hasPendingInput(): boolean {
        return this.pendingInput.hasPending();
    }

    flushPendingInput(): void {
        this.pendingInput.flush();
    }

    onCommandStackChanged(listener: () => void): Disposer {
        return subscribeCommandStackChanged(this.core, listener);
    }

    setMode(mode: EditableSurfaceMode): void {
        this.surfaceMode().set(mode);
    }

    getMode(): EditableSurfaceMode {
        return this.surfaceMode().get();
    }

    private surfaceMode(): KernelSurfaceMode {
        return this.core.service<KernelSurfaceMode>(SURFACE_MODE_SERVICE);
    }
}
