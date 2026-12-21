import { spawn } from 'node:child_process';
import { createConnection } from 'node:net';
import { resolve } from 'node:path';

const running = [];
function stop(code = 0) {
  if (process.exitCode !== undefined) return;
  process.exitCode = code;
  for (const child of running) {
    if (child.exitCode !== null || !child.pid) continue;
    if (process.platform === 'win32')
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    else process.kill(-child.pid, 'SIGTERM');
  }
}
function start(cwd, args) {
  const child = spawn(process.execPath, args, {
    stdio: 'inherit',
    cwd,
    detached: process.platform !== 'win32',
  });
  running.push(child);
  child.on('error', (err) => {
    console.error('Could not start', args[0], err.message);
    stop(1);
  });
  child.on('exit', (code) => {
    if (process.exitCode === undefined) console.error(args[0], 'stopped. Check the output above.');
    stop(code ?? 1);
  });
}
function active(port) {
  return new Promise((done) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.end();
      done(true);
    });
    socket.once('error', () => done(false));
  });
}
process.once('SIGINT', () => stop());
process.once('SIGTERM', () => stop());
const [apiActive, webActive] = await Promise.all([active(4000), active(3000)]);
if (!apiActive)
  start(resolve('server'), ['node_modules/tsx/dist/cli.mjs', 'watch', 'src/index.ts']);
else console.log('Port 4000 is already in use. Leaving that process running.');
if (!webActive)
  start(process.cwd(), ['node_modules/next/dist/bin/next', 'dev', '-H', '127.0.0.1', '-p', '3000']);
else console.log('Port 3000 is already in use. Leaving that process running.');

async function ready(port, path, existing) {
  const until = Date.now() + (existing ? 12000 : 45000);
  while (process.exitCode === undefined && Date.now() < until) {
    try {
      const res = await fetch('http://127.0.0.1:' + port + path, {
        signal: AbortSignal.timeout(6000),
        redirect: 'error',
      });
      const body = await res.json();
      if (res.ok && body.status === 'ok' && body.mode === 'postgres') return true;
    } catch {
      // A newly started service may still be compiling or opening its port.
    }
    await new Promise((resolve) => setTimeout(resolve, 600));
  }
  return false;
}
if (!(await ready(4000, '/api/v1/health', apiActive))) {
  console.error('API unavailable on port 4000. Check the API output, PostgreSQL and server/.env.');
  stop(1);
} else if (!(await ready(3000, '/api/health', webActive))) {
  console.error('Frontend on port 3000 could not reach the API. Check the port and .env.local.');
  stop(1);
} else {
  console.log('NestCRM ready · http://localhost:3000');
}
