/** Two texts of a page around edits of its own that an outside text lacks or brings back. */
export interface OwnEditTexts {
    /** Has the edited elements as the canvas shows them. */
    readonly shown: string;
    /** Has them as the outside text does, unless someone else changed them too. */
    readonly expected: string;
}
