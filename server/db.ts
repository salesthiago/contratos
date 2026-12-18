import { neon } from '@neondatabase/serverless';
import { hashSenha } from './auth';

/** Abstração mínima de banco: permite usar Neon (produção) ou PGlite (testes locais). */
export interface Db {
  query<T = any>(text: string, params?: unknown[]): Promise<T[]>;
}

let current: Db | null = null;
let schemaReady: Promise<void> | null = null;

export function setDb(db: Db): void {
  current = db;
  schemaReady = null;
}

export function db(): Db {
  if (!current) {
    const url = process.env['DATABASE_URL'] || process.env['POSTGRES_URL'];
    if (!url) {
      throw new HttpError(500, 'DATABASE_URL não configurada. Crie o banco Neon em Storage na Vercel.');
    }
    const sql = neon(url);
    current = {
      query: async (text, params) => (await sql.query(text, params ?? [])) as any[],
    };
  }
  return current;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Cada item é executado separadamente (o driver HTTP do Neon não aceita múltiplos comandos). */
export const SCHEMA: string[] = [
  `create table if not exists empresas (
    id serial primary key,
    cnpj text not null unique,
    razao_social text not null,
    nome_fantasia text,
    ativo boolean not null default true,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists usuarios (
    id serial primary key,
    empresa_id integer not null references empresas(id) on delete cascade,
    nome text not null,
    email text not null,
    senha_hash text not null,
    papel text not null default 'membro',
    super_admin boolean not null default false,
    ativo boolean not null default true,
    deve_trocar_senha boolean not null default false,
    sessao_versao integer not null default 1,
    falhas_login integer not null default 0,
    bloqueado_ate timestamptz,
    ultimo_acesso timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create unique index if not exists ux_usuarios_email on usuarios (lower(email))`,
  `create index if not exists ix_usuarios_empresa on usuarios (empresa_id)`,
  `create table if not exists oportunidades (
    id serial primary key,
    numero_controle_pncp text,
    orgao text not null,
    cnpj_orgao text,
    uf text,
    municipio text,
    modalidade text,
    numero_edital text,
    processo text,
    objeto text,
    valor_estimado numeric(14,2),
    valor_proposta numeric(14,2),
    valor_contratado numeric(14,2),
    data_publicacao timestamptz,
    data_abertura_propostas timestamptz,
    data_fim_propostas timestamptz,
    data_sessao timestamptz,
    me_epp text not null default 'nao_informado',
    link_pncp text,
    link_sistema text,
    plataforma text,
    contato_nome text,
    contato_email text,
    contato_telefone text,
    etapa text not null default 'novo',
    prioridade text not null default 'media',
    aderencia text,
    cnae text,
    motivo_descarte text,
    observacoes text,
    origem text not null default 'manual',
    empresa_id integer references empresas(id) on delete cascade,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  // bancos criados antes da versão multiempresa
  `alter table oportunidades add column if not exists empresa_id integer references empresas(id) on delete cascade`,
  `alter table oportunidades drop constraint if exists oportunidades_numero_controle_pncp_key`,
  `create unique index if not exists ux_oport_empresa_controle on oportunidades (empresa_id, numero_controle_pncp)`,
  `create index if not exists ix_oport_empresa_etapa on oportunidades (empresa_id, etapa)`,
  `create index if not exists ix_oport_etapa on oportunidades (etapa)`,
  `create index if not exists ix_oport_fim on oportunidades (data_fim_propostas)`,
  `create table if not exists interacoes (
    id serial primary key,
    oportunidade_id integer not null references oportunidades(id) on delete cascade,
    tipo text not null default 'nota',
    direcao text not null default 'interno',
    assunto text,
    descricao text,
    data timestamptz not null default now(),
    created_at timestamptz not null default now()
  )`,
  `create index if not exists ix_inter_oport on interacoes (oportunidade_id, data desc)`,
  `create table if not exists acoes (
    id serial primary key,
    oportunidade_id integer not null references oportunidades(id) on delete cascade,
    titulo text not null,
    vencimento timestamptz,
    concluida boolean not null default false,
    concluida_em timestamptz,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists ix_acoes_pend on acoes (concluida, vencimento)`,
  `create table if not exists importacoes (
    id serial primary key,
    origem text not null default 'cron',
    iniciado_em timestamptz not null default now(),
    finalizado_em timestamptz,
    analisados integer not null default 0,
    compativeis integer not null default 0,
    novos integer not null default 0,
    erros text,
    detalhes jsonb
  )`,
  `alter table importacoes add column if not exists empresa_id integer references empresas(id) on delete cascade`,
  `create index if not exists ix_import_empresa on importacoes (empresa_id, id desc)`,
  `create table if not exists configuracoes (
    chave text primary key,
    valor jsonb not null,
    updated_at timestamptz not null default now()
  )`,
];

/**
 * Primeira execução da versão multiempresa: cria a empresa inicial e o super administrador
 * e vincula a ela os dados que já existiam (oportunidades, importações e configuração).
 * Idempotente e seguro com várias instâncias iniciando ao mesmo tempo.
 */
async function bootstrap(): Promise<void> {
  const cnpj = (process.env['BOOTSTRAP_EMPRESA_CNPJ'] ?? '62863599000144').replace(/\D/g, '');
  const razao = process.env['BOOTSTRAP_EMPRESA_NOME'] ?? 'HRL - Soft Builders';
  const [{ qtd }] = await db().query<{ qtd: number }>(`select count(*)::int as qtd from empresas`);
  if (qtd === 0) {
    await db().query(`insert into empresas (cnpj, razao_social) values ($1, $2) on conflict (cnpj) do nothing`, [cnpj, razao]);
  }
  const [primeira] = await db().query<{ id: number }>(`select id from empresas order by id limit 1`);
  const eid = primeira.id;
  await db().query(`update oportunidades set empresa_id = $1 where empresa_id is null`, [eid]);
  await db().query(`update importacoes set empresa_id = $1 where empresa_id is null`, [eid]);
  await db().query(
    `insert into configuracoes (chave, valor) select $1, valor from configuracoes where chave = 'importacao' on conflict (chave) do nothing`,
    [`importacao:${eid}`],
  );
  await db().query(`delete from configuracoes where chave = 'importacao'`);
  await db().query(`alter table oportunidades alter column empresa_id set not null`);

  const [{ usuarios }] = await db().query<{ usuarios: number }>(`select count(*)::int as usuarios from usuarios`);
  const senha = process.env['APP_PASSWORD'];
  if (usuarios === 0 && senha) {
    const email = (process.env['ADMIN_EMAIL'] ?? 'sales.go@gmail.com').trim().toLowerCase();
    await db().query(
      `insert into usuarios (empresa_id, nome, email, senha_hash, papel, super_admin) values ($1, $2, $3, $4, 'admin', true)
       on conflict do nothing`,
      [eid, process.env['ADMIN_NOME'] ?? 'Administrador', email, await hashSenha(senha)],
    );
  }
}

/** Cria as tabelas na primeira requisição de cada instância (idempotente). */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const stmt of SCHEMA) await db().query(stmt);
      await bootstrap();
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}
