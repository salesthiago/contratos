/**
 * Servidor local da API na porta 3000 (o `ng serve` encaminha /api para cá via proxy.conf.json).
 * - Com DATABASE_URL definida, usa o Neon/Postgres real.
 * - Sem DATABASE_URL, usa Postgres em memória (PGlite) — os dados somem ao reiniciar.
 * Uso: npm run dev:api   (em outro terminal: npm start)
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import handler from '../api/index';
import { setDb } from '../server/db';

process.env['APP_PASSWORD'] ??= 'dev';
process.env['ADMIN_EMAIL'] ??= 'admin@local.dev';
process.env['AUTH_SECRET'] ??= 'segredo-local-de-desenvolvimento';

async function main() {
  if (!process.env['DATABASE_URL']) {
    const { PGlite } = await import('@electric-sql/pglite');
    const pg = new PGlite();
    setDb({ query: async (t, p) => (await pg.query(t, p as any[])).rows as any[] });
    console.log('Banco: PGlite em memória (defina DATABASE_URL para usar o Neon).');
  }
  const dist = join(process.cwd(), 'dist/hrl-licitacoes/browser');
  const tipos: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.ico': 'image/x-icon' };

  createServer(async (req, res) => {
    if (req.url?.startsWith('/api/')) {
      // mesma reescrita do vercel.json
      const u = new URL(req.url, 'http://x');
      u.searchParams.set('__path', u.pathname.replace(/^\/api\//, ''));
      req.url = '/api/index?' + u.searchParams.toString();
      return handler(req as any, res);
    }
    // serve o build do Angular (npm run build) para testes sem o ng serve
    const arq = join(dist, (req.url ?? '/').split('?')[0]);
    const alvo = existsSync(arq) && extname(arq) ? arq : join(dist, 'index.html');
    if (!existsSync(alvo)) { res.statusCode = 404; return res.end('Rode npm run build ou use npm start.'); }
    res.setHeader('Content-Type', tipos[extname(alvo)] ?? 'application/octet-stream');
    res.end(readFileSync(alvo));
  }).listen(3000, () => console.log(`API local em http://localhost:3000 (login: ${process.env['ADMIN_EMAIL']} / ${process.env['APP_PASSWORD']})`));
}

main();
