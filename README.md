# HRL Licitações

Painel de oportunidades de licitação da **HRL - Soft Builders**: triagem de editais do PNCP, funil até o contrato, registro de respostas dos órgãos (e-mails, esclarecimentos, propostas) e próximas ações.

**Multiempresa:** cada empresa (CNPJ) tem os próprios usuários, oportunidades, ações, histórico e configuração de importação do PNCP. Um usuário só enxerga os dados da empresa dele.

- **Front:** Angular 22 (standalone, signals, CDK drag-and-drop), em `src/`
- **API:** uma função Node na Vercel (`api/index.ts`) com o código em `server/`
- **Banco:** Postgres (Neon, pela aba *Storage* da Vercel). As tabelas são criadas automaticamente na primeira requisição.
- **Importação diária:** cron da Vercel às 09:30 UTC (06:30 em Brasília) chama `/api/cron/pncp`

## Funcionalidades

| Tela | O que faz |
|---|---|
| Painel | KPIs, funil resumido, prazos dos próximos 10 dias, ações pendentes, últimas movimentações e status da importação |
| Triagem | Oportunidades na etapa "Novo" (importadas do PNCP ou cadastradas): **Analisar** ou **Descartar com motivo** |
| Funil | Kanban: arraste entre Novo → Em análise → Esclarecimento → Proposta enviada → Sessão/disputa → Habilitação → Ganha → Contrato. Solte em Descartar/Perdida para arquivar com motivo |
| Oportunidades | Lista com busca e filtros (inclusive arquivadas) |
| Detalhe | Dados do edital, mudança de etapa, registro de respostas/e-mails/esclarecimentos (enviado/recebido), histórico e ações com prazo |
| Nova | Cadastro manual ou **preenchimento automático pelo link/número de controle do PNCP** (inclui benefício ME/EPP dos itens) |
| Importação PNCP | Fontes (modalidade × UF), termos por CNAE, exclusões, limite de valor, execução manual e histórico (por empresa; só administradores alteram) |
| Minha conta | Nome e troca de senha (obrigatória no primeiro acesso com senha provisória) |
| Usuários | Administrador da empresa cadastra usuários (senha provisória exibida uma vez), muda perfil, desativa e redefine senha |
| Empresas | Administrador do sistema cadastra empresas com o 1º administrador, e ativa/desativa empresas |

## Acesso e perfis

- **Login por e-mail e senha.** Senhas com hash scrypt; sessão em cookie HttpOnly assinado (30 dias). Trocar/redefinir senha ou desativar o usuário derruba as sessões abertas.
- **5 tentativas erradas** bloqueiam o login daquele e-mail por 15 minutos.
- **Perfis:** `membro` (usa o painel) e `admin` (também gerencia usuários e a importação). A empresa sempre mantém pelo menos um admin ativo.
- **Administrador do sistema** (`super_admin`): cadastra e desativa empresas. Não enxerga oportunidades de outras empresas.
- Não há autocadastro: novas empresas entram só por convite do administrador do sistema.

### Primeira execução (migração automática)

Na primeira requisição depois do deploy, a API:
1. cria as tabelas `empresas` e `usuarios`;
2. cria a empresa inicial (`BOOTSTRAP_EMPRESA_CNPJ` / `BOOTSTRAP_EMPRESA_NOME`, padrão HRL - Soft Builders) e vincula a ela todas as oportunidades, importações e a configuração existentes;
3. cria o administrador do sistema com e-mail `ADMIN_EMAIL` e **a senha atual de `APP_PASSWORD`**.

Depois do primeiro login, troque a senha em *Minha conta*; a partir daí `APP_PASSWORD` não é mais usada.

## Variáveis de ambiente (Vercel → Settings → Environment Variables)

| Variável | Para quê |
|---|---|
| `DATABASE_URL` | Criada automaticamente ao conectar o banco Neon em *Storage* |
| `APP_PASSWORD` | Senha inicial do administrador do sistema (usada só na primeira execução, quando não há usuários) |
| `ADMIN_EMAIL` | E-mail do administrador do sistema criado na primeira execução (padrão `sales.go@gmail.com`) |
| `ADMIN_NOME` | Nome desse administrador (opcional) |
| `BOOTSTRAP_EMPRESA_CNPJ` / `BOOTSTRAP_EMPRESA_NOME` | Empresa inicial (opcional; padrão HRL - Soft Builders) |
| `AUTH_SECRET` | Segredo para assinar a sessão (string aleatória com 32+ caracteres) |
| `CRON_SECRET` | Segredo que a Vercel envia ao chamar o cron (string aleatória) |

Gerar segredos: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`

## Desenvolvimento local

```bash
npm install
npm run dev:api     # API em http://localhost:3000 (login admin@local.dev / dev; Postgres em memória se DATABASE_URL não existir)
npm start           # Angular em http://localhost:4200, com proxy de /api para a porta 3000
```

Testes da API (Postgres embutido e respostas do PNCP simuladas):

```bash
npm run test:api
npm run typecheck:api
```

## Endpoints principais

`POST /api/auth/login` · `GET /api/auth/me` · `POST /api/conta/senha` · `PATCH /api/conta` · `GET|POST /api/usuarios` ·
`PATCH /api/usuarios/:id` · `POST /api/usuarios/:id/redefinir-senha` · `GET|POST /api/empresas` · `PATCH /api/empresas/:id` · `GET /api/dashboard` · `GET|POST /api/oportunidades` · `GET|PATCH|DELETE /api/oportunidades/:id` ·
`POST /api/oportunidades/:id/etapa` · `POST /api/oportunidades/:id/interacoes` · `POST /api/oportunidades/:id/acoes` ·
`GET /api/acoes` · `PATCH|DELETE /api/acoes/:id` · `GET /api/pncp/consultar?ref=` · `POST /api/pncp/importar` ·
`GET /api/cron/pncp` (cron) · `GET|PUT /api/configuracoes/importacao`

## Observações

- A API de consulta do PNCP é pública e às vezes fica instável ou lenta. Erros aparecem no histórico de importações.
- A classificação por termos ajuda na triagem, mas **não confirma habilitação**: confira certidões, atestados, SICAF e o edital.
- O plano Hobby da Vercel permite 1 execução de cron por dia (o horário pode variar dentro da hora).
- No cron, o PNCP é consultado uma vez por fonte (modalidade × UF) e o resultado é distribuído entre as empresas com importação ligada. Com muitas empresas/fontes, o limite de 60 s da função pode cortar páginas (aparece no histórico).
