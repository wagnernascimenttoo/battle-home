// Sobe o servidor de jogo (8080) e o Vite com HTTPS (5173) juntos.
import { spawn } from 'node:child_process';
const procs = [
  spawn(process.execPath, ['server/server.js'], { stdio: 'inherit' }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' }),
];
const stop = () => { for (const p of procs) p.kill(); process.exit(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', stop);
