/**
 * Stacking inside clab-ui's editor area: documents (file and web tabs) sit above its floating canvas toolbar and
 * zoom controls (app-bar level), which act on the canvas a document replaces, and below its side panel (drawer
 * level). The session dock sits above documents, so shells and logs stay usable on a file tab.
 */
type ZTheme = { zIndex: { appBar: number } };
export const DOCUMENT_LAYER_Z = (theme: ZTheme) => theme.zIndex.appBar + 1;
export const SESSION_DOCK_LAYER_Z = (theme: ZTheme) => theme.zIndex.appBar + 2;
