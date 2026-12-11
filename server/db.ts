import { neon } from '@neondatabase/serverless';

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
  `create table if not exists oportunidades (
    id serial primary key,
    numero_controle_pncp text unique,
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
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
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
  `create table if not exists configuracoes (
    chave text primary key,
    valor jsonb not null,
    updated_at timestamptz not null default now()
  )`,
];

/** Cria as tabelas na primeira requisição de cada instância (idempotente). */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      for (const stmt of SCHEMA) await db().query(stmt);
    })().catch((e) => {
      schemaReady = null;
      throw e;
    });
  }
  return schemaReady;
}
