import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Loads the built bundle (`npm run build`) against a stub `vscode` module and
// checks that activate() registers every command and view package.json declares.
test('activate registers every contributed command and view', t => {
  const bundle = new URL('../dist/extension.cjs', import.meta.url);
  if (!fs.existsSync(bundle)) {
    t.skip('run `npm run build` first');
    return;
  }
  const commands: string[] = [];
  const views: string[] = [];
  const stub = {
    EventEmitter: class extends EventEmitter {
      event = (listener: () => void) => {
        this.on('change', listener);
        return { dispose: () => this.off('change', listener) };
      };
      fire() { this.emit('change'); }
      dispose() { this.removeAllListeners(); }
    },
    TreeItem: class {},
    ThemeIcon: class {},
    ThemeColor: class {},
    commands: {
      registerCommand: (id: string) => (commands.push(id), { dispose() {} }),
      executeCommand: async () => undefined,
    },
    window: {
      registerWebviewViewProvider: (id: string) => (views.push(id), { dispose() {} }),
      registerWebviewPanelSerializer: () => ({ dispose() {} }),
      createTreeView: (id: string) => (views.push(id), { badge: undefined, dispose() {} }),
    },
    lm: { registerMcpServerDefinitionProvider: () => ({ dispose() {} }) },
    workspace: {
      workspaceFolders: undefined,
      onDidSaveTextDocument: () => ({ dispose() {} }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
      onDidCreateFiles: () => ({ dispose() {} }),
      onDidDeleteFiles: () => ({ dispose() {} }),
    },
  };

  const require = createRequire(import.meta.url);
  const Module = require('node:module');
  const load = Module._load;
  Module._load = function (request: string, ...rest: unknown[]) {
    return request === 'vscode' ? stub : load.call(this, request, ...rest);
  };
  t.after(() => { Module._load = load; });

  const extension = require(bundle.pathname);
  const context = { subscriptions: [] as { dispose(): void }[], extensionUri: {}, globalState: { get: () => undefined, update: async () => undefined } };
  extension.activate(context);

  const manifest = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const declared = manifest.contributes.commands.map((c: { command: string }) => c.command);
  assert.deepEqual([...commands].sort(), [...declared].sort());
  const declaredViews = manifest.contributes.views['netlab-ui'].map((v: { id: string }) => v.id);
  assert.deepEqual([...views].sort(), [...declaredViews].sort());

  for (const disposable of context.subscriptions) disposable.dispose();
});
