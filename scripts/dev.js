const { spawn } = require('node:child_process');

function startProcess(name, args) {
  const isWin = process.platform === 'win32';
  const child = isWin
    ? spawn('cmd.exe', ['/c', 'npm', ...args], { stdio: 'inherit' })
    : spawn('npm', args, { stdio: 'inherit' });

  child.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[${name}] exited with code ${code}`);
    }
  });

  return child;
}

const backend = startProcess('backend', ['--prefix', 'backend', 'run', 'dev']);
const frontend = startProcess('frontend', ['--prefix', 'frontend', 'run', 'dev']);

function shutdown() {
  backend.kill();
  frontend.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
