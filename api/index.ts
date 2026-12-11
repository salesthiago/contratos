import type { IncomingMessage, ServerResponse } from 'node:http';
import { handle } from '../server/app';

/**
 * Função única da API. O vercel.json reescreve /api/<rota> para /api/index?__path=<rota>,
 * mantendo o projeto dentro do limite de funções do plano Hobby.
 */
export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const query: Record<string, string> = {};
  url.searchParams.forEach((v, k) => (query[k] = v));
  const path = query['__path'] ?? url.pathname.replace(/^\/api\/?/, '');
  delete query['__path'];

  let body: unknown = req.body;
  if (body === undefined && req.method && !['GET', 'HEAD'].includes(req.method)) {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString('utf8');
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      body = {};
    }
  }
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }

  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(', ') : v;

  const out = await handle({ method: req.method ?? 'GET', path, query, headers, body });
  res.statusCode = out.status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(out.headers ?? {})) res.setHeader(k, v);
  res.end(out.body === undefined ? '' : JSON.stringify(out.body));
}

export const config = { maxDuration: 60 };
