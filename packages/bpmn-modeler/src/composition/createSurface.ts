import type {
    BpmnSurface,
    EditingSurface,
    EditingSurfaceOptions,
    ModalSurface,
    ModalSurfaceOptions,
    ViewerSurfaceOptions,
    ViewingSurface,
} from "../kernel/port/bpmnSurface";
import type { SurfaceLossOptions } from "../kernel/port/surfaceLossOptions";
import { KernelSurface } from "../kernel/service/kernelSurface";
import { surfaceHandleOf } from "../kernel/service/kernelSurfaceHandle";
import { initOrTeardown } from "../kernel/service/surfaceLifecycle";
import { kernelDefaultModules } from "./kernelDefaults";

type AnySurfaceOptions = ViewerSurfaceOptions | EditingSurfaceOptions | ModalSurfaceOptions;

/**
 * @experimental Builds a surface from a bpmn-js base and a list of features.
 *
 * Features merge in list order, then plugins; the kernel registers
 * `surfaceRoots` (and `surfaceMode` with a `mode`), then focus and the fit
 * button, before any of them. A failure leaves the container as it was.
 */
export function createSurface(
    container: HTMLElement,
    options: ModalSurfaceOptions,
): Promise<ModalSurface>;
export function createSurface(
    container: HTMLElement,
    options: EditingSurfaceOptions,
): Promise<EditingSurface>;
export function createSurface(
    container: HTMLElement,
    options: ViewerSurfaceOptions,
): Promise<ViewingSurface>;
export function createSurface(
    container: HTMLElement,
    options: AnySurfaceOptions,
): Promise<BpmnSurface> {
    return openSurface(container, options);
}

/** `createSurface` for in-repo callers, which may pass the options held back from it. */
export function buildSurface(
    container: HTMLElement,
    options: ModalSurfaceOptions & SurfaceLossOptions,
): Promise<ModalSurface>;
export function buildSurface(
    container: HTMLElement,
    options: EditingSurfaceOptions & SurfaceLossOptions,
): Promise<EditingSurface>;
export function buildSurface(
    container: HTMLElement,
    options: AnySurfaceOptions & SurfaceLossOptions,
): Promise<BpmnSurface> {
    return openSurface(container, options);
}

async function openSurface(
    container: HTMLElement,
    options: AnySurfaceOptions & SurfaceLossOptions,
): Promise<BpmnSurface> {
    const { handleGlobalEscape, ...kernelOptions } = options;
    const kernel = await initOrTeardown(
        () =>
            new KernelSurface(
                container,
                kernelOptions,
                kernelDefaultModules({ handleGlobalEscape }),
            ),
        (surface) => surface.init(),
    );
    return surfaceHandleOf(kernel);
}
