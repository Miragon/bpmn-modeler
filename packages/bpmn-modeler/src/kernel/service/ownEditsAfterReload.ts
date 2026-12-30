import type { ModdleElement } from "@miragon/bpmn-modeler-diff/domain";
import type { OwnEditTexts } from "@miragon/bpmn-modeler-types/domain";

import type { OutsideChange } from "../domain/outsideChange";
import { type OwnEdits, withoutOwnEdits } from "../domain/ownEdits";
import type { ParsingModdle } from "../port/diagramTextGuard";

/** Lets the browser paint, take input and run the import that may bring our edit back. */
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

/**
 * `change`, which reloading `xml` made, without our own edits. Each parse runs
 * in a task of its own, since a large model's takes about 100 ms, and `xml` is
 * parsed anew, since the canvas may have taken over the reload's own parse.
 */
export async function outsideChangeBesideOwnEdits(
    moddle: ParsingModdle,
    change: OutsideChange,
    xml: string,
    texts: readonly OwnEditTexts[],
): Promise<OutsideChange> {
    const parsed = async (text: string): Promise<ModdleElement> => {
        await nextTask();
        const { rootElement } = (await moddle.fromXML(text, "bpmn:Definitions")) as {
            rootElement: ModdleElement;
        };
        return rootElement;
    };
    const incoming = await parsed(xml);
    const ownEdits: OwnEdits[] = [];
    for (const { shown, expected } of texts) {
        ownEdits.push({ shown: await parsed(shown), expected: await parsed(expected) });
    }
    await nextTask();
    return withoutOwnEdits(change, incoming, ownEdits);
}
