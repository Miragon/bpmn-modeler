import { isNotable, type TryVerdict } from "./tryClassification";
import type { TryObservation } from "./tryObservation";

// A line of tries.jsonl. A clean try of a large model keeps only its texts'
// sizes: hundreds of tries of a 300 KB model would fill the disk otherwise.

/** A text left out of the record. */
interface TextSize {
    readonly bytes: number;
}

type Recorded<Text> = Text | TextSize;

interface ObservationRecord extends Omit<
    TryObservation,
    "roomText" | "document" | "documentTimeline"
> {
    readonly roomText: Recorded<string>;
    readonly document:
        | TryObservation["document"]
        | (TextSize & { readonly isDirty: boolean; readonly equalsRoom: boolean });
    readonly documentTimeline?: readonly (
        | { readonly at: number; readonly text: string }
        | { readonly at: number; readonly bytes: number }
    )[];
}

export interface TryRecord {
    readonly verdict: TryVerdict;
    readonly observation: ObservationRecord;
}

const MAX_RECORDED_TEXT_BYTES = 65_536;

const encoder = new TextEncoder();
const bytesOf = (text: string) => encoder.encode(text).length;

export function tryRecordOf(
    observation: TryObservation,
    verdict: TryVerdict,
    maxTextBytes = MAX_RECORDED_TEXT_BYTES,
): TryRecord {
    if (isNotable(verdict)) return { verdict, observation };
    const fits = (text: string) => bytesOf(text) <= maxTextBytes;
    const { roomText, document, documentTimeline } = observation;
    return {
        verdict,
        observation: {
            ...observation,
            roomText: fits(roomText) ? roomText : { bytes: bytesOf(roomText) },
            document:
                document === null || fits(document.text)
                    ? document
                    : {
                          bytes: bytesOf(document.text),
                          isDirty: document.isDirty,
                          equalsRoom: document.text === roomText,
                      },
            ...(documentTimeline
                ? {
                      documentTimeline: documentTimeline.map(({ at, text }) =>
                          fits(text) ? { at, text } : { at, bytes: bytesOf(text) },
                      ),
                  }
                : {}),
        },
    };
}
