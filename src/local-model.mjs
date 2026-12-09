import { spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

async function availablePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

export async function localModel(directory, external) {
  if (external) return { available: true, connect: async () => external, stop() {}, info: () => ({ status: 'external' }) };
  const cpu = join(directory, 'ai', 'llama-cpu', 'llama-server.exe');
  const vulkan = join(directory, 'ai', 'llama-vulkan', 'llama-server.exe');
  const model = join(directory, 'ai', 'qwen2.5-1.5b-instruct-q4_k_m.gguf');
  const exists = path => access(path).then(() => true, () => false);
  const ready = process.platform === 'win32' && await exists(cpu) && await exists(model);
  const marker = join(directory, 'ai', 'enable-vulkan');
  const device = ready && await exists(vulkan) ? (await readFile(marker, 'utf8').catch(() => '')).trim() : '';
  const accelerated = /^Vulkan\d+$/.test(device);
  let child;
  let pending;
  let endpoint;
  let backend;
  let closed = false;
  function stop() {
    closed = true;
    child?.kill();
    child = undefined;
    endpoint = undefined;
    backend = undefined;
  }
  async function start(useGPU) {
    const port = await availablePort();
    if (closed) return null;
    const url = 'http://127.0.0.1:' + port;
    child = spawn(useGPU ? vulkan : cpu, ['-m', model, '--host', '127.0.0.1', '--port', String(port),
      '-ngl', useGPU ? '99' : '0', ...(useGPU ? ['--device', device] : []),
      '-c', '4096', '-t', '6', '--parallel', '1'], { windowsHide: true, stdio: 'ignore' });
    const started = child;
    let failed = false;
    child.once('error', () => { failed = true; });
    child.once('exit', () => { if (child === started) { child = undefined; endpoint = undefined; backend = undefined; } });
    for (let i = 0; i < 120; i++) {
      if (failed || child !== started) break;
      try {
        if ((await fetch(url + '/health', { signal: AbortSignal.timeout(600), redirect: 'error' })).ok) {
          backend = useGPU ? 'Vulkan' : 'CPU';
          return url;
        }
      } catch {
        // The server does not accept requests during model initialization.
      }
      await delay(350);
    }
    started.kill();
    if (child === started) child = undefined;
    return null;
  }
  return {
    available: ready,
    info: () => ({ status: !ready ? 'unavailable' : endpoint ? 'running' : pending ? 'starting' : 'idle', backend }),
    connect: async () => {
      if (!ready || closed) return null;
      if (endpoint && child) return endpoint;
      pending ??= (async () => (accelerated ? await start(true) : null) ?? await start(false))()
        .then(url => { endpoint = url; return url; }, () => null).finally(() => { pending = undefined; });
      return pending;
    },
    stop,
  };
}
