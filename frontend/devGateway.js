import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import { resolve } from 'node:path';

/*
 * Development: `npm run dev` also starts the API gateway, so the API Monitor records what you do.
 *   browser -> Vite (5173) -> gateway (5042) -> API (5041)
 * Not built, or API_URL set: Vite talks to the API directly, as before (nothing is recorded).
 */
const API = 'http://localhost:5041';
const PORT = 5042;
const dir = resolve(import.meta.dirname, '../backend/SchoolErp.Gateway');
const exe = resolve(dir, 'bin/Debug/net10.0/SchoolErp.Gateway.exe');
const use = !process.env.API_URL && existsSync(exe);

export const apiTarget = process.env.API_URL || (use ? `http://localhost:${PORT}` : API);

const listening = () => new Promise((done) => {
  const s = net.connect({ port: PORT, host: 'localhost' });
  s.once('connect', () => { s.destroy(); done(true); });
  s.once('error', () => done(false));
});

export function devGateway() {
  return {
    name: 'school-erp-gateway',
    apply: 'serve',
    async configureServer(server) {
      const log = server.config.logger;
      if (!use) {
        if (!process.env.API_URL) log.warn('Gateway not built: requests are not recorded. Run: dotnet build backend/SchoolErp.Gateway');
        return;
      }
      if (await listening()) { log.info(`Gateway already running on ${PORT}`); return; }
      const start = () => {
        const p = spawn(exe, ['--urls', `http://localhost:${PORT}`], {
          cwd: dir, windowsHide: true, stdio: 'ignore',
          env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', Gateway__ApiAddress: API },
        });
        const stop = () => p.kill();
        process.once('exit', stop);
        p.once('error', (e) => log.error(`Gateway did not start: ${e.message}`));
        p.once('exit', async (code) => {
          process.off('exit', stop);
          if (!(await listening())) { log.warn(`Gateway stopped (${code}); starting it again in 3 seconds`); setTimeout(start, 3000).unref(); }
        });
      };
      start();
      log.info(`Gateway: http://localhost:${PORT} -> ${API}`);
    },
  };
}
