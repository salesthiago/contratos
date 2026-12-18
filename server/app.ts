import { db, ensureSchema, HttpError } from './db';
import {
  clearSessionCookie, COOKIE, createSessionCookie, gerarSenhaProvisoria, hashSenha, isCronAuthorized, normalizarCnpj, normalizarEmail,
  parseCookies, readSession, validarNovaSenha, verificarSenha,
} from './auth';
import { CONFIG_PADRAO, ConfigImportacao, consultarEdital, importarPncp, lerConfig, salvarConfig } from './pncp';

export interface Req {
  method: string;
  path: string; // sem o prefixo /api, ex.: "oportunidades/12"
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: any;
}

/** Usuário autenticado da requisição. Todo dado de negócio é filtrado por `eid`. */
export interface Ctx {
  uid: number;
  eid: number;
  papel: 'admin' | 'membro';
  superAdmin: boolean;
  deveTrocarSenha: boolean;
}

export interface Res {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export const ETAPAS = ['novo', 'analise', 'esclarecimento', 'proposta', 'disputa', 'habilitacao', 'ganha', 'contrato', 'perdida', 'descartada'] as const;
const ETAPA_LABEL: Record<string, string> = {
  novo: 'Novo', analise: 'Em análise', esclarecimento: 'Esclarecimento', proposta: 'Proposta enviada',
  disputa: 'Sessão/disputa', habilitacao: 'Habilitação', ganha: 'Ganha', contrato: 'Contrato assinado',
  perdida: 'Perdida', descartada: 'Descartada',
};

/** Campos editáveis da oportunidade (lista branca contra injeção de colunas). */
const CAMPOS = ['numero_controle_pncp', 'orgao', 'cnpj_orgao', 'uf', 'municipio', 'modalidade', 'numero_edital', 'processo', 'objeto',
  'valor_estimado', 'valor_proposta', 'valor_contratado', 'data_publicacao', 'data_abertura_propostas', 'data_fim_propostas', 'data_sessao',
  'me_epp', 'link_pncp', 'link_sistema', 'plataforma', 'contato_nome', 'contato_email', 'contato_telefone', 'etapa', 'prioridade',
  'aderencia', 'cnae', 'motivo_descarte', 'observacoes', 'origem'] as const;

const TIPOS_INTERACAO = ['nota', 'email', 'esclarecimento', 'proposta', 'documento', 'ligacao', 'sessao', 'resultado', 'sistema'];

function ok(body: unknown, status = 200, headers?: Record<string, string>): Res {
  return { status, body, headers };
}

function limpar(v: unknown): unknown {
  if (v === undefined) return undefined;
  if (typeof v === 'string') {
    const t = v.trim();
    return t === '' ? null : t;
  }
  return v;
}

function pick(body: any, exigirOrgao: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of CAMPOS) {
    const v = limpar(body?.[c]);
    if (v !== undefined) out[c] = v;
  }
  if (out['etapa'] != null && !ETAPAS.includes(out['etapa'] as any)) throw new HttpError(400, 'Etapa inválida.');
  if (exigirOrgao && !out['orgao']) throw new HttpError(400, 'Informe o órgão.');
  return out;
}

function int(v: string | undefined): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Identificador inválido.');
  return n;
}

async function getOportunidade(eid: number, id: number) {
  const [o] = await db().query(`select * from oportunidades where id = $1 and empresa_id = $2`, [id, eid]);
  if (!o) throw new HttpError(404, 'Oportunidade não encontrada.');
  const interacoes = await db().query(`select * from interacoes where oportunidade_id = $1 order by data desc, id desc`, [id]);
  const acoes = await db().query(`select * from acoes where oportunidade_id = $1 order by concluida, vencimento nulls last, id`, [id]);
  return { ...o, interacoes, acoes };
}

/** Garante que a oportunidade pertence à empresa do usuário. */
async function assertOportunidade(eid: number, id: number): Promise<void> {
  const r = await db().query(`select 1 from oportunidades where id = $1 and empresa_id = $2`, [id, eid]);
  if (!r.length) throw new HttpError(404, 'Oportunidade não encontrada.');
}

async function mudarEtapa(eid: number, id: number, etapa: string, motivo: string | null) {
  if (!ETAPAS.includes(etapa as any)) throw new HttpError(400, 'Etapa inválida.');
  const [atual] = await db().query<{ etapa: string }>(`select etapa from oportunidades where id = $1 and empresa_id = $2`, [id, eid]);
  if (!atual) throw new HttpError(404, 'Oportunidade não encontrada.');
  if (atual.etapa === etapa) return;
  await db().query(
    `update oportunidades set etapa = $2, motivo_descarte = case when $2 in ('descartada','perdida') then coalesce($3, motivo_descarte) else motivo_descarte end, updated_at = now() where id = $1`,
    [id, etapa, motivo],
  );
  await db().query(
    `insert into interacoes (oportunidade_id, tipo, direcao, assunto, descricao) values ($1, 'sistema', 'interno', $2, $3)`,
    [id, `Etapa: ${ETAPA_LABEL[atual.etapa] ?? atual.etapa} → ${ETAPA_LABEL[etapa]}`, motivo],
  );
}

export async function handle(req: Req): Promise<Res> {
  try {
    return await route(req);
  } catch (e: any) {
    if (e instanceof HttpError) return ok({ erro: e.message }, e.status);
    console.error(e);
    return ok({ erro: 'Erro interno: ' + (e?.message ?? String(e)) }, 500);
  }
}

const PAPEIS = ['admin', 'membro'] as const;

function exigirAdmin(ctx: Ctx) {
  if (ctx.papel !== 'admin') throw new HttpError(403, 'Apenas administradores da empresa podem fazer isso.');
}

function exigirSuperAdmin(ctx: Ctx) {
  if (!ctx.superAdmin) throw new HttpError(403, 'Apenas o administrador do sistema pode fazer isso.');
}

/** Carrega o usuário da sessão e confere se ele e a empresa continuam ativos. */
async function contexto(req: Req): Promise<Ctx> {
  const s = readSession(parseCookies(req.headers['cookie'])[COOKIE]);
  if (!s) throw new HttpError(401, 'Sessão expirada. Entre novamente.');
  const [u] = await db().query<any>(
    `select u.id, u.empresa_id, u.papel, u.super_admin, u.ativo, u.sessao_versao, u.deve_trocar_senha, e.ativo as empresa_ativa
       from usuarios u join empresas e on e.id = u.empresa_id where u.id = $1`,
    [s.uid],
  );
  if (!u || !u.ativo || !u.empresa_ativa || u.sessao_versao !== s.v) throw new HttpError(401, 'Sessão expirada. Entre novamente.');
  return { uid: u.id, eid: u.empresa_id, papel: u.papel, superAdmin: u.super_admin, deveTrocarSenha: u.deve_trocar_senha };
}

async function dadosSessao(uid: number) {
  const [u] = await db().query<any>(
    `select u.id, u.nome, u.email, u.papel, u.super_admin, u.deve_trocar_senha, u.ultimo_acesso,
            e.id as empresa_id, e.cnpj, e.razao_social, e.nome_fantasia
       from usuarios u join empresas e on e.id = u.empresa_id where u.id = $1`,
    [uid],
  );
  return {
    usuario: { id: u.id, nome: u.nome, email: u.email, papel: u.papel, super_admin: u.super_admin, deve_trocar_senha: u.deve_trocar_senha },
    empresa: { id: u.empresa_id, cnpj: u.cnpj, razao_social: u.razao_social, nome_fantasia: u.nome_fantasia },
  };
}

const COLS_USUARIO = `id, empresa_id, nome, email, papel, super_admin, ativo, deve_trocar_senha, ultimo_acesso, created_at`;

async function contarAdminsAtivos(eid: number, excetoId?: number): Promise<number> {
  const [{ qtd }] = await db().query<{ qtd: number }>(
    `select count(*)::int as qtd from usuarios where empresa_id = $1 and ativo and papel = 'admin' and id <> coalesce($2, -1)`,
    [eid, excetoId ?? null],
  );
  return qtd;
}

async function criarUsuario(eid: number, body: any, papelPadrao: 'admin' | 'membro') {
  const nome = limpar(body?.nome) as string | null;
  if (!nome) throw new HttpError(400, 'Informe o nome.');
  const email = normalizarEmail(body?.email);
  const papel = PAPEIS.includes(body?.papel) ? body.papel : papelPadrao;
  const senha = gerarSenhaProvisoria();
  const rows = await db().query<any>(
    `insert into usuarios (empresa_id, nome, email, senha_hash, papel, deve_trocar_senha) values ($1,$2,$3,$4,$5,true)
     on conflict do nothing returning ${COLS_USUARIO}`,
    [eid, nome, email, await hashSenha(senha), papel],
  );
  if (!rows[0]) throw new HttpError(409, 'Já existe um usuário com esse e-mail.');
  return { usuario: rows[0], senha_provisoria: senha };
}

async function route(req: Req): Promise<Res> {
  const seg = req.path.split('/').filter(Boolean);
  const [r0, r1, r2] = seg;
  const m = req.method.toUpperCase();
  const secure = (req.headers['x-forwarded-proto'] ?? 'https') === 'https';

  // ---------- rotas públicas ----------
  if (r0 === 'auth' && r1 === 'login' && m === 'POST') {
    await ensureSchema();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const senha = String(req.body?.senha ?? '');
    const [u] = await db().query<any>(
      `select u.id, u.senha_hash, u.ativo, u.sessao_versao, u.bloqueado_ate, e.ativo as empresa_ativa
         from usuarios u join empresas e on e.id = u.empresa_id where lower(u.email) = $1`,
      [email],
    );
    if (u?.bloqueado_ate && new Date(u.bloqueado_ate).getTime() > Date.now()) {
      throw new HttpError(429, 'Muitas tentativas incorretas. Aguarde 15 minutos e tente de novo.');
    }
    const okSenha = await verificarSenha(senha, u?.senha_hash);
    if (!u || !okSenha || !u.ativo || !u.empresa_ativa) {
      if (u && !okSenha) {
        await db().query(
          `update usuarios set falhas_login = case when falhas_login + 1 >= 5 then 0 else falhas_login + 1 end,
                  bloqueado_ate = case when falhas_login + 1 >= 5 then now() + interval '15 minutes' else bloqueado_ate end
            where id = $1`,
          [u.id],
        );
      }
      await new Promise((r) => setTimeout(r, 600));
      throw new HttpError(401, 'E-mail ou senha incorretos.');
    }
    await db().query(`update usuarios set falhas_login = 0, bloqueado_ate = null, ultimo_acesso = now() where id = $1`, [u.id]);
    return ok(await dadosSessao(u.id), 200, { 'Set-Cookie': createSessionCookie(secure, { uid: u.id, v: u.sessao_versao }) });
  }
  if (r0 === 'auth' && r1 === 'logout' && m === 'POST') {
    return ok({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
  }
  if (r0 === 'cron' && r1 === 'pncp' && m === 'GET') {
    if (!isCronAuthorized(req.headers['authorization'])) throw new HttpError(401, 'Não autorizado.');
    await ensureSchema();
    return ok({ empresas: await importarPncp('cron') });
  }
  if (r0 === 'health') return ok({ ok: true });

  // ---------- daqui para baixo exige sessão ----------
  await ensureSchema();
  const ctx = await contexto(req);
  const eid = ctx.eid;

  if (r0 === 'auth' && r1 === 'me' && m === 'GET') return ok(await dadosSessao(ctx.uid));

  // ---------- minha conta ----------
  if (r0 === 'conta' && r1 === 'senha' && m === 'POST') {
    const [u] = await db().query<any>(`select senha_hash, sessao_versao from usuarios where id = $1`, [ctx.uid]);
    if (!(await verificarSenha(String(req.body?.atual ?? ''), u.senha_hash))) throw new HttpError(400, 'Senha atual incorreta.');
    const nova = validarNovaSenha(req.body?.nova);
    if (nova === req.body?.atual) throw new HttpError(400, 'A nova senha precisa ser diferente da atual.');
    const [n] = await db().query<{ sessao_versao: number }>(
      `update usuarios set senha_hash = $2, deve_trocar_senha = false, sessao_versao = sessao_versao + 1, updated_at = now()
        where id = $1 returning sessao_versao`,
      [ctx.uid, await hashSenha(nova)],
    );
    return ok(await dadosSessao(ctx.uid), 200, { 'Set-Cookie': createSessionCookie(secure, { uid: ctx.uid, v: n.sessao_versao }) });
  }
  if (r0 === 'conta' && !r1 && m === 'PATCH') {
    const nome = limpar(req.body?.nome) as string | null;
    if (!nome) throw new HttpError(400, 'Informe o nome.');
    await db().query(`update usuarios set nome = $2, updated_at = now() where id = $1`, [ctx.uid, nome]);
    return ok(await dadosSessao(ctx.uid));
  }

  // senha provisória: só libera a troca de senha
  if (ctx.deveTrocarSenha) throw new HttpError(403, 'Troque a senha provisória em Minha conta para continuar.');

  // ---------- usuários da empresa (admin) ----------
  if (r0 === 'usuarios') {
    exigirAdmin(ctx);
    if (!r1 && m === 'GET') {
      return ok(await db().query(`select ${COLS_USUARIO} from usuarios where empresa_id = $1 order by ativo desc, nome`, [eid]));
    }
    if (!r1 && m === 'POST') return ok(await criarUsuario(eid, req.body, 'membro'), 201);

    const id = int(r1);
    const [alvo] = await db().query<any>(`select ${COLS_USUARIO} from usuarios where id = $1 and empresa_id = $2`, [id, eid]);
    if (!alvo) throw new HttpError(404, 'Usuário não encontrado.');

    if (!r2 && m === 'PATCH') {
      const nome = req.body?.nome !== undefined ? (limpar(req.body.nome) as string | null) : alvo.nome;
      if (!nome) throw new HttpError(400, 'Informe o nome.');
      const papel = req.body?.papel !== undefined ? req.body.papel : alvo.papel;
      if (!PAPEIS.includes(papel)) throw new HttpError(400, 'Papel inválido.');
      const ativo = typeof req.body?.ativo === 'boolean' ? req.body.ativo : alvo.ativo;
      const deixaDeSerAdminAtivo = alvo.papel === 'admin' && alvo.ativo && (papel !== 'admin' || !ativo);
      if (deixaDeSerAdminAtivo && (await contarAdminsAtivos(eid, id)) === 0) {
        throw new HttpError(400, 'A empresa precisa ter pelo menos um administrador ativo.');
      }
      if (id === ctx.uid && !ativo) throw new HttpError(400, 'Você não pode desativar o próprio usuário.');
      const [u] = await db().query(
        `update usuarios set nome = $3, papel = $4, ativo = $5,
                sessao_versao = case when $5 = false and ativo then sessao_versao + 1 else sessao_versao end, updated_at = now()
          where id = $1 and empresa_id = $2 returning ${COLS_USUARIO}`,
        [id, eid, nome, papel, ativo],
      );
      return ok(u);
    }
    if (r2 === 'redefinir-senha' && m === 'POST') {
      const senha = gerarSenhaProvisoria();
      await db().query(
        `update usuarios set senha_hash = $3, deve_trocar_senha = true, sessao_versao = sessao_versao + 1,
                falhas_login = 0, bloqueado_ate = null, updated_at = now()
          where id = $1 and empresa_id = $2`,
        [id, eid, await hashSenha(senha)],
      );
      return ok({ senha_provisoria: senha });
    }
  }

  // ---------- empresas (administrador do sistema) ----------
  if (r0 === 'empresas') {
    exigirSuperAdmin(ctx);
    if (!r1 && m === 'GET') {
      return ok(await db().query(
        `select e.*, (select count(*)::int from usuarios u where u.empresa_id = e.id and u.ativo) as usuarios_ativos,
                (select count(*)::int from oportunidades o where o.empresa_id = e.id) as oportunidades
           from empresas e order by e.razao_social`));
    }
    if (!r1 && m === 'POST') {
      const cnpj = normalizarCnpj(req.body?.cnpj);
      const razao = limpar(req.body?.razao_social) as string | null;
      if (!razao) throw new HttpError(400, 'Informe a razão social.');
      if (!limpar(req.body?.admin?.nome)) throw new HttpError(400, 'Informe o nome do administrador da empresa.');
      normalizarEmail(req.body?.admin?.email);
      const [dup] = await db().query(`select 1 from usuarios where lower(email) = $1`, [String(req.body.admin.email).trim().toLowerCase()]);
      if (dup) throw new HttpError(409, 'Já existe um usuário com esse e-mail.');
      const [e] = await db().query<any>(
        `insert into empresas (cnpj, razao_social, nome_fantasia) values ($1,$2,$3) on conflict (cnpj) do nothing returning *`,
        [cnpj, razao, limpar(req.body?.nome_fantasia) ?? null],
      );
      if (!e) throw new HttpError(409, 'Já existe uma empresa com esse CNPJ.');
      // importação começa desligada: a empresa revisa termos/UFs antes de ligar
      await salvarConfig(e.id, { ...CONFIG_PADRAO, ativo: false });
      const admin = await criarUsuario(e.id, { ...req.body.admin, papel: 'admin' }, 'admin');
      return ok({ empresa: e, ...admin }, 201);
    }
    if (r1 && !r2 && m === 'PATCH') {
      const id = int(r1);
      if (id === eid && req.body?.ativo === false) throw new HttpError(400, 'Você não pode desativar a sua própria empresa.');
      const [e] = await db().query<any>(
        `update empresas set razao_social = coalesce($2, razao_social), nome_fantasia = case when $3::boolean then $4 else nome_fantasia end,
                ativo = coalesce($5, ativo), updated_at = now()
          where id = $1 returning *`,
        [id, limpar(req.body?.razao_social) ?? null, req.body?.nome_fantasia !== undefined, limpar(req.body?.nome_fantasia) ?? null,
          typeof req.body?.ativo === 'boolean' ? req.body.ativo : null],
      );
      if (!e) throw new HttpError(404, 'Empresa não encontrada.');
      return ok(e);
    }
  }

  // ---------- painel ----------
  if (r0 === 'dashboard' && m === 'GET') {
    const porEtapa = await db().query(
      `select etapa, count(*)::int as qtd, coalesce(sum(coalesce(valor_proposta, valor_estimado)),0)::float as valor
         from oportunidades where empresa_id = $1 group by etapa`, [eid]);
    const prazos = await db().query(
      `select id, orgao, uf, municipio, modalidade, numero_edital, objeto, etapa, data_fim_propostas, data_sessao, aderencia
         from oportunidades
        where empresa_id = $1 and etapa not in ('ganha','contrato','perdida','descartada')
          and coalesce(data_sessao, data_fim_propostas) between now() - interval '1 day' and now() + interval '10 days'
        order by coalesce(data_sessao, data_fim_propostas) limit 20`, [eid]);
    const acoes = await db().query(
      `select a.*, o.orgao, o.etapa from acoes a join oportunidades o on o.id = a.oportunidade_id
        where o.empresa_id = $1 and not a.concluida order by a.vencimento nulls last, a.id limit 30`, [eid]);
    const triagem = await db().query(`select count(*)::int as qtd from oportunidades where empresa_id = $1 and etapa = 'novo'`, [eid]);
    const [ultima] = await db().query(`select * from importacoes where empresa_id = $1 order by id desc limit 1`, [eid]);
    const recentes = await db().query(
      `select i.*, o.orgao from interacoes i join oportunidades o on o.id = i.oportunidade_id
        where o.empresa_id = $1 order by i.data desc, i.id desc limit 12`, [eid]);
    return ok({ porEtapa, prazos, acoes, triagem: triagem[0]?.qtd ?? 0, ultimaImportacao: ultima ?? null, recentes });
  }

  // ---------- oportunidades ----------
  if (r0 === 'oportunidades' && !r1 && m === 'GET') {
    const params: unknown[] = [eid];
    const where: string[] = ['o.empresa_id = $1'];
    if (req.query['etapa']) {
      params.push(req.query['etapa'].split(','));
      where.push(`etapa = any($${params.length})`);
    } else if (req.query['arquivadas'] !== '1') {
      where.push(`etapa not in ('perdida','descartada')`);
    }
    if (req.query['origem']) {
      params.push(req.query['origem']);
      where.push(`origem = $${params.length}`);
    }
    if (req.query['q']) {
      params.push(`%${req.query['q']}%`);
      where.push(`(orgao ilike $${params.length} or objeto ilike $${params.length} or municipio ilike $${params.length} or numero_edital ilike $${params.length} or processo ilike $${params.length})`);
    }
    const rows = await db().query(
      `select o.*, (select count(*)::int from acoes a where a.oportunidade_id = o.id and not a.concluida) as acoes_pendentes,
              (select min(vencimento) from acoes a where a.oportunidade_id = o.id and not a.concluida) as proxima_acao
         from oportunidades o where ${where.join(' and ')}
        order by coalesce(o.data_sessao, o.data_fim_propostas) nulls last, o.id desc limit 500`, params);
    return ok(rows);
  }

  if (r0 === 'oportunidades' && !r1 && m === 'POST') {
    const dados = { ...pick(req.body, true), empresa_id: eid };
    const cols = Object.keys(dados);
    const [o] = await db().query<{ id: number }>(
      `insert into oportunidades (${cols.join(',')}) values (${cols.map((_, i) => '$' + (i + 1)).join(',')}) returning id`,
      cols.map((c) => (dados as Record<string, unknown>)[c]),
    ).catch((e) => {
      if (String(e?.message).includes('duplicate')) throw new HttpError(409, 'Já existe uma oportunidade com esse número de controle PNCP.');
      throw e;
    });
    await db().query(`insert into interacoes (oportunidade_id, tipo, direcao, assunto) values ($1, 'sistema', 'interno', 'Oportunidade cadastrada')`, [o.id]);
    return ok(await getOportunidade(eid, o.id), 201);
  }

  if (r0 === 'oportunidades' && r1 && !r2) {
    const id = int(r1);
    if (m === 'GET') return ok(await getOportunidade(eid, id));
    if (m === 'PATCH') {
      await assertOportunidade(eid, id);
      const dados = pick(req.body, false);
      if (dados['etapa']) {
        await mudarEtapa(eid, id, String(dados['etapa']), (dados['motivo_descarte'] as string) ?? null);
        delete dados['etapa'];
      }
      const cols = Object.keys(dados);
      if (cols.length) {
        await db().query(
          `update oportunidades set ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')}, updated_at = now() where id = $1 and empresa_id = $2`,
          [id, eid, ...cols.map((c) => dados[c])],
        ).catch((e) => {
          if (String(e?.message).includes('duplicate')) throw new HttpError(409, 'Já existe uma oportunidade com esse número de controle PNCP.');
          throw e;
        });
      }
      return ok(await getOportunidade(eid, id));
    }
    if (m === 'DELETE') {
      const r = await db().query(`delete from oportunidades where id = $1 and empresa_id = $2 returning id`, [id, eid]);
      if (!r.length) throw new HttpError(404, 'Oportunidade não encontrada.');
      return ok({ ok: true });
    }
  }

  if (r0 === 'oportunidades' && r1 && r2 === 'etapa' && m === 'POST') {
    const id = int(r1);
    await mudarEtapa(eid, id, String(req.body?.etapa ?? ''), limpar(req.body?.motivo) as string | null);
    return ok(await getOportunidade(eid, id));
  }

  if (r0 === 'oportunidades' && r1 && r2 === 'interacoes' && m === 'POST') {
    const id = int(r1);
    await assertOportunidade(eid, id);
    const tipo = TIPOS_INTERACAO.includes(req.body?.tipo) ? req.body.tipo : 'nota';
    const direcao = ['enviado', 'recebido', 'interno'].includes(req.body?.direcao) ? req.body.direcao : 'interno';
    if (!limpar(req.body?.assunto) && !limpar(req.body?.descricao)) throw new HttpError(400, 'Informe o assunto ou a descrição.');
    await db().query(
      `insert into interacoes (oportunidade_id, tipo, direcao, assunto, descricao, data) values ($1,$2,$3,$4,$5, coalesce($6::timestamptz, now()))`,
      [id, tipo, direcao, limpar(req.body?.assunto), limpar(req.body?.descricao), limpar(req.body?.data)],
    );
    await db().query(`update oportunidades set updated_at = now() where id = $1`, [id]);
    return ok(await getOportunidade(eid, id), 201);
  }

  if (r0 === 'interacoes' && r1 && m === 'DELETE') {
    const r = await db().query(
      `delete from interacoes i using oportunidades o where i.id = $1 and o.id = i.oportunidade_id and o.empresa_id = $2 returning i.id`,
      [int(r1), eid]);
    if (!r.length) throw new HttpError(404, 'Registro não encontrado.');
    return ok({ ok: true });
  }

  // ---------- ações / tarefas ----------
  if (r0 === 'oportunidades' && r1 && r2 === 'acoes' && m === 'POST') {
    const id = int(r1);
    await assertOportunidade(eid, id);
    const titulo = limpar(req.body?.titulo);
    if (!titulo) throw new HttpError(400, 'Informe a ação.');
    await db().query(`insert into acoes (oportunidade_id, titulo, vencimento) values ($1,$2,$3)`, [id, titulo, limpar(req.body?.vencimento) ?? null]);
    return ok(await getOportunidade(eid, id), 201);
  }

  if (r0 === 'acoes' && !r1 && m === 'GET') {
    return ok(await db().query(
      `select a.*, o.orgao, o.etapa from acoes a join oportunidades o on o.id = a.oportunidade_id
        where o.empresa_id = $2 and ($1::boolean or not a.concluida) order by a.concluida, a.vencimento nulls last, a.id limit 300`,
      [req.query['todas'] === '1', eid]));
  }

  if (r0 === 'acoes' && r1 && m === 'PATCH') {
    const id = int(r1);
    const sets: string[] = [];
    const params: unknown[] = [id, eid];
    if (typeof req.body?.concluida === 'boolean') {
      params.push(req.body.concluida);
      sets.push(`concluida = $${params.length}, concluida_em = case when $${params.length} then now() else null end`);
    }
    if (req.body?.titulo !== undefined) { params.push(limpar(req.body.titulo)); sets.push(`titulo = coalesce($${params.length}, titulo)`); }
    if (req.body?.vencimento !== undefined) { params.push(limpar(req.body.vencimento)); sets.push(`vencimento = $${params.length}`); }
    if (!sets.length) throw new HttpError(400, 'Nada para alterar.');
    const [a] = await db().query(
      `update acoes a set ${sets.join(', ')} from oportunidades o
        where a.id = $1 and o.id = a.oportunidade_id and o.empresa_id = $2 returning a.*`, params);
    if (!a) throw new HttpError(404, 'Ação não encontrada.');
    return ok(a);
  }

  if (r0 === 'acoes' && r1 && m === 'DELETE') {
    const r = await db().query(
      `delete from acoes a using oportunidades o where a.id = $1 and o.id = a.oportunidade_id and o.empresa_id = $2 returning a.id`,
      [int(r1), eid]);
    if (!r.length) throw new HttpError(404, 'Ação não encontrada.');
    return ok({ ok: true });
  }

  // ---------- PNCP ----------
  if (r0 === 'pncp' && r1 === 'consultar' && m === 'GET') {
    try {
      const dados = await consultarEdital(req.query['ref'] ?? '');
      const [existente] = await db().query<{ id: number }>(
        `select id from oportunidades where empresa_id = $1 and numero_controle_pncp = $2`, [eid, dados.numero_controle_pncp]);
      return ok({ ...dados, existente_id: existente?.id ?? null });
    } catch (e: any) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(422, e?.message ?? 'Falha ao consultar o PNCP.');
    }
  }

  if (r0 === 'pncp' && r1 === 'importar' && m === 'POST') {
    const [r] = await importarPncp('manual', undefined, eid);
    return ok(r);
  }

  if (r0 === 'importacoes' && m === 'GET') {
    return ok(await db().query(`select * from importacoes where empresa_id = $1 order by id desc limit 30`, [eid]));
  }

  if (r0 === 'configuracoes' && r1 === 'importacao') {
    if (m === 'GET') return ok({ config: await lerConfig(eid), padrao: CONFIG_PADRAO });
    if (m === 'PUT') {
      exigirAdmin(ctx);
      const c = req.body as ConfigImportacao;
      if (!c || !Array.isArray(c.fontes) || !Array.isArray(c.termos) || !Array.isArray(c.exclusoes)) {
        throw new HttpError(400, 'Configuração inválida.');
      }
      const limpa: ConfigImportacao = {
        ativo: !!c.ativo,
        fontes: c.fontes.filter((f) => [6, 8].includes(Number(f.modalidade))).map((f) => ({
          modalidade: Number(f.modalidade),
          uf: f.uf ? String(f.uf).toUpperCase().slice(0, 2) : null,
          maxPaginas: Math.min(Math.max(Number(f.maxPaginas) || 1, 1), 20),
        })),
        termos: c.termos.filter((t) => t?.termo?.trim()).map((t) => ({ termo: t.termo.trim(), cnae: String(t.cnae ?? '').trim() })),
        exclusoes: c.exclusoes.map((e) => String(e).trim()).filter(Boolean),
        valorMaximo: Number(c.valorMaximo) || CONFIG_PADRAO.valorMaximo,
        diasHorizonte: Math.min(Math.max(Number(c.diasHorizonte) || 30, 1), 90),
      };
      await salvarConfig(eid, limpa);
      return ok({ config: limpa, padrao: CONFIG_PADRAO });
    }
  }

  throw new HttpError(404, `Rota não encontrada: ${m} /api/${req.path}`);
}
