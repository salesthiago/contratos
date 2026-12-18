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
process.env['ADMIN_EMAIL'] = 'Admin@HRL.dev';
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
  /** Sessões independentes para simular outros usuários. */
  const sessao = () => {
    let ck = '';
    return async (method: string, path: string, body?: unknown, query: Record<string, string> = {}) => {
      const r = await handle({ method, path, query, body, headers: { cookie: ck, 'x-forwarded-proto': 'https' } });
      const sc = r.headers?.['Set-Cookie'];
      if (sc) ck = sc.split(';')[0];
      return r;
    };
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

  // ---------- migração: banco antigo (sem empresas) com dados existentes ----------
  await pg.exec(`create table oportunidades (id serial primary key, numero_controle_pncp text unique, orgao text not null, cnpj_orgao text,
    uf text, municipio text, modalidade text, numero_edital text, processo text, objeto text, valor_estimado numeric(14,2),
    valor_proposta numeric(14,2), valor_contratado numeric(14,2), data_publicacao timestamptz, data_abertura_propostas timestamptz,
    data_fim_propostas timestamptz, data_sessao timestamptz, me_epp text not null default 'nao_informado', link_pncp text, link_sistema text,
    plataforma text, contato_nome text, contato_email text, contato_telefone text, etapa text not null default 'novo',
    prioridade text not null default 'media', aderencia text, cnae text, motivo_descarte text, observacoes text,
    origem text not null default 'manual', created_at timestamptz not null default now(), updated_at timestamptz not null default now());
    create table configuracoes (chave text primary key, valor jsonb not null, updated_at timestamptz not null default now());
    insert into oportunidades (orgao, objeto, numero_controle_pncp) values ('Órgão legado', 'Dado antigo', '00000000000000-1-000001/2025');
    insert into configuracoes (chave, valor) values ('importacao', '{"ativo": true, "valorMaximo": 123456}');`);

  // auth
  assert.equal((await call('GET', 'dashboard')).status, 401);
  assert.equal((await call('POST', 'auth/login', { email: 'admin@hrl.dev', senha: 'errada' })).status, 401);
  assert.equal((await call('POST', 'auth/login', { email: 'ninguem@x.com', senha: 'senha-teste' })).status, 401);
  {
    const r = await call('POST', 'auth/login', { email: ' ADMIN@hrl.dev ', senha: 'senha-teste' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((r.body as any).usuario.super_admin, true);
    assert.equal((r.body as any).empresa.cnpj, '62863599000144');
  }
  assert.ok(cookie.startsWith('hrl_session='));
  const [legado] = await db().query(`select * from oportunidades where orgao = 'Órgão legado'`);
  assert.ok(legado.empresa_id, 'dados antigos vinculados à empresa inicial');
  const cfgMigrada = await db().query(`select chave from configuracoes`);
  assert.deepEqual(cfgMigrada.map((c: any) => c.chave), [`importacao:${legado.empresa_id}`]);
  assert.equal(((await call('GET', 'configuracoes/importacao')).body as any).config.valorMaximo, 123456);
  await call('DELETE', `oportunidades/${legado.id}`);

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
  const eidHrl = (((await call('GET', 'auth/me')).body) as any).empresa.id;
  const [imp] = await importarPncp('manual', fake as any, eidHrl);
  assert.equal(imp.analisados, 4);
  assert.equal(imp.compativeis, 2, JSON.stringify(imp));
  assert.equal(imp.novos, 2);
  const novos = await db().query(`select * from oportunidades where origem = 'pncp_auto' order by numero_controle_pncp`);
  assert.equal(novos[0].aderencia, 'alta');
  assert.equal(novos[1].me_epp, 'exclusivo_parcial');
  assert.equal(novos[1].aderencia, 'media', 'valor acima do limite');
  const [imp2] = await importarPncp('manual', fake as any, eidHrl);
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

  // ---------- multiempresa ----------
  const me: any = (await call('GET', 'auth/me')).body;
  const hrlId = me.empresa.id;

  // super admin cria outra empresa (CNPJ validado)
  assert.equal((await call('POST', 'empresas', { cnpj: '11.111.111/1111-11', razao_social: 'X', admin: { nome: 'A', email: 'a@x.com' } })).status, 400);
  r = await call('POST', 'empresas', { cnpj: '11.222.333/0001-81', razao_social: 'Outra Empresa ME', admin: { nome: 'Maria', email: 'maria@outra.com' } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const outra: any = r.body;
  assert.ok(outra.senha_provisoria);
  assert.equal((await call('POST', 'empresas', { cnpj: '11222333000181', razao_social: 'Dup', admin: { nome: 'B', email: 'b@x.com' } })).status, 409);

  // Maria entra com a senha provisória e precisa trocá-la
  const maria = sessao();
  assert.equal((await maria('POST', 'auth/login', { email: 'maria@outra.com', senha: outra.senha_provisoria })).status, 200);
  assert.equal((await maria('GET', 'dashboard')).status, 403, 'senha provisória bloqueia o resto');
  assert.equal((await maria('POST', 'conta/senha', { atual: outra.senha_provisoria, nova: 'curta' })).status, 400);
  assert.equal((await maria('POST', 'conta/senha', { atual: outra.senha_provisoria, nova: 'SenhaNova2026' })).status, 200);

  // Maria não vê nada da HRL
  r = await maria('GET', 'oportunidades', undefined, { arquivadas: '1' });
  assert.equal((r.body as any[]).length, 0);
  assert.equal((await maria('GET', `oportunidades/${monteMor.id}`)).status, 404);
  assert.equal((await maria('PATCH', `oportunidades/${monteMor.id}`, { observacoes: 'invadido' })).status, 404);
  assert.equal((await maria('POST', `oportunidades/${monteMor.id}/etapa`, { etapa: 'perdida' })).status, 404);
  assert.equal((await maria('POST', `oportunidades/${monteMor.id}/interacoes`, { assunto: 'x' })).status, 404);
  assert.equal((await maria('POST', `oportunidades/${monteMor.id}/acoes`, { titulo: 'x' })).status, 404);
  assert.equal((await maria('PATCH', `acoes/${acao.id}`, { concluida: false })).status, 404);
  assert.equal((await maria('DELETE', `acoes/${acao.id}`)).status, 404);
  assert.equal((await maria('DELETE', `oportunidades/${monteMor.id}`)).status, 404);
  assert.equal((((await maria('GET', 'dashboard')).body) as any).triagem, 0);
  assert.equal(((await maria('GET', 'acoes', undefined, { todas: '1' })).body as any[]).length, 0);
  assert.equal(((await maria('GET', 'importacoes')).body as any[]).length, 0);
  assert.equal((await maria('GET', 'empresas')).status, 403, 'só o super admin gerencia empresas');
  assert.equal(((await call('GET', `oportunidades/${monteMor.id}`)).body as any).observacoes, 'ok', 'dado da HRL intacto');

  // o mesmo edital pode existir nas duas empresas
  r = await maria('POST', 'oportunidades', { orgao: 'Prefeitura Teste', objeto: 'Portal', numero_controle_pncp: '12345678000199-1-000001/2026' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(((await call('GET', 'oportunidades', undefined, { origem: 'manual', q: 'Prefeitura Teste' })).body as any[]).length, 0,
    'cadastro da outra empresa não aparece para a HRL');

  // a importação da outra empresa começa desligada; ao ligar, o cron a inclui sem duplicar a da HRL
  let cfgMaria: any = ((await maria('GET', 'configuracoes/importacao')).body as any).config;
  assert.equal(cfgMaria.ativo, false);
  cfgMaria.ativo = true;
  cfgMaria.fontes = [{ modalidade: 8, uf: 'GO', maxPaginas: 1 }];
  assert.equal((await maria('PUT', 'configuracoes/importacao', cfgMaria)).status, 200);
  const urls: string[] = [];
  const fakeContado = async (url: string) => { urls.push(url); return fake(url); };
  const cron = await importarPncp('cron', fakeContado as any);
  assert.equal(cron.length, 2);
  assert.equal(urls.filter((u) => u.includes('codigoModalidadeContratacao=8') && u.includes('uf=GO')).length, 1, 'PNCP consultado uma vez por fonte');
  const daMaria = cron.find((c) => c.empresa_id !== hrlId)!;
  assert.equal(daMaria.novos, 0, 'edital 1 já cadastrado manualmente pela Maria');
  assert.equal(cron.find((c) => c.empresa_id === hrlId)!.novos, 0);

  // usuários da empresa: só admin gerencia
  r = await maria('POST', 'usuarios', { nome: 'João', email: 'joao@outra.com' });
  assert.equal(r.status, 201);
  const joao: any = r.body;
  assert.equal(joao.usuario.papel, 'membro');
  const sJoao = sessao();
  await sJoao('POST', 'auth/login', { email: 'joao@outra.com', senha: joao.senha_provisoria });
  await sJoao('POST', 'conta/senha', { atual: joao.senha_provisoria, nova: 'OutraSenha2026' });
  assert.equal((await sJoao('GET', 'usuarios')).status, 403);
  assert.equal((await sJoao('PUT', 'configuracoes/importacao', cfgMaria)).status, 403);
  assert.equal(((await sJoao('GET', 'oportunidades')).body as any[]).length, 1);
  assert.equal((await maria('PATCH', `usuarios/${joao.usuario.id}`, { ativo: false })).status, 200);
  assert.equal((await sJoao('GET', 'oportunidades')).status, 401, 'usuário desativado perde a sessão');
  assert.equal((await maria('PATCH', `usuarios/${joao.usuario.id}`, { ativo: true })).status, 200);
  const novaProv: any = (await maria('POST', `usuarios/${joao.usuario.id}/redefinir-senha`)).body;
  assert.equal((await sJoao('POST', 'auth/login', { email: 'joao@outra.com', senha: novaProv.senha_provisoria })).status, 200);
  // admin da HRL não enxerga nem altera usuários da outra empresa
  assert.equal((await call('PATCH', `usuarios/${joao.usuario.id}`, { nome: 'x' })).status, 404);
  assert.ok(!((await call('GET', 'usuarios')).body as any[]).some((u: any) => u.email === 'joao@outra.com'));
  // não pode ficar sem admin
  const mariaId = ((await maria('GET', 'auth/me')).body as any).usuario.id;
  assert.equal((await maria('PATCH', `usuarios/${mariaId}`, { papel: 'membro' })).status, 400);

  // bloqueio após 5 tentativas erradas
  const ataque = sessao();
  for (let i = 0; i < 5; i++) assert.equal((await ataque('POST', 'auth/login', { email: 'maria@outra.com', senha: 'errada' })).status, 401);
  assert.equal((await ataque('POST', 'auth/login', { email: 'maria@outra.com', senha: 'SenhaNova2026' })).status, 429);

  // empresa desativada derruba as sessões dela
  assert.equal((await call('PATCH', `empresas/${outra.empresa.id}`, { ativo: false })).status, 200);
  assert.equal((await sJoao('GET', 'oportunidades')).status, 401);
  assert.equal((await call('PATCH', `empresas/${hrlId}`, { ativo: false })).status, 400, 'não desativa a própria empresa');

  // troca de senha derruba sessões antigas
  const antiga = cookie;
  assert.equal((await call('POST', 'conta/senha', { atual: 'senha-teste', nova: 'NovaSenhaAdmin1' })).status, 200);
  const r2 = await handle({ method: 'GET', path: 'dashboard', query: {}, body: undefined, headers: { cookie: antiga } });
  assert.equal(r2.status, 401);
  assert.equal((await call('GET', 'dashboard')).status, 200);

  // logout
  await call('POST', 'auth/logout');
  assert.equal((await call('GET', 'dashboard')).status, 401);

  console.log('OK — todos os testes da API passaram.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
