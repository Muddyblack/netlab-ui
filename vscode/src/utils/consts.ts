export const EXTENSION_ID = 'netlab-ui';

/** View ids, as contributed in package.json. */
export const VIEW_EXPLORER = 'netlab-ui.explorer';
/** Hidden: its badge puts the running-lab count on the activity bar icon. */
export const VIEW_BADGE_PROXY = 'netlab-ui.runningLabsBadge';

/** The webview panel type of the canvas. */
export const PANEL_VIEW_TYPE = 'netlab-ui';

/** Context keys for `when` clauses in package.json. */
export const CONTEXT_SERVER_RUNNING = 'netlab-ui.serverRunning';

/** Messages between the extension, the webview shell and the netlab-ui iframe. */
export const MSG_OPEN_CHAT = 'netlab-ui.openChat';
export const MSG_OPEN_LAB = 'netlab-ui.openLab';
export const MSG_OPEN_DIALOG = 'netlab-ui.openDialog';
export const MSG_THEME = 'netlab-ui.vscodeTheme';
export const MSG_REQUEST_THEME = 'netlab-ui.requestVscodeTheme';
/** An explorer action from the sidebar, for the canvas to run. */
export const MSG_EXPLORER_ACTION = 'netlab-ui.explorerAction';

/** How often the activity bar badge rechecks the running labs. */
export const BADGE_REFRESH_MS = 15000;
