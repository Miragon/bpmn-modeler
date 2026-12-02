import type {
    CodeLinkPort as LibraryCodeLinkPort,
    ImplementationKind as LibraryImplementationKind,
} from "@miragon/bpmn-modeler-code-link";
import type { ImplementationEntry as LibraryImplementationEntry } from "@miragon/bpmn-modeler-types";

/** @experimental The host side of the code-link feature: opens a task's implementation. */
export type CodeLinkPort = LibraryCodeLinkPort;

/** @experimental How the host resolves a task's implementation reference to a source file. */
export type ImplementationKind = LibraryImplementationKind;

/** @experimental One task's implementation reference, as the port's `syncActivities` receives it. */
export type ImplementationEntry = LibraryImplementationEntry;
