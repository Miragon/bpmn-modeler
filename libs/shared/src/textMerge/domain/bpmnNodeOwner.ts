const DI_REFERENCE = /\sbpmnElement="([^"]*)"/;
const ID = /\sid="([^"]*)"/;

/** A DI node answers to the element it draws, any other node to its own id. */
export const bpmnNodeOwnerId = (startTag: string): string | undefined =>
    (DI_REFERENCE.exec(startTag) ?? ID.exec(startTag))?.[1];
