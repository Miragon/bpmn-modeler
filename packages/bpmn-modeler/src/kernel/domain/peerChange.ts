import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";

/*
 * What a peer's text changes against the live definitions, as far as the canvas
 * patch covers it: a rename, a move, a resize, changed waypoints or label
 * bounds, and the order of a list. It reads only those aspects; whatever else
 * differs is caught after the patch, when the export no longer equals our own
 * serialization of the incoming text.
 */

export interface Bounds {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export interface Point {
    readonly x: number;
    readonly y: number;
}

/** One difference the patch writes into the live element it names. */
export type PeerEdit<E = ModdleElement> =
    | {
          readonly kind: "name";
          readonly element: E;
          readonly name: string | undefined;
      }
    | { readonly kind: "bounds"; readonly di: E; readonly bounds: Bounds }
    | {
          readonly kind: "waypoints";
          readonly di: E;
          readonly waypoints: readonly Point[];
      }
    | {
          readonly kind: "label";
          readonly di: E;
          /** The incoming `bpmndi:BPMNLabel`; none when the incoming DI has none. */
          readonly label: { readonly bounds: Bounds | undefined } | undefined;
      }
    | {
          /** A list of live elements in the incoming order, members of a lane's `flowNodeRef` included. */
          readonly kind: "list";
          readonly owner: E;
          readonly property: string;
          readonly members: readonly E[];
      };

/** A live plane's DI elements in the order the incoming plane lists them. */
interface PlaneOrder<E = ModdleElement> {
    readonly plane: E;
    readonly planeElement: readonly E[];
}

export type PeerChange<E = ModdleElement> =
    | {
          readonly kind: "patch";
          readonly edits: readonly PeerEdit<E>[];
          readonly planes: readonly PlaneOrder<E>[];
          /** The ids of the elements whose name or DI the patch changes. */
          readonly touchedIds: ReadonlySet<string>;
      }
    | { readonly kind: "full"; readonly reason: string };

export function comparePeerChange(_live: ModdleElement, _incoming: ModdleElement): PeerChange {
    return { kind: "full", reason: "not compared yet" };
}

export function patchHolds(_exported: string, _expected: string): boolean {
    return false;
}
