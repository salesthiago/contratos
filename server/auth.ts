import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from './db';

export const COOKIE = 'hrl_session';
const DURACAO_S = 60 * 60 * 24 * 30; // 30 dias

function secret(): string {
  const s = process.env['AUTH_SECRET'];
  if (!s || s.length < 16) throw new HttpError(500, 'AUTH_SECRET não configurado (mínimo 16 caracteres).');
  return s;
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function checkPassword(informada: string): boolean {
  const correta = process.env['APP_PASSWORD'];
  if (!correta) throw new HttpError(500, 'APP_PASSWORD não configurada.');
  // compara HMACs para não vazar o tamanho da senha
  return safeEqual(sign('pw:' + (informada ?? '')), sign('pw:' + correta));
}

export function createSessionCookie(secure: boolean): string {
  const exp = Math.floor(Date.now() / 1000) + DURACAO_S;
  const payload = Buffer.from(JSON.stringify({ exp })).toString('base64url');
  const token = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DURACAO_S}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function isValidSession(token: string | undefined): boolean {
  if (!token) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return typeof exp === 'number' && exp > Date.now() / 1000;
  } catch {
    return false;
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Cron da Vercel envia "Authorization: Bearer <CRON_SECRET>". */
export function isCronAuthorized(authHeader: string | undefined): boolean {
  const s = process.env['CRON_SECRET'];
  return !!s && !!authHeader && safeEqual(authHeader, `Bearer ${s}`);
}
