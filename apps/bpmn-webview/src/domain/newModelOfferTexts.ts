export const NEW_MODEL_OFFER_TEXTS = {
    empty: "This BPMN file is empty.",
    choose: "Choose execution platform",
} as const;

/** Every key the new model offer passes to translate(). */
export const NEW_MODEL_OFFER_KEYS: readonly string[] = Object.values(NEW_MODEL_OFFER_TEXTS);
