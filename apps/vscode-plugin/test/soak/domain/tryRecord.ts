import { isNotable, type TryVerdict } from "./tryClassification";
import type { TryObservation } from "./tryObservation";

// A line of tries.jsonl. A large text keeps only its size, except in a
// scenario's first notable tries: on a large model nearly every try can be
// notable, and hundreds of tries of a 300 KB model would fill the disk.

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
const NOTABLE_TRIES_WITH_TEXTS = 3;

const encoder = new TextEncoder();
const bytesOf = (text: string) => encoder.encode(text).length;

/** Turns the run's tries into records, in the order they ran. */
export class TryRecords {
    private readonly maxTextBytes: number;
    private readonly notableWithTexts: number;
    private readonly notableSeen = new Map<TryObservation["scenario"], number>();

    constructor({
        maxTextBytes = MAX_RECORDED_TEXT_BYTES,
        notableWithTexts = NOTABLE_TRIES_WITH_TEXTS,
    }: { readonly maxTextBytes?: number; readonly notableWithTexts?: number } = {}) {
        this.maxTextBytes = maxTextBytes;
        this.notableWithTexts = notableWithTexts;
    }

    recordOf(observation: TryObservation, verdict: TryVerdict): TryRecord {
        if (isNotable(verdict)) {
            const seen = this.notableSeen.get(observation.scenario) ?? 0;
            this.notableSeen.set(observation.scenario, seen + 1);
            if (seen < this.notableWithTexts) return { verdict, observation };
        }
        return { verdict, observation: this.shortened(observation) };
    }

    private shortened(observation: TryObservation): ObservationRecord {
        const fits = (text: string) => bytesOf(text) <= this.maxTextBytes;
        const { roomText, document, documentTimeline } = observation;
        return {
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
        };
    }
}
