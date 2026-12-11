import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, msgErro, Toast } from '../core/api.service';
import { BrlPipe, DataPipe, PrazoPipe } from '../core/format';
import { Acao, Dashboard, diasAte, ETAPAS, etapaInfo, prazoDe, TIPOS_INTERACAO } from '../core/models';

@Component({
  selector: 'app-painel',
  imports: [RouterLink, BrlPipe, DataPipe, PrazoPipe],
  template: `
    <div class="cabecalho">
      <div>
        <h1>Painel</h1>
        <p class="muted">Meta: fechar o primeiro contrato de licitação.</p>
      </div>
      @if (d(); as d) {
        @if (d.triagem > 0) {
          <a class="btn primario" routerLink="/triagem">{{ d.triagem }} {{ d.triagem === 1 ? 'oportunidade' : 'oportunidades' }} para triar</a>
        }
      }
    </div>

    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }

    @if (d(); as d) {
      <section class="kpis">
        <div class="kpi"><span>Em andamento</span><strong>{{ ativas() }}</strong></div>
        <div class="kpi"><span>Propostas enviadas / em disputa</span><strong>{{ qtd('proposta') + qtd('disputa') + qtd('habilitacao') }}</strong></div>
        <div class="kpi"><span>Valor em jogo</span><strong>{{ valorEmJogo() | brl }}</strong></div>
        <div class="kpi destaque"><span>Contratos</span><strong>{{ qtd('ganha') + qtd('contrato') }}</strong></div>
      </section>

      <section class="funil-resumo card">
        @for (e of etapasAtivas; track e.id) {
          <a class="etapa-pill" [routerLink]="['/oportunidades']" [queryParams]="{ etapa: e.id }" [style.--cor]="e.cor">
            <span>{{ e.label }}</span><strong>{{ qtd(e.id) }}</strong>
          </a>
        }
      </section>

      <div class="grid2">
        <section class="card">
          <h2>Prazos dos próximos 10 dias</h2>
          @for (o of d.prazos; track o.id) {
            <a class="linha" [routerLink]="['/oportunidades', o.id]">
              <span class="badge" [class.urgente]="urgente(o)">{{ prazo(o) | prazo }}</span>
              <span class="cresce">
                <strong>{{ o.orgao }}</strong>
                <small class="muted">{{ o.modalidade }} {{ o.numero_edital }} · {{ etapa(o.etapa).label }}</small>
              </span>
              <small>{{ prazo(o) | data: true }}</small>
            </a>
          } @empty { <p class="muted">Nenhum prazo nos próximos dias.</p> }
        </section>

        <section class="card">
          <h2>Próximas ações</h2>
          @for (a of d.acoes; track a.id) {
            <div class="linha">
              <input type="checkbox" [checked]="a.concluida" (change)="concluir(a)" [attr.aria-label]="'Concluir ' + a.titulo" />
              <a class="cresce" [routerLink]="['/oportunidades', a.oportunidade_id]">
                <strong>{{ a.titulo }}</strong>
                <small class="muted">{{ a.orgao }}</small>
              </a>
              <small [class.atrasada]="atrasada(a)">{{ a.vencimento ? (a.vencimento | data) : 'sem data' }}</small>
            </div>
          } @empty { <p class="muted">Nenhuma ação pendente.</p> }
        </section>
      </div>

      <div class="grid2">
        <section class="card">
          <h2>Movimentações recentes</h2>
          @for (i of d.recentes; track i.id) {
            <a class="linha" [routerLink]="['/oportunidades', i.oportunidade_id]">
              <span class="tag">{{ tipo(i.tipo) }}</span>
              <span class="cresce"><strong>{{ i.assunto || i.descricao }}</strong><small class="muted">{{ i.orgao }}</small></span>
              <small>{{ i.data | data }}</small>
            </a>
          } @empty { <p class="muted">Sem movimentações.</p> }
        </section>
        <section class="card">
          <h2>Importação automática do PNCP</h2>
          @if (d.ultimaImportacao; as u) {
            <p>Última execução: <strong>{{ u.iniciado_em | data: true }}</strong> ({{ u.origem === 'cron' ? 'diária' : 'manual' }})</p>
            <p>{{ u.analisados }} editais analisados · {{ u.compativeis }} compatíveis com os CNAEs · <strong>{{ u.novos }} novos</strong></p>
            @if (u.erros) { <p class="erro-txt pre">{{ u.erros }}</p> }
          } @else {
            <p class="muted">Ainda não houve importação. Ela roda todo dia às 6h30 (Brasília), ou você pode rodar agora.</p>
          }
          <a class="btn" routerLink="/config">Configurar / rodar agora</a>
        </section>
      </div>
    } @else if (!erro()) {
      <p class="muted">Carregando…</p>
    }
  `,
})
export class PainelPage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  d = signal<Dashboard | null>(null);
  erro = signal('');
  etapasAtivas = ETAPAS.filter((e) => e.ativa);
  etapa = etapaInfo;
  prazo = prazoDe;
  tipo = (t: string) => TIPOS_INTERACAO[t] ?? t;

  ativas = computed(() => (this.d()?.porEtapa ?? []).filter((e) => !['ganha', 'contrato', 'perdida', 'descartada'].includes(e.etapa)).reduce((s, e) => s + e.qtd, 0));
  valorEmJogo = computed(() => (this.d()?.porEtapa ?? []).filter((e) => ['proposta', 'disputa', 'habilitacao'].includes(e.etapa)).reduce((s, e) => s + e.valor, 0));

  async ngOnInit() {
    try {
      this.d.set(await this.api.dashboard());
    } catch (e) {
      this.erro.set(msgErro(e));
    }
  }

  qtd(etapa: string): number {
    return this.d()?.porEtapa.find((e) => e.etapa === etapa)?.qtd ?? 0;
  }
  urgente(o: { data_sessao: string | null; data_fim_propostas: string | null }) {
    const d = diasAte(prazoDe(o));
    return d !== null && d <= 2;
  }
  atrasada(a: Acao) {
    const d = diasAte(a.vencimento);
    return d !== null && d < 0;
  }
  async concluir(a: Acao) {
    try {
      await this.api.atualizarAcao(a.id, { concluida: true });
      this.d.update((d) => d && { ...d, acoes: d.acoes.filter((x) => x.id !== a.id) });
      this.toast.show('Ação concluída.');
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
  }
}
