import { createHmac, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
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

// ---------- senhas (scrypt, sem dependências externas) ----------

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scrypt(senha: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(senha, salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** Formato: scrypt$N$r$p$salt$hash (base64url). */
export async function hashSenha(senha: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(senha, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keylen);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verificarSenha(senha: string, armazenada: string | null | undefined): Promise<boolean> {
  const partes = (armazenada ?? '').split('$');
  if (partes.length !== 6 || partes[0] !== 'scrypt') {
    // gasta o mesmo tempo de uma verificação real para não revelar se o e-mail existe
    await scrypt(senha ?? '', randomBytes(16), SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keylen);
    return false;
  }
  const [, N, r, p, salt, hash] = partes;
  const esperado = Buffer.from(hash, 'base64url');
  const key = await scrypt(senha ?? '', Buffer.from(salt, 'base64url'), +N, +r, +p, esperado.length);
  return key.length === esperado.length && timingSafeEqual(key, esperado);
}

/** Regras mínimas: 10+ caracteres, com letra e número. */
export function validarNovaSenha(senha: unknown): string {
  const s = typeof senha === 'string' ? senha : '';
  if (s.length < 10 || !/[A-Za-zÀ-ÿ]/.test(s) || !/\d/.test(s)) {
    throw new HttpError(400, 'A nova senha precisa ter pelo menos 10 caracteres, com letras e números.');
  }
  if (s.length > 200) throw new HttpError(400, 'Senha muito longa.');
  return s;
}

/** Senha provisória legível (sem caracteres ambíguos), entregue uma única vez ao administrador. */
export function gerarSenhaProvisoria(): string {
  const alfabeto = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
  const digitos = '23456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += alfabeto[randomInt(alfabeto.length)];
  for (let i = 0; i < 4; i++) s += digitos[randomInt(digitos.length)];
  return s.slice(0, 5) + '-' + s.slice(5, 10) + '-' + s.slice(10);
}

// ---------- sessão (cookie assinado) ----------

export interface Sessao {
  uid: number;
  /** versão da sessão do usuário: muda ao trocar/redefinir a senha e derruba sessões antigas */
  v: number;
}

export function createSessionCookie(secure: boolean, s: Sessao): string {
  const exp = Math.floor(Date.now() / 1000) + DURACAO_S;
  const payload = Buffer.from(JSON.stringify({ uid: s.uid, v: s.v, exp })).toString('base64url');
  const token = `${payload}.${sign(payload)}`;
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${DURACAO_S}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie(): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

/** Valida assinatura e validade do cookie. A verificação do usuário no banco é feita em app.ts. */
export function readSession(token: string | undefined): Sessao | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || !safeEqual(sign(payload), sig)) return null;
  try {
    const { uid, v, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    if (typeof exp !== 'number' || exp <= Date.now() / 1000) return null;
    if (!Number.isInteger(uid) || !Number.isInteger(v)) return null;
    return { uid, v };
  } catch {
    return null;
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

/** Valida CNPJ pelos dígitos verificadores e devolve só os números. */
export function normalizarCnpj(v: unknown): string {
  const c = String(v ?? '').replace(/\D/g, '');
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) throw new HttpError(400, 'CNPJ inválido.');
  const dv = (base: string) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = base.split('').reduce((acc, d, i) => acc + Number(d) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(c.slice(0, 12));
  const d2 = dv(c.slice(0, 12) + d1);
  if (c.slice(12) !== `${d1}${d2}`) throw new HttpError(400, 'CNPJ inválido.');
  return c;
}

export function normalizarEmail(v: unknown): string {
  const e = String(v ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 200) throw new HttpError(400, 'E-mail inválido.');
  return e;
}
