const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const host = '127.0.0.1';

async function availablePort() {
  const socket = net.createServer().listen(0, host);
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function startServer(executable, folders, signal) {
  const port = await availablePort();
  const token = randomBytes(32).toString('hex');
  const origin = 'http://' + host + ':' + port;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'netlab-ui-'));
  const cleanup = () => fs.rm(dir, { recursive: true, force: true });
  let child;
  try {
    signal.throwIfAborted();
    const env = { ...process.env, NETLAB_UI_TOKEN: token, NETLAB_UI_EXIT_ON_STDIN_EOF: '1' };
    // Basic auth would also challenge the iframe's static asset requests.
    delete env.NETLAB_UI_AUTH;
    delete env.NETLAB_UI_AUTH_FILE;
    if (folders.length) {
      env.NETLAB_WORKSPACE_CONFIG = path.join(dir, 'workspaces.json');
      await fs.writeFile(env.NETLAB_WORKSPACE_CONFIG, JSON.stringify({ workspaces: folders }));
    }
    signal.throwIfAborted();
    child = spawn(executable, ['serve', '--host', host, '--port', String(port)], {
      cwd: os.homedir(), env, stdio: ['pipe', 'ignore', 'pipe']
    });
  } catch (error) {
    await cleanup();
    throw error;
  }

  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', chunk => {
    diagnostics = (diagnostics + chunk).slice(-2000);
  });
  const closed = new Promise(resolve => {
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
    closed.then(() => clearTimeout(timer));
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
async function waitForLogin(origin, token, signal, closed) {
  async function status(headers) {
    const response = await fetch(origin + '/api/user-state', {
      headers, signal: AbortSignal.timeout(2000), redirect: 'error'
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

module.exports = { startServer };
