/** What a canvas holds as the root of the plane it shows. */
export interface PlaneRoot {
    readonly businessObject?: { readonly $instanceOf?: (type: string) => boolean };
}

/** Whether the plane is a sub-process the user drilled into: it has coordinates of its own. */
export function isSubProcessPlane({ businessObject }: PlaneRoot): boolean {
    return businessObject?.$instanceOf?.("bpmn:SubProcess") === true;
}
