/**
 * Teste local da API com Postgres embutido (PGlite) — não toca no Neon nem no PNCP real.
 * Uso: npm run test:api
 */
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { setDb, db } from '../server/db';
import { handle } from '../server/app';
import { classificarObjeto, CONFIG_PADRAO, importarPncp, parseRef } from '../server/pncp';

process.env['APP_PASSWORD'] = 'senha-teste';
process.env['AUTH_SECRET'] = 'segredo-de-teste-1234567890';
process.env['CRON_SECRET'] = 'cron-teste';

async function main() {
  const pg = new PGlite();
  setDb({ query: async (t, p) => (await pg.query(t, p as any[])).rows as any[] });

  let cookie = '';
  const call = async (method: string, path: string, body?: unknown, query: Record<string, string> = {}, extra: Record<string, string> = {}) => {
    const r = await handle({ method, path, query, body, headers: { cookie, 'x-forwarded-proto': 'https', ...extra } });
    const sc = r.headers?.['Set-Cookie'];
    if (sc) cookie = sc.split(';')[0];
    return r;
  };

  // parse de referências
  assert.deepEqual(parseRef('https://pncp.gov.br/app/editais/01612092000123/2026/25'), { cnpj: '01612092000123', ano: 2026, sequencial: 25 });
  assert.deepEqual(parseRef('01612092000123-1-000025/2026'), { cnpj: '01612092000123', ano: 2026, sequencial: 25 });
  assert.equal(parseRef('qualquer coisa'), null);

  // classificação por CNAE
  assert.equal(classificarObjeto('Prestação de serviços de hospedagem, manutenção e suporte técnico do portal oficial e e-mails institucionais', CONFIG_PADRAO).compativel, true);
  assert.equal(classificarObjeto('Aquisição de toner para impressoras', CONFIG_PADRAO).compativel, false);
  assert.equal(classificarObjeto('Aquisição de gêneros alimentícios', CONFIG_PADRAO).compativel, false);
  assert.equal(classificarObjeto('Desenvolvimento, implantação e manutenção de sítio eletrônico institucional', CONFIG_PADRAO).cnae, '62.01-5-02');

  // auth
  assert.equal((await call('GET', 'dashboard')).status, 401);
  assert.equal((await call('POST', 'auth/login', { senha: 'errada' })).status, 401);
  assert.equal((await call('POST', 'auth/login', { senha: 'senha-teste' })).status, 200);
  assert.ok(cookie.startsWith('hrl_session='));

  // cadastro manual (caso Monte Mor)
  let r = await call('POST', 'oportunidades', {
    orgao: 'Câmara Municipal de Monte Mor', uf: 'SP', municipio: 'Monte Mor', modalidade: 'Dispensa de Licitação',
    numero_edital: '25/2026', processo: '443/2026', objeto: 'Consultoria em TI — diagnóstico do portal', etapa: 'proposta',
    contato_email: 'licitacoes@camaramontemor.sp.gov.br', valor_proposta: '12000.50',
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const monteMor: any = r.body;
  assert.equal(monteMor.interacoes.length, 1);

  r = await call('POST', `oportunidades/${monteMor.id}/interacoes`, { tipo: 'email', direcao: 'recebido', assunto: 'Confirmação de recebimento da proposta', descricao: 'Propostas analisadas após o prazo.' });
  assert.equal(r.status, 201);
  r = await call('POST', `oportunidades/${monteMor.id}/acoes`, { titulo: 'Acompanhar resultado no site da Câmara', vencimento: '2026-12-18T12:00:00-03:00' });
  const acao = (r.body as any).acoes[0];
  assert.equal(acao.concluida, false);

  // mudança de etapa registra histórico
  r = await call('POST', `oportunidades/${monteMor.id}/etapa`, { etapa: 'disputa' });
  assert.equal((r.body as any).etapa, 'disputa');
  assert.ok((r.body as any).interacoes.some((i: any) => i.assunto.includes('Proposta enviada → Sessão/disputa')));
  assert.equal((await call('POST', `oportunidades/${monteMor.id}/etapa`, { etapa: 'xpto' })).status, 400);

  // concluir ação
  r = await call('PATCH', `acoes/${acao.id}`, { concluida: true });
  assert.equal((r.body as any).concluida, true);

  // descartar outro
  r = await call('POST', 'oportunidades', { orgao: 'Teste descarte', objeto: 'x' });
  const desc: any = r.body;
  r = await call('POST', `oportunidades/${desc.id}/etapa`, { etapa: 'descartada', motivo: 'Exige atestado que não temos' });
  assert.equal((r.body as any).motivo_descarte, 'Exige atestado que não temos');
  r = await call('GET', 'oportunidades');
  assert.equal((r.body as any[]).length, 1, 'descartada não aparece na lista ativa');
  r = await call('GET', 'oportunidades', undefined, { arquivadas: '1' });
  assert.equal((r.body as any[]).length, 2);
  r = await call('GET', 'oportunidades', undefined, { q: 'monte' });
  assert.equal((r.body as any[]).length, 1);

  // PATCH com coluna não permitida é ignorado
  r = await call('PATCH', `oportunidades/${monteMor.id}`, { id: 999, 'orgao; drop table x': 'a', observacoes: 'ok' });
  assert.equal((r.body as any).id, monteMor.id);
  assert.equal((r.body as any).observacoes, 'ok');

  // importação PNCP com respostas simuladas
  const futuro = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 19);
  const passado = new Date(Date.now() - 86400000).toISOString().slice(0, 19);
  const rec = (seq: number, objeto: string, modalidadeId: number, fim: string, valor = 20000) => ({
    numeroControlePNCP: `12345678000199-1-${String(seq).padStart(6, '0')}/2026`, anoCompra: 2026, sequencialCompra: seq,
    numeroCompra: String(seq), processo: `P-${seq}`, modalidadeId, modalidadeNome: modalidadeId === 8 ? 'Dispensa' : 'Pregão - Eletrônico',
    objetoCompra: objeto, valorTotalEstimado: valor, dataAberturaProposta: futuro, dataEncerramentoProposta: fim,
    orgaoEntidade: { cnpj: '12345678000199', razaoSocial: 'Prefeitura Teste' }, unidadeOrgao: { ufSigla: 'GO', municipioNome: 'Goiânia' },
    linkSistemaOrigem: 'https://www.compras.gov.br/x',
  });
  const fake = async (url: string) => {
    if (url.includes('/itens')) return [{ tipoBeneficioId: 1 }, { tipoBeneficioId: 4 }];
    if (url.includes('codigoModalidadeContratacao=8') && url.includes('uf=GO') && url.includes('pagina=1')) {
      return { data: [rec(1, 'Contratação de empresa para hospedagem do portal institucional', 8, futuro),
        rec(2, 'Aquisição de material de expediente', 8, futuro), rec(3, 'Manutenção do site oficial', 8, passado)], paginasRestantes: 0 };
    }
    if (url.includes('codigoModalidadeContratacao=6') && url.includes('uf=GO')) {
      return { data: [rec(4, 'Desenvolvimento de sistema web de protocolo', 6, futuro, 900000)], paginasRestantes: 0 };
    }
    return { data: [], paginasRestantes: 0 };
  };
  const imp = await importarPncp('manual', fake as any);
  assert.equal(imp.analisados, 4);
  assert.equal(imp.compativeis, 2, JSON.stringify(imp));
  assert.equal(imp.novos, 2);
  const novos = await db().query(`select * from oportunidades where origem = 'pncp_auto' order by numero_controle_pncp`);
  assert.equal(novos[0].aderencia, 'alta');
  assert.equal(novos[1].me_epp, 'exclusivo_parcial');
  assert.equal(novos[1].aderencia, 'media', 'valor acima do limite');
  const imp2 = await importarPncp('manual', fake as any);
  assert.equal(imp2.novos, 0, 'não duplica');

  // cron exige segredo
  assert.equal((await call('GET', 'cron/pncp', undefined, {}, { authorization: 'Bearer errado' })).status, 401);

  // dashboard
  r = await call('GET', 'dashboard');
  assert.equal(r.status, 200);
  assert.equal((r.body as any).triagem, 2);

  // config
  r = await call('GET', 'configuracoes/importacao');
  const cfg = (r.body as any).config;
  cfg.fontes.push({ modalidade: 99, uf: 'ms', maxPaginas: 100 });
  cfg.fontes.push({ modalidade: 8, uf: 'ms', maxPaginas: 100 });
  r = await call('PUT', 'configuracoes/importacao', cfg);
  const salvo = (r.body as any).config;
  assert.equal(salvo.fontes.length, 4);
  assert.deepEqual(salvo.fontes[3], { modalidade: 8, uf: 'MS', maxPaginas: 20 });

  // logout
  await call('POST', 'auth/logout');
  assert.equal((await call('GET', 'dashboard')).status, 401);

  console.log('OK — todos os testes da API passaram.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
