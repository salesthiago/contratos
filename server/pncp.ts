import { db } from './db';

const CONSULTA = 'https://pncp.gov.br/api/consulta';
const PNCP = 'https://pncp.gov.br/api/pncp';

export interface Fonte {
  /** 6 = Pregão eletrônico, 8 = Dispensa (tabela de domínio do PNCP) */
  modalidade: number;
  /** UF do órgão; null = Brasil todo */
  uf: string | null;
  maxPaginas: number;
}

export interface Termo {
  termo: string;
  cnae: string;
}

export interface ConfigImportacao {
  ativo: boolean;
  fontes: Fonte[];
  termos: Termo[];
  exclusoes: string[];
  valorMaximo: number;
  diasHorizonte: number;
}

export const CONFIG_PADRAO: ConfigImportacao = {
  ativo: true,
  fontes: [
    { modalidade: 8, uf: 'GO', maxPaginas: 5 },
    { modalidade: 6, uf: 'GO', maxPaginas: 5 },
    { modalidade: 8, uf: null, maxPaginas: 8 },
  ],
  termos: [
    ...['desenvolvimento de sistema', 'desenvolvimento de software', 'fabrica de software', 'sistema web',
      'aplicativo', 'manutencao de sistema', 'sustentacao de sistema', 'manutencao evolutiva',
      'integracao de sistema', 'implantacao de sistema'].map((t) => ({ termo: t, cnae: '62.01-5-01' })),
    ...['site', 'sitio eletronico', 'portal institucional', 'portal da transparencia', 'portal oficial',
      'pagina na internet', 'pagina eletronica', 'web design'].map((t) => ({ termo: t, cnae: '62.01-5-02' })),
    ...['licenca de uso', 'cessao de direito de uso', 'locacao de software', 'locacao de sistema',
      'sistema de gestao', 'software de gestao', 'erp'].map((t) => ({ termo: t, cnae: '62.02-3-00' })),
    ...['consultoria em tecnologia', 'consultoria em ti', 'consultoria de ti', 'consultoria em informatica',
      'consultoria tecnica em tecnologia'].map((t) => ({ termo: t, cnae: '62.04-0-00' })),
    ...['suporte tecnico de sistema', 'suporte tecnico ao sistema', 'manutencao de software', 'manutencao do portal',
      'manutencao do site', 'manutencao de site'].map((t) => ({ termo: t, cnae: '62.09-1-00' })),
    ...['hospedagem de site', 'hospedagem de sistema', 'hospedagem do portal', 'hospedagem de portal',
      'computacao em nuvem', 'software como servico', 'saas', 'e-mail institucional', 'email institucional',
      'correio eletronico', 'tratamento de dados', 'digitalizacao de documentos'].map((t) => ({ termo: t, cnae: '63.11-9-00' })),
  ],
  exclusoes: ['impressora', 'outsourcing de impressao', 'toner', 'computadores', 'notebook', 'link de internet',
    'link dedicado', 'fibra optica', 'cabeamento', 'cftv', 'camera', 'certificado digital', 'material de expediente',
    'hotel', 'hospedagem e alimentacao', 'gêneros alimenticios', 'combustivel', 'veiculo'],
  valorMaximo: 500000,
  diasHorizonte: 30,
};

export interface DadosEdital {
  numero_controle_pncp: string;
  orgao: string;
  cnpj_orgao: string;
  uf: string | null;
  municipio: string | null;
  modalidade: string | null;
  numero_edital: string | null;
  processo: string | null;
  objeto: string | null;
  valor_estimado: number | null;
  data_publicacao: string | null;
  data_abertura_propostas: string | null;
  data_fim_propostas: string | null;
  me_epp: string;
  link_pncp: string;
  link_sistema: string | null;
  plataforma: string | null;
  situacao: string | null;
  modalidade_id: number | null;
}

export interface Ref {
  cnpj: string;
  ano: number;
  sequencial: number;
}

/** Aceita link do PNCP (…/app/editais/CNPJ/ANO/SEQ), número de controle (CNPJ-1-SEQ/ANO) ou "CNPJ/ANO/SEQ". */
export function parseRef(input: string): Ref | null {
  const s = (input ?? '').trim();
  let m = s.match(/editais\/(\d{14})\/(\d{4})\/(\d+)/);
  if (m) return { cnpj: m[1], ano: +m[2], sequencial: +m[3] };
  m = s.replace(/[.\s]/g, '').match(/(\d{14})-1-(\d+)\/(\d{4})/);
  if (m) return { cnpj: m[1], ano: +m[3], sequencial: +m[2] };
  m = s.match(/^(\d{14})\/(\d{4})\/(\d+)$/);
  if (m) return { cnpj: m[1], ano: +m[2], sequencial: +m[3] };
  return null;
}

export function numeroControle(r: Ref): string {
  return `${r.cnpj}-1-${String(r.sequencial).padStart(6, '0')}/${r.ano}`;
}

export function linkPncp(r: Ref): string {
  return `https://pncp.gov.br/app/editais/${r.cnpj}/${r.ano}/${r.sequencial}`;
}

async function getJson(url: string, timeoutMs = 15000): Promise<any | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: ctrl.signal });
    if (res.status === 204 || res.status === 404) return null;
    if (!res.ok) throw new Error(`PNCP respondeu ${res.status} em ${url}`);
    const txt = await res.text();
    return txt ? JSON.parse(txt) : null;
  } finally {
    clearTimeout(t);
  }
}

/** O PNCP devolve datas sem fuso (horário de Brasília). */
function dataBR(v: unknown): string | null {
  if (!v || typeof v !== 'string') return null;
  return /([zZ]|[+-]\d{2}:?\d{2})$/.test(v) ? v : `${v}-03:00`;
}

export function normalizar(txt: string): string {
  return ' ' + (txt ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9@]+/g, ' ').trim() + ' ';
}

function contem(textoNorm: string, termo: string): boolean {
  // casa no início de palavra: "sistema" casa "sistemas"; "site" não casa "requisite"
  return textoNorm.includes(' ' + normalizar(termo).trim());
}

export function classificarObjeto(objeto: string, cfg: ConfigImportacao): { compativel: boolean; cnae: string | null; termo: string | null } {
  const t = normalizar(objeto);
  if (cfg.exclusoes.some((e) => contem(t, e))) return { compativel: false, cnae: null, termo: null };
  const hit = cfg.termos.find((x) => contem(t, x.termo));
  return hit ? { compativel: true, cnae: hit.cnae, termo: hit.termo } : { compativel: false, cnae: null, termo: null };
}

export function mapRegistro(rec: any): DadosEdital {
  const cnpj = rec?.orgaoEntidade?.cnpj ?? '';
  const ref: Ref = { cnpj, ano: rec?.anoCompra, sequencial: rec?.sequencialCompra };
  let plataforma: string | null = null;
  try {
    plataforma = rec?.linkSistemaOrigem ? new URL(rec.linkSistemaOrigem).hostname : null;
  } catch { /* link inválido */ }
  const unidade = rec?.unidadeOrgao ?? {};
  return {
    numero_controle_pncp: rec?.numeroControlePNCP ?? numeroControle(ref),
    orgao: rec?.orgaoEntidade?.razaoSocial ?? rec?.orgaoEntidade?.razaosocial ?? unidade?.nomeUnidade ?? 'Órgão não informado',
    cnpj_orgao: cnpj,
    uf: unidade?.ufSigla ?? null,
    municipio: unidade?.municipioNome ?? null,
    modalidade: rec?.modalidadeNome ?? null,
    modalidade_id: rec?.modalidadeId ?? null,
    numero_edital: rec?.numeroCompra ? `${rec.numeroCompra}/${rec.anoCompra}` : null,
    processo: rec?.processo ?? null,
    objeto: rec?.objetoCompra ?? null,
    valor_estimado: typeof rec?.valorTotalEstimado === 'number' ? rec.valorTotalEstimado : null,
    data_publicacao: dataBR(rec?.dataPublicacaoPncp),
    data_abertura_propostas: dataBR(rec?.dataAberturaProposta),
    data_fim_propostas: dataBR(rec?.dataEncerramentoProposta),
    me_epp: 'nao_informado',
    link_pncp: linkPncp(ref),
    link_sistema: rec?.linkSistemaOrigem ?? null,
    plataforma,
    situacao: rec?.situacaoCompraNome ?? null,
  };
}

/** Lê os itens e resume o benefício ME/EPP (1 exclusivo, 3 cota reservada, 4/5 sem benefício). */
export async function beneficioMeEpp(r: Ref, fetcher: typeof getJson = getJson): Promise<string> {
  const itens = await fetcher(`${PNCP}/v1/orgaos/${r.cnpj}/compras/${r.ano}/${r.sequencial}/itens?pagina=1&tamanhoPagina=200`);
  const lista: any[] = Array.isArray(itens) ? itens : itens?.data ?? [];
  if (!lista.length) return 'nao_informado';
  const ids = lista.map((i) => {
    const v = i?.tipoBeneficioId ?? i?.tipoBeneficio?.id ?? i?.tipoBeneficio;
    if (typeof v === 'number') return v;
    const nome = normalizar(String(i?.tipoBeneficioNome ?? i?.tipoBeneficio?.nome ?? ''));
    if (nome.includes('exclusiva')) return 1;
    if (nome.includes('cota')) return 3;
    if (nome.includes('sem beneficio') || nome.includes('nao se aplica')) return 4;
    return 0;
  });
  if (ids.length && ids.every((x) => x === 1)) return 'exclusivo';
  if (ids.some((x) => x === 1)) return 'exclusivo_parcial';
  if (ids.some((x) => x === 3)) return 'cota';
  if (ids.every((x) => x === 4 || x === 5)) return 'nao';
  return 'nao_informado';
}

/** Busca um edital pelo link/número de controle para preencher o cadastro. */
export async function consultarEdital(input: string): Promise<DadosEdital> {
  const r = parseRef(input);
  if (!r) throw new Error('Informe o link do edital no PNCP (…/app/editais/CNPJ/ANO/SEQUENCIAL) ou o número de controle (CNPJ-1-SEQUENCIAL/ANO).');
  const base = `/v1/orgaos/${r.cnpj}/compras/${r.ano}/${r.sequencial}`;
  let rec = await getJson(CONSULTA + base).catch(() => null);
  if (!rec) rec = await getJson(PNCP + base);
  if (!rec) throw new Error('Contratação não encontrada no PNCP.');
  const dados = mapRegistro({ ...rec, anoCompra: rec.anoCompra ?? r.ano, sequencialCompra: rec.sequencialCompra ?? r.sequencial, orgaoEntidade: rec.orgaoEntidade ?? { cnpj: r.cnpj } });
  dados.me_epp = await beneficioMeEpp(r).catch(() => 'nao_informado');
  return dados;
}

function aaaammdd(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

export function chaveConfig(empresaId: number): string {
  return `importacao:${empresaId}`;
}

export async function lerConfig(empresaId: number): Promise<ConfigImportacao> {
  const rows = await db().query<{ valor: ConfigImportacao }>(`select valor from configuracoes where chave = $1`, [chaveConfig(empresaId)]);
  return rows[0]?.valor ? { ...CONFIG_PADRAO, ...rows[0].valor } : CONFIG_PADRAO;
}

export async function salvarConfig(empresaId: number, cfg: ConfigImportacao): Promise<void> {
  await db().query(
    `insert into configuracoes (chave, valor) values ($1, $2) on conflict (chave) do update set valor = excluded.valor, updated_at = now()`,
    [chaveConfig(empresaId), JSON.stringify(cfg)],
  );
}

export interface ResultadoImportacao {
  id: number;
  empresa_id: number;
  analisados: number;
  compativeis: number;
  novos: number;
  erros: string[];
  novosIds: number[];
}

function chaveFonte(f: Fonte): string {
  return `${f.modalidade}|${f.uf ?? ''}`;
}

/**
 * Consulta editais com propostas abertas e cria oportunidades novas para cada empresa (sem duplicar).
 * O PNCP é consultado uma única vez por fonte (modalidade × UF); cada empresa aplica os próprios termos,
 * exclusões e limite de valor.
 * - manual: só a empresa informada (mesmo com a importação automática desligada);
 * - cron: todas as empresas ativas com a importação automática ligada.
 */
export async function importarPncp(
  origem: 'cron' | 'manual',
  fetcher: typeof getJson = getJson,
  empresaId?: number,
): Promise<ResultadoImportacao[]> {
  let empresas: { id: number }[];
  if (origem === 'manual') {
    if (!empresaId) throw new Error('Empresa não informada.');
    empresas = [{ id: empresaId }];
  } else {
    empresas = await db().query<{ id: number }>(`select id from empresas where ativo order by id`);
  }

  const alvos: { id: number; cfg: ConfigImportacao; importacaoId: number }[] = [];
  for (const e of empresas) {
    const cfg = await lerConfig(e.id);
    if (origem === 'cron' && !cfg.ativo) continue;
    const [{ id }] = await db().query<{ id: number }>(`insert into importacoes (origem, empresa_id) values ($1, $2) returning id`, [origem, e.id]);
    alvos.push({ id: e.id, cfg, importacaoId: id });
  }
  if (!alvos.length) return [];

  const inicio = Date.now();
  const limiteMs = 50_000;

  // fontes únicas: maior nº de páginas e maior horizonte entre as empresas
  const fontes = new Map<string, Fonte>();
  let dias = 1;
  for (const a of alvos) {
    dias = Math.max(dias, a.cfg.diasHorizonte);
    for (const f of a.cfg.fontes) {
      const k = chaveFonte(f);
      const atual = fontes.get(k);
      if (!atual || atual.maxPaginas < f.maxPaginas) fontes.set(k, f);
    }
  }

  const porFonte = new Map<string, any[]>();
  const errosFonte = new Map<string, string>();
  const dataFinal = aaaammdd(new Date(Date.now() + dias * 86400000));
  for (const [k, f] of fontes) {
    const lista: any[] = [];
    for (let pagina = 1; pagina <= f.maxPaginas; pagina++) {
      if (Date.now() - inicio > limiteMs) {
        errosFonte.set(k, 'Tempo limite atingido; algumas páginas não foram lidas.');
        break;
      }
      const qs = new URLSearchParams({ dataFinal, codigoModalidadeContratacao: String(f.modalidade), pagina: String(pagina), tamanhoPagina: '50' });
      if (f.uf) qs.set('uf', f.uf);
      try {
        const resp = await fetcher(`${CONSULTA}/v1/contratacoes/proposta?${qs}`);
        const dados: any[] = resp?.data ?? [];
        lista.push(...dados);
        if (!dados.length || (resp?.paginasRestantes ?? 0) <= 0) break;
      } catch (e: any) {
        errosFonte.set(k, `Modalidade ${f.modalidade}/${f.uf ?? 'BR'} pág. ${pagina}: ${e?.message ?? e}`);
        break;
      }
    }
    porFonte.set(k, lista);
  }

  const cacheMeEpp = new Map<string, string>();
  const resultados: ResultadoImportacao[] = [];
  const agora = Date.now();

  for (const a of alvos) {
    const erros: string[] = [];
    const vistos = new Map<string, any>();
    let analisados = 0;
    for (const f of a.cfg.fontes) {
      const k = chaveFonte(f);
      const lista = porFonte.get(k) ?? [];
      analisados += lista.length;
      for (const rec of lista) if (rec?.numeroControlePNCP) vistos.set(rec.numeroControlePNCP, rec);
      const err = errosFonte.get(k);
      if (err && !erros.includes(err)) erros.push(err);
    }

    let compativeis = 0;
    const novosIds: number[] = [];
    for (const rec of vistos.values()) {
      const cls = classificarObjeto(String(rec.objetoCompra ?? ''), a.cfg);
      if (!cls.compativel) continue;
      const d = mapRegistro(rec);
      if (d.data_fim_propostas && new Date(d.data_fim_propostas).getTime() < agora) continue;
      compativeis++;

      const existe = await db().query(`select 1 from oportunidades where empresa_id = $1 and numero_controle_pncp = $2`, [a.id, d.numero_controle_pncp]);
      if (existe.length) continue;

      const ehDispensa = d.modalidade_id === 8;
      if (!ehDispensa) {
        const cache = cacheMeEpp.get(d.numero_controle_pncp);
        if (cache) d.me_epp = cache;
        else if (Date.now() - inicio < limiteMs + 5000) {
          d.me_epp = await beneficioMeEpp({ cnpj: d.cnpj_orgao, ano: rec.anoCompra, sequencial: rec.sequencialCompra }, fetcher).catch(() => 'nao_informado');
          cacheMeEpp.set(d.numero_controle_pncp, d.me_epp);
        }
      }
      const valorOk = d.valor_estimado == null || d.valor_estimado <= a.cfg.valorMaximo;
      const beneficio = ehDispensa || ['exclusivo', 'exclusivo_parcial', 'cota'].includes(d.me_epp);
      const aderencia = valorOk && beneficio ? 'alta' : 'media';

      const ins = await db().query<{ id: number }>(
        `insert into oportunidades (empresa_id, numero_controle_pncp, orgao, cnpj_orgao, uf, municipio, modalidade, numero_edital, processo, objeto,
          valor_estimado, data_publicacao, data_abertura_propostas, data_fim_propostas, me_epp, link_pncp, link_sistema, plataforma,
          etapa, aderencia, cnae, origem, observacoes)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,'novo',$19,$20,'pncp_auto',$21)
         on conflict (empresa_id, numero_controle_pncp) do nothing returning id`,
        [a.id, d.numero_controle_pncp, d.orgao, d.cnpj_orgao, d.uf, d.municipio, d.modalidade, d.numero_edital, d.processo, d.objeto,
          d.valor_estimado, d.data_publicacao, d.data_abertura_propostas, d.data_fim_propostas, d.me_epp, d.link_pncp, d.link_sistema,
          d.plataforma, aderencia, cls.cnae, `Importado automaticamente do PNCP (termo: "${cls.termo}").`],
      );
      if (ins[0]) {
        novosIds.push(ins[0].id);
        await db().query(
          `insert into interacoes (oportunidade_id, tipo, direcao, assunto, descricao) values ($1, 'sistema', 'interno', 'Importado do PNCP', $2)`,
          [ins[0].id, `Encontrado na importação ${origem === 'cron' ? 'diária' : 'manual'} (CNAE ${cls.cnae}).`],
        );
      }
    }

    await db().query(
      `update importacoes set finalizado_em = now(), analisados = $2, compativeis = $3, novos = $4, erros = $5, detalhes = $6 where id = $1`,
      [a.importacaoId, analisados, compativeis, novosIds.length, erros.length ? erros.join('\n') : null, JSON.stringify({ novosIds })],
    );
    resultados.push({ id: a.importacaoId, empresa_id: a.id, analisados, compativeis, novos: novosIds.length, erros, novosIds });
  }
  return resultados;
}
