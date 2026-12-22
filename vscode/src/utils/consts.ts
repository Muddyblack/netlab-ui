export const EXTENSION_ID = 'netlab-ui';

/** View ids, as contributed in package.json. */
export const VIEW_EXPLORER = 'netlab-ui.explorer';
/** Hidden: its badge puts the running-lab count on the activity bar icon. */
export const VIEW_BADGE_PROXY = 'netlab-ui.runningLabsBadge';

/** The webview panel type of the canvas. */
export const PANEL_VIEW_TYPE = 'netlab-ui';

/** The webview panel type of web pages (Grafana). */
export const WEB_PANEL_VIEW_TYPE = 'netlab-ui.web';

/** Context keys for `when` clauses in package.json. */
export const CONTEXT_SERVER_RUNNING = 'netlab-ui.serverRunning';
/** The netlab topology files netlab-ui found (for the editor title buttons). */
export const CONTEXT_LAB_FILES = 'netlab-ui.labFiles';

/** Messages between the extension, the webview shell and the netlab-ui iframe. */
export const MSG_OPEN_CHAT = 'netlab-ui.openChat';
export const MSG_OPEN_DIALOG = 'netlab-ui.openDialog';
export const MSG_THEME = 'netlab-ui.vscodeTheme';
export const MSG_REQUEST_THEME = 'netlab-ui.requestVscodeTheme';
/** An explorer action from the sidebar, for the canvas to run. */
export const MSG_EXPLORER_ACTION = 'netlab-ui.explorerAction';
/** From netlab-ui in the sidebar: it supports explorer-only mode. */
export const MSG_EXPLORER_READY = 'netlab-ui.explorerReady';
/** How long the sidebar waits for that after the app has started. */
export const EXPLORER_READY_TIMEOUT_MS = 4000;
/** From a canvas: open this lab in its own editor tab. */
export const MSG_OPEN_LAB_TAB = 'netlab-ui.openLabTab';
/** From a canvas: open this file in VS Code's editor. */
export const MSG_OPEN_FILE = 'netlab-ui.openFile';
/** From any page: open this web address (Grafana, a pop-out) in the browser. */
export const MSG_OPEN_EXTERNAL = 'netlab-ui.openExternal';
/** From a canvas: show generated text or SVG in an editor. */
export const MSG_OPEN_DOCUMENT = 'netlab-ui.openDocument';
/** From a canvas: open netlab-ui with these query parameters (a popped-out terminal) in its own tab. */
export const MSG_OPEN_PAGE = 'netlab-ui.openPage';
/** From a canvas: show this web page (Grafana) in its own tab. */
export const MSG_OPEN_WEB_PAGE = 'netlab-ui.openWebPage';
/** From a canvas: run a node shell, an AI agent or a plain shell in VS Code's terminal. */
export const MSG_OPEN_TERMINAL = 'netlab-ui.openTerminal';
/** From any page: a preference changed (see services/preferences.ts). */
export const MSG_SAVE_PREFERENCE = 'netlab-ui.savePreference';
/** To a canvas: whether its tab is showing (hidden ones pause their polling). */
export const MSG_PANEL_VISIBLE = 'netlab-ui.panelVisible';
/** Messages the webview shell passes from netlab-ui up to the extension. */
export const MSGS_TO_EXTENSION = [
  MSG_EXPLORER_ACTION, MSG_OPEN_LAB_TAB, MSG_OPEN_FILE, MSG_OPEN_EXTERNAL, MSG_OPEN_DOCUMENT, MSG_OPEN_PAGE,
  MSG_OPEN_WEB_PAGE, MSG_OPEN_TERMINAL, MSG_SAVE_PREFERENCE,
];

/** How often the activity bar badge rechecks the running labs. */
export const BADGE_REFRESH_MS = 15000;
