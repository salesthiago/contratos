import { db, ensureSchema, HttpError } from './db';
import { checkPassword, clearSessionCookie, COOKIE, createSessionCookie, isCronAuthorized, isValidSession, parseCookies } from './auth';
import { CONFIG_PADRAO, ConfigImportacao, consultarEdital, importarPncp, lerConfig } from './pncp';

export interface Req {
  method: string;
  path: string; // sem o prefixo /api, ex.: "oportunidades/12"
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: any;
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

async function getOportunidade(id: number) {
  const [o] = await db().query(`select * from oportunidades where id = $1`, [id]);
  if (!o) throw new HttpError(404, 'Oportunidade não encontrada.');
  const interacoes = await db().query(`select * from interacoes where oportunidade_id = $1 order by data desc, id desc`, [id]);
  const acoes = await db().query(`select * from acoes where oportunidade_id = $1 order by concluida, vencimento nulls last, id`, [id]);
  return { ...o, interacoes, acoes };
}

async function mudarEtapa(id: number, etapa: string, motivo: string | null) {
  if (!ETAPAS.includes(etapa as any)) throw new HttpError(400, 'Etapa inválida.');
  const [atual] = await db().query<{ etapa: string }>(`select etapa from oportunidades where id = $1`, [id]);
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

async function route(req: Req): Promise<Res> {
  const seg = req.path.split('/').filter(Boolean);
  const [r0, r1, r2] = seg;
  const m = req.method.toUpperCase();
  const secure = (req.headers['x-forwarded-proto'] ?? 'https') === 'https';

  // ---------- rotas públicas ----------
  if (r0 === 'auth' && r1 === 'login' && m === 'POST') {
    if (!checkPassword(String(req.body?.senha ?? ''))) {
      await new Promise((r) => setTimeout(r, 600));
      throw new HttpError(401, 'Senha incorreta.');
    }
    return ok({ ok: true }, 200, { 'Set-Cookie': createSessionCookie(secure) });
  }
  if (r0 === 'auth' && r1 === 'logout' && m === 'POST') {
    return ok({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
  }
  if (r0 === 'cron' && r1 === 'pncp' && m === 'GET') {
    if (!isCronAuthorized(req.headers['authorization'])) throw new HttpError(401, 'Não autorizado.');
    await ensureSchema();
    return ok(await importarPncp('cron'));
  }
  if (r0 === 'health') return ok({ ok: true });

  // ---------- daqui para baixo exige sessão ----------
  const cookies = parseCookies(req.headers['cookie']);
  if (!isValidSession(cookies[COOKIE])) throw new HttpError(401, 'Sessão expirada. Entre novamente.');
  if (r0 === 'auth' && r1 === 'me') return ok({ ok: true });

  await ensureSchema();

  // ---------- painel ----------
  if (r0 === 'dashboard' && m === 'GET') {
    const porEtapa = await db().query(`select etapa, count(*)::int as qtd, coalesce(sum(coalesce(valor_proposta, valor_estimado)),0)::float as valor from oportunidades group by etapa`);
    const prazos = await db().query(
      `select id, orgao, uf, municipio, modalidade, numero_edital, objeto, etapa, data_fim_propostas, data_sessao, aderencia
         from oportunidades
        where etapa not in ('ganha','contrato','perdida','descartada')
          and coalesce(data_sessao, data_fim_propostas) between now() - interval '1 day' and now() + interval '10 days'
        order by coalesce(data_sessao, data_fim_propostas) limit 20`);
    const acoes = await db().query(
      `select a.*, o.orgao, o.etapa from acoes a join oportunidades o on o.id = a.oportunidade_id
        where not a.concluida order by a.vencimento nulls last, a.id limit 30`);
    const triagem = await db().query(`select count(*)::int as qtd from oportunidades where etapa = 'novo'`);
    const [ultima] = await db().query(`select * from importacoes order by id desc limit 1`);
    const recentes = await db().query(
      `select i.*, o.orgao from interacoes i join oportunidades o on o.id = i.oportunidade_id order by i.data desc, i.id desc limit 12`);
    return ok({ porEtapa, prazos, acoes, triagem: triagem[0]?.qtd ?? 0, ultimaImportacao: ultima ?? null, recentes });
  }

  // ---------- oportunidades ----------
  if (r0 === 'oportunidades' && !r1 && m === 'GET') {
    const where: string[] = [];
    const params: unknown[] = [];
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
         from oportunidades o ${where.length ? 'where ' + where.join(' and ') : ''}
        order by coalesce(o.data_sessao, o.data_fim_propostas) nulls last, o.id desc limit 500`, params);
    return ok(rows);
  }

  if (r0 === 'oportunidades' && !r1 && m === 'POST') {
    const dados = pick(req.body, true);
    const cols = Object.keys(dados);
    const [o] = await db().query<{ id: number }>(
      `insert into oportunidades (${cols.join(',')}) values (${cols.map((_, i) => '$' + (i + 1)).join(',')}) returning id`,
      cols.map((c) => dados[c]),
    ).catch((e) => {
      if (String(e?.message).includes('duplicate')) throw new HttpError(409, 'Já existe uma oportunidade com esse número de controle PNCP.');
      throw e;
    });
    await db().query(`insert into interacoes (oportunidade_id, tipo, direcao, assunto) values ($1, 'sistema', 'interno', 'Oportunidade cadastrada')`, [o.id]);
    return ok(await getOportunidade(o.id), 201);
  }

  if (r0 === 'oportunidades' && r1 && !r2) {
    const id = int(r1);
    if (m === 'GET') return ok(await getOportunidade(id));
    if (m === 'PATCH') {
      const dados = pick(req.body, false);
      if (dados['etapa']) {
        await mudarEtapa(id, String(dados['etapa']), (dados['motivo_descarte'] as string) ?? null);
        delete dados['etapa'];
      }
      const cols = Object.keys(dados);
      if (cols.length) {
        await db().query(
          `update oportunidades set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_at = now() where id = $1`,
          [id, ...cols.map((c) => dados[c])],
        );
      }
      return ok(await getOportunidade(id));
    }
    if (m === 'DELETE') {
      await db().query(`delete from oportunidades where id = $1`, [id]);
      return ok({ ok: true });
    }
  }

  if (r0 === 'oportunidades' && r1 && r2 === 'etapa' && m === 'POST') {
    const id = int(r1);
    await mudarEtapa(id, String(req.body?.etapa ?? ''), limpar(req.body?.motivo) as string | null);
    return ok(await getOportunidade(id));
  }

  if (r0 === 'oportunidades' && r1 && r2 === 'interacoes' && m === 'POST') {
    const id = int(r1);
    const tipo = TIPOS_INTERACAO.includes(req.body?.tipo) ? req.body.tipo : 'nota';
    const direcao = ['enviado', 'recebido', 'interno'].includes(req.body?.direcao) ? req.body.direcao : 'interno';
    if (!limpar(req.body?.assunto) && !limpar(req.body?.descricao)) throw new HttpError(400, 'Informe o assunto ou a descrição.');
    await db().query(
      `insert into interacoes (oportunidade_id, tipo, direcao, assunto, descricao, data) values ($1,$2,$3,$4,$5, coalesce($6::timestamptz, now()))`,
      [id, tipo, direcao, limpar(req.body?.assunto), limpar(req.body?.descricao), limpar(req.body?.data)],
    );
    await db().query(`update oportunidades set updated_at = now() where id = $1`, [id]);
    return ok(await getOportunidade(id), 201);
  }

  if (r0 === 'interacoes' && r1 && m === 'DELETE') {
    await db().query(`delete from interacoes where id = $1`, [int(r1)]);
    return ok({ ok: true });
  }

  // ---------- ações / tarefas ----------
  if (r0 === 'oportunidades' && r1 && r2 === 'acoes' && m === 'POST') {
    const id = int(r1);
    const titulo = limpar(req.body?.titulo);
    if (!titulo) throw new HttpError(400, 'Informe a ação.');
    await db().query(`insert into acoes (oportunidade_id, titulo, vencimento) values ($1,$2,$3)`, [id, titulo, limpar(req.body?.vencimento) ?? null]);
    return ok(await getOportunidade(id), 201);
  }

  if (r0 === 'acoes' && !r1 && m === 'GET') {
    return ok(await db().query(
      `select a.*, o.orgao, o.etapa from acoes a join oportunidades o on o.id = a.oportunidade_id
        where ($1::boolean or not a.concluida) order by a.concluida, a.vencimento nulls last, a.id limit 300`,
      [req.query['todas'] === '1']));
  }

  if (r0 === 'acoes' && r1 && m === 'PATCH') {
    const id = int(r1);
    const sets: string[] = [];
    const params: unknown[] = [id];
    if (typeof req.body?.concluida === 'boolean') {
      params.push(req.body.concluida);
      sets.push(`concluida = $${params.length}, concluida_em = case when $${params.length} then now() else null end`);
    }
    if (req.body?.titulo !== undefined) { params.push(limpar(req.body.titulo)); sets.push(`titulo = coalesce($${params.length}, titulo)`); }
    if (req.body?.vencimento !== undefined) { params.push(limpar(req.body.vencimento)); sets.push(`vencimento = $${params.length}`); }
    if (!sets.length) throw new HttpError(400, 'Nada para alterar.');
    const [a] = await db().query(`update acoes set ${sets.join(', ')} where id = $1 returning *`, params);
    if (!a) throw new HttpError(404, 'Ação não encontrada.');
    return ok(a);
  }

  if (r0 === 'acoes' && r1 && m === 'DELETE') {
    await db().query(`delete from acoes where id = $1`, [int(r1)]);
    return ok({ ok: true });
  }

  // ---------- PNCP ----------
  if (r0 === 'pncp' && r1 === 'consultar' && m === 'GET') {
    try {
      const dados = await consultarEdital(req.query['ref'] ?? '');
      const [existente] = await db().query<{ id: number }>(`select id from oportunidades where numero_controle_pncp = $1`, [dados.numero_controle_pncp]);
      return ok({ ...dados, existente_id: existente?.id ?? null });
    } catch (e: any) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(422, e?.message ?? 'Falha ao consultar o PNCP.');
    }
  }

  if (r0 === 'pncp' && r1 === 'importar' && m === 'POST') {
    return ok(await importarPncp('manual'));
  }

  if (r0 === 'importacoes' && m === 'GET') {
    return ok(await db().query(`select * from importacoes order by id desc limit 30`));
  }

  if (r0 === 'configuracoes' && r1 === 'importacao') {
    if (m === 'GET') return ok({ config: await lerConfig(), padrao: CONFIG_PADRAO });
    if (m === 'PUT') {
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
      await db().query(
        `insert into configuracoes (chave, valor) values ('importacao', $1) on conflict (chave) do update set valor = excluded.valor, updated_at = now()`,
        [JSON.stringify(limpa)],
      );
      return ok({ config: limpa, padrao: CONFIG_PADRAO });
    }
  }

  throw new HttpError(404, `Rota não encontrada: ${m} /api/${req.path}`);
}
