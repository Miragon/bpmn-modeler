/** A dmn-js view as the link reads it. */
export interface LinkedView {
    readonly id: string;
    readonly type: string;
    readonly element: { readonly id: string; readonly name?: string };
}

/** The way back from an open view: the DRD to open, its name, and the element to select there. */
export interface DrdLink<View extends LinkedView = LinkedView> {
    readonly drdName: string;
    readonly elementId: string;
    readonly drd: View;
}

/** The link from `activeView` back to the DRD, or none while the DRD itself is open. */
export function drdLinkOf<View extends LinkedView>(
    views: readonly View[],
    activeView: View | undefined,
): DrdLink<View> | undefined {
    const drd = views.find((view) => view.type === "drd");
    if (!drd || !activeView || activeView.type === "drd") {
        return undefined;
    }
    return {
        drdName: drd.element.name || drd.element.id,
        elementId: activeView.element.id,
        drd,
    };
}
