import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Dev-only middleware for the Backquote/F9 Cozy-Feel Triage Loop:
 * writes screenshots to `qa-dumps/img_<timestamp>.png` and appends JSONL entries to `qa-dumps/session.jsonl`.
 * Completely excluded from production `vite build`.
 */
function qaDumpDevPlugin(): Plugin {
  return {
    name: 'smush-qa-dump-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__qa_dump', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }
        let body = '';
        req.on('data', (chunk) => {
          body += chunk.toString();
          if (body.length > 25 * 1024 * 1024) {
            res.statusCode = 413;
            res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
            req.destroy();
          }
        });
        req.on('end', () => {
          try {
            const payload = JSON.parse(body) as {
              timestamp?: string;
              pngDataUrl?: string;
              entry: Record<string, unknown>;
            };
            const dumpsDir = path.resolve(process.cwd(), 'qa-dumps');
            fs.mkdirSync(dumpsDir, { recursive: true });
            const ts = (payload.timestamp || new Date().toISOString()).replace(/[:.]/g, '-');
            const imgName = `img_${ts}.png`;
            const imgAbsPath = path.join(dumpsDir, imgName);
            const imgRelPath = `qa-dumps/${imgName}`;

            if (typeof payload.pngDataUrl === 'string' && payload.pngDataUrl.startsWith('data:image/png;base64,')) {
              const b64 = payload.pngDataUrl.slice('data:image/png;base64,'.length);
              fs.writeFileSync(imgAbsPath, Buffer.from(b64, 'base64'));
            }

            const record = {
              timestamp: payload.timestamp || new Date().toISOString(),
              screenshot: imgRelPath,
              ...payload.entry
            };
            const logPath = path.join(dumpsDir, 'session.jsonl');
            fs.appendFileSync(logPath, `${JSON.stringify(record)}\n`, 'utf8');

            const lineCount = fs.readFileSync(logPath, 'utf8').trim().split('\n').filter(Boolean).length;
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: true, screenshot: imgRelPath, count: lineCount }));
          } catch (err) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: String(err) }));
          }
        });
      });
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [qaDumpDevPlugin()],
  server: {
    port: 5173,
    strictPort: false
  },
  build: {
    target: 'es2022',
    sourcemap: false
  }
});
