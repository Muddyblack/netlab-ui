import type * as vscode from 'vscode';

const STATE_KEY = 'netlab-ui.preferences';
const MAX_VALUE = 16 * 1024;
const MAX_KEYS = 100;

/**
 * netlab-ui keeps its preferences (dismissed hints, panel sizes, explorer
 * state) in the page's local storage. Here every page and every server start
 * has a new address, and so an empty one: the extension keeps them instead and
 * hands them to each new page.
 */
export class Preferences {
  private readonly memento: Pick<vscode.Memento, 'get' | 'update'>;

  constructor(memento: Pick<vscode.Memento, 'get' | 'update'>) {
    this.memento = memento;
  }

  all(): Record<string, string> {
    return { ...this.memento.get<Record<string, string>>(STATE_KEY) };
  }

  /** Store what a page saved; `null` removes it. Anything malformed or oversized is ignored. */
  save(key: unknown, value: unknown): void {
    if (typeof key !== 'string' || !key || key.length > 200) return;
    const prefs = this.all();
    if (value === null) delete prefs[key];
    else if (typeof value !== 'string' || value.length > MAX_VALUE) return;
    else if (!(key in prefs) && Object.keys(prefs).length >= MAX_KEYS) return;
    else prefs[key] = value;
    void this.memento.update(STATE_KEY, prefs);
  }
}
