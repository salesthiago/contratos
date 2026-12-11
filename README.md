# HRL Licitações

Painel de oportunidades de licitação da **HRL - Soft Builders**: triagem de editais do PNCP, funil até o contrato, registro de respostas dos órgãos (e-mails, esclarecimentos, propostas) e próximas ações.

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
| Importação PNCP | Fontes (modalidade × UF), termos por CNAE, exclusões, limite de valor, execução manual e histórico |

## Variáveis de ambiente (Vercel → Settings → Environment Variables)

| Variável | Para quê |
|---|---|
| `DATABASE_URL` | Criada automaticamente ao conectar o banco Neon em *Storage* |
| `APP_PASSWORD` | Senha de acesso ao painel |
| `AUTH_SECRET` | Segredo para assinar a sessão (string aleatória com 32+ caracteres) |
| `CRON_SECRET` | Segredo que a Vercel envia ao chamar o cron (string aleatória) |

Gerar segredos: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`

## Desenvolvimento local

```bash
npm install
npm run dev:api     # API em http://localhost:3000 (senha "dev"; Postgres em memória se DATABASE_URL não existir)
npm start           # Angular em http://localhost:4200, com proxy de /api para a porta 3000
```

Testes da API (Postgres embutido e respostas do PNCP simuladas):

```bash
npm run test:api
npm run typecheck:api
```

## Endpoints principais

`POST /api/auth/login` · `GET /api/dashboard` · `GET|POST /api/oportunidades` · `GET|PATCH|DELETE /api/oportunidades/:id` ·
`POST /api/oportunidades/:id/etapa` · `POST /api/oportunidades/:id/interacoes` · `POST /api/oportunidades/:id/acoes` ·
`GET /api/acoes` · `PATCH|DELETE /api/acoes/:id` · `GET /api/pncp/consultar?ref=` · `POST /api/pncp/importar` ·
`GET /api/cron/pncp` (cron) · `GET|PUT /api/configuracoes/importacao`

## Observações

- A API de consulta do PNCP é pública e às vezes fica instável ou lenta. Erros aparecem no histórico de importações.
- A classificação por termos ajuda na triagem, mas **não confirma habilitação**: confira certidões, atestados, SICAF e o edital.
- O plano Hobby da Vercel permite 1 execução de cron por dia (o horário pode variar dentro da hora).
