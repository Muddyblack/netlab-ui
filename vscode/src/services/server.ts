import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

import type { NetlabServer } from '../types/netlab.ts';

const host = '127.0.0.1';

async function availablePort(): Promise<number> {
  const socket = net.createServer().listen(0, host);
  await once(socket, 'listening');
  const { port } = socket.address() as net.AddressInfo;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

/** Start `netlab-ui serve` on loopback, signed in with a fresh token. */
export async function startServer(executable: string, folders: string[], signal: AbortSignal): Promise<NetlabServer> {
  const port = await availablePort();
  const token = randomBytes(32).toString('hex');
  const origin = 'http://' + host + ':' + port;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'netlab-ui-'));
  const cleanup = () => fs.rm(dir, { recursive: true, force: true });
  let child: ChildProcessByStdio<Writable, null, Readable>;
  try {
    signal.throwIfAborted();
    const env: NodeJS.ProcessEnv = { ...process.env, NETLAB_UI_TOKEN: token, NETLAB_UI_EXIT_ON_STDIN_EOF: '1' };
    // Basic auth would also challenge the iframe's static asset requests.
    delete env.NETLAB_UI_AUTH;
    delete env.NETLAB_UI_AUTH_FILE;
    if (folders.length) {
      env.NETLAB_WORKSPACE_CONFIG = path.join(dir, 'workspaces.json');
      await fs.writeFile(env.NETLAB_WORKSPACE_CONFIG, JSON.stringify({ workspaces: folders }));
    }
    signal.throwIfAborted();
    child = spawn(executable, ['serve', '--host', host, '--port', String(port)], {
      cwd: os.homedir(), env, stdio: ['pipe', 'ignore', 'pipe'],
    });
  } catch (error) {
    await cleanup();
    throw error;
  }

  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    diagnostics = (diagnostics + chunk).slice(-2000);
  });
  const closed = new Promise<Error>(resolve => {
    child.once('error', resolve);
    child.once('close', code => {
      resolve(new Error('netlab-ui exited (' + code + '). ' + diagnostics.replaceAll(token, '[redacted]')));
    });
  });
  const stop = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill();
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    timer.unref();
    void closed.then(() => clearTimeout(timer));
  };
  signal.addEventListener('abort', stop, { once: true });
  closed.then(() => {
    signal.removeEventListener('abort', stop);
    return cleanup();
  }).catch(console.error);

  try {
    await waitForLogin(origin, token, signal, closed);
    return { origin, token, closed };
  } catch (error) {
    if (!signal.aborted) stop();
    throw error;
  }
}

// Health is public. Check both sides of the login before loading the UI.
async function waitForLogin(origin: string, token: string, signal: AbortSignal, closed: Promise<Error>): Promise<void> {
  async function status(headers?: Record<string, string>) {
    const response = await fetch(origin + '/api/user-state', {
      headers, signal: AbortSignal.timeout(2000), redirect: 'error',
    }).catch(() => undefined);
    await response?.body?.cancel();
    return response?.status;
  }

  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    const anonymous = await status();
    if (anonymous !== undefined) {
      if (anonymous !== 401 || await status({ Authorization: 'Bearer ' + token }) !== 200) {
        throw new Error('Backend sign-in failed. Upgrade netlab-ui on the workspace host.');
      }
      return;
    }
    const error = await Promise.race([closed, delay(150)]);
    if (error) throw error;
  }
  throw new Error('Timed out waiting for netlab-ui to start.');
}
