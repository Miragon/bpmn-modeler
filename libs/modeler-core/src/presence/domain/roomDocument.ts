/** Whether the document lives in a designIQ room. designIQ is asked about no other. */
export function isRoomDocument(uri: string): boolean {
    return uri.startsWith("designiq:");
}
