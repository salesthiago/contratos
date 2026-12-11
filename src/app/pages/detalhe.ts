import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api, msgErro, Toast } from '../core/api.service';
import { BrlPipe, DataPipe, inputParaIso, PrazoPipe } from '../core/format';
import { Acao, diasAte, Etapa, ETAPAS, etapaInfo, ME_EPP, Oportunidade, TIPOS_INTERACAO } from '../core/models';
import { MotivoModal } from '../shared/motivo-modal';

@Component({
  selector: 'app-detalhe',
  imports: [FormsModule, RouterLink, BrlPipe, DataPipe, PrazoPipe, MotivoModal],
  template: `
    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }
    @if (o(); as o) {
      <div class="cabecalho">
        <div>
          <p class="muted"><a routerLink="/oportunidades">Oportunidades</a> / {{ o.modalidade }} {{ o.numero_edital }}</p>
          <h1>{{ o.orgao }}</h1>
          <p class="muted">{{ o.uf }}{{ o.municipio ? ' · ' + o.municipio : '' }}{{ o.processo ? ' · Processo ' + o.processo : '' }}</p>
        </div>
        <div class="botoes">
          <a class="btn" [routerLink]="['/oportunidades', o.id, 'editar']">Editar</a>
          @if (o.etapa !== 'descartada') { <button class="btn perigo-claro" (click)="arquivar.set('descartada')">Descartar</button> }
        </div>
      </div>

      <section class="etapas-barra card">
        @for (e of etapas; track e.id) {
          <button class="etapa-passo" [class.atual]="o.etapa === e.id" [class.feito]="indice(e.id) < indice(o.etapa)"
            [style.--cor]="e.cor" (click)="mudar(e.id)" [disabled]="o.etapa === e.id">{{ e.label }}</button>
        }
        <button class="etapa-passo perdida" [class.atual]="o.etapa === 'perdida'" (click)="arquivar.set('perdida')">Perdida</button>
      </section>
      @if (o.motivo_descarte && (o.etapa === 'descartada' || o.etapa === 'perdida')) {
        <p class="aviso">Motivo: {{ o.motivo_descarte }}</p>
      }

      <div class="grid-detalhe">
        <div class="col">
          <section class="card">
            <h2>Contratação</h2>
            <p>{{ o.objeto || 'Objeto não informado.' }}</p>
            <dl class="dados">
              <dt>Valor estimado</dt><dd>{{ o.valor_estimado | brl }}</dd>
              <dt>Nossa proposta</dt><dd>{{ o.valor_proposta | brl }}</dd>
              @if (o.valor_contratado) { <dt>Valor contratado</dt><dd>{{ o.valor_contratado | brl }}</dd> }
              <dt>Propostas até</dt><dd>{{ o.data_fim_propostas | data: true }} @if (o.data_fim_propostas) { <small class="muted">({{ o.data_fim_propostas | prazo }})</small> }</dd>
              <dt>Sessão / disputa</dt><dd>{{ o.data_sessao | data: true }} @if (o.data_sessao) { <small class="muted">({{ o.data_sessao | prazo }})</small> }</dd>
              <dt>ME/EPP</dt><dd>{{ meEpp(o.me_epp) }}</dd>
              <dt>Aderência</dt><dd>{{ o.aderencia || '—' }} {{ o.cnae ? '· CNAE ' + o.cnae : '' }}</dd>
              <dt>Plataforma</dt><dd>{{ o.plataforma || '—' }}</dd>
              <dt>Contato</dt><dd>{{ o.contato_nome || '—' }} @if (o.contato_email) { · <a [href]="'mailto:' + o.contato_email">{{ o.contato_email }}</a> } {{ o.contato_telefone ? '· ' + o.contato_telefone : '' }}</dd>
              <dt>Origem</dt><dd>{{ o.origem === 'pncp_auto' ? 'Importação automática PNCP' : 'Cadastro manual' }} · {{ o.created_at | data }}</dd>
            </dl>
            <div class="botoes">
              @if (o.link_pncp) { <a class="btn" [href]="o.link_pncp" target="_blank" rel="noopener">Edital no PNCP ↗</a> }
              @if (o.link_sistema) { <a class="btn" [href]="o.link_sistema" target="_blank" rel="noopener">Plataforma de disputa ↗</a> }
            </div>
            @if (o.observacoes) { <p class="pre muted">{{ o.observacoes }}</p> }
          </section>

          <section class="card">
            <h2>Ações</h2>
            <form class="linha-form" (ngSubmit)="addAcao()">
              <input name="titulo" [(ngModel)]="novaAcao.titulo" placeholder="Ex.: Enviar proposta reformulada; conferir resposta do esclarecimento" />
              <input name="venc" type="datetime-local" [(ngModel)]="novaAcao.vencimento" />
              <button class="btn" [disabled]="!novaAcao.titulo">Adicionar</button>
            </form>
            @for (a of o.acoes ?? []; track a.id) {
              <div class="linha" [class.feita]="a.concluida">
                <input type="checkbox" [checked]="a.concluida" (change)="toggleAcao(a)" [attr.aria-label]="'Concluir ' + a.titulo" />
                <span class="cresce">{{ a.titulo }}</span>
                <small [class.atrasada]="!a.concluida && atrasada(a)">{{ a.vencimento ? (a.vencimento | data: true) : 'sem data' }}</small>
                <button class="btn link" (click)="delAcao(a)" aria-label="Excluir ação">✕</button>
              </div>
            } @empty { <p class="muted">Nenhuma ação. Registre o próximo passo para não perder prazos.</p> }
          </section>
        </div>

        <div class="col">
          <section class="card">
            <h2>Registrar resposta ou movimentação</h2>
            <form class="form-grid" (ngSubmit)="addInteracao()">
              <label>Tipo
                <select name="tipo" [(ngModel)]="nova.tipo">
                  @for (t of tipos; track t[0]) { <option [value]="t[0]">{{ t[1] }}</option> }
                </select>
              </label>
              <label>Sentido
                <select name="dir" [(ngModel)]="nova.direcao">
                  <option value="enviado">Enviado por nós</option><option value="recebido">Recebido do órgão</option><option value="interno">Interno</option>
                </select>
              </label>
              <label class="span2">Assunto<input name="assunto" [(ngModel)]="nova.assunto" placeholder="Ex.: Confirmação de recebimento da proposta" /></label>
              <label class="span2">Resumo / resposta<textarea name="desc" rows="4" [(ngModel)]="nova.descricao" placeholder="Cole aqui o trecho relevante do e-mail ou da resposta ao esclarecimento."></textarea></label>
              <label>Data<input name="data" type="datetime-local" [(ngModel)]="nova.data" /></label>
              <div class="botoes alinhar-fim"><button class="btn primario" [disabled]="!nova.assunto && !nova.descricao">Registrar</button></div>
            </form>
          </section>

          <section class="card">
            <h2>Histórico</h2>
            <ol class="timeline">
              @for (i of o.interacoes ?? []; track i.id) {
                <li [class]="'dir-' + i.direcao">
                  <div class="tl-topo">
                    <span class="tag">{{ tipo(i.tipo) }}</span>
                    @if (i.direcao !== 'interno') { <span class="tag">{{ i.direcao === 'enviado' ? '↗ enviado' : '↙ recebido' }}</span> }
                    <small class="muted">{{ i.data | data: true }}</small>
                    @if (i.tipo !== 'sistema') { <button class="btn link" (click)="delInteracao(i.id)" aria-label="Excluir registro">✕</button> }
                  </div>
                  @if (i.assunto) { <strong>{{ i.assunto }}</strong> }
                  @if (i.descricao) { <p class="pre">{{ i.descricao }}</p> }
                </li>
              }
            </ol>
          </section>
        </div>
      </div>

      <app-motivo-modal [aberto]="!!arquivar()" [titulo]="arquivar() === 'perdida' ? 'Marcar como perdida' : 'Descartar oportunidade'"
        [rotulo]="arquivar() === 'perdida' ? 'Marcar perdida' : 'Descartar'" (confirmar)="confirmarArquivo($event)" (cancelar)="arquivar.set(null)" />
    } @else if (!erro()) {
      <p class="muted">Carregando…</p>
    }
  `,
})
export class DetalhePage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  private router = inject(Router);
  id = input.required<string>();
  o = signal<Oportunidade | null>(null);
  erro = signal('');
  arquivar = signal<Etapa | null>(null);
  etapas = ETAPAS.filter((e) => e.ativa);
  tipos = Object.entries(TIPOS_INTERACAO).filter(([k]) => k !== 'sistema');
  nova = { tipo: 'email', direcao: 'recebido', assunto: '', descricao: '', data: '' };
  novaAcao = { titulo: '', vencimento: '' };
  meEpp = (v: string) => ME_EPP[v] ?? v;
  tipo = (t: string) => TIPOS_INTERACAO[t] ?? t;
  indice = (id: string) => ETAPAS.findIndex((e) => e.id === id);
  info = computed(() => etapaInfo(this.o()?.etapa ?? 'novo'));

  async ngOnInit() {
    try {
      this.o.set(await this.api.obter(Number(this.id())));
    } catch (e) {
      this.erro.set(msgErro(e));
    }
  }

  private async run(fn: () => Promise<Oportunidade | unknown>, okMsg?: string) {
    try {
      const r = await fn();
      if (r && typeof r === 'object' && 'orgao' in r) this.o.set(r as Oportunidade);
      else this.o.set(await this.api.obter(Number(this.id())));
      if (okMsg) this.toast.show(okMsg);
      return true;
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
      return false;
    }
  }

  mudar(etapa: Etapa) {
    this.run(() => this.api.mudarEtapa(this.o()!.id, etapa), `Etapa: ${etapaInfo(etapa).label}`);
  }

  async confirmarArquivo(motivo: string) {
    const etapa = this.arquivar();
    this.arquivar.set(null);
    if (etapa) await this.run(() => this.api.mudarEtapa(this.o()!.id, etapa, motivo), etapa === 'perdida' ? 'Marcada como perdida.' : 'Descartada.');
  }

  async addInteracao() {
    const ok = await this.run(() => this.api.registrarInteracao(this.o()!.id, { ...this.nova, data: inputParaIso(this.nova.data) ?? undefined }), 'Registrado.');
    if (ok) this.nova = { ...this.nova, assunto: '', descricao: '', data: '' };
  }

  delInteracao(id: number) {
    this.run(() => this.api.excluirInteracao(id), 'Registro excluído.');
  }

  async addAcao() {
    const ok = await this.run(() => this.api.criarAcao(this.o()!.id, { titulo: this.novaAcao.titulo, vencimento: inputParaIso(this.novaAcao.vencimento) }), 'Ação adicionada.');
    if (ok) this.novaAcao = { titulo: '', vencimento: '' };
  }

  toggleAcao(a: Acao) {
    this.run(() => this.api.atualizarAcao(a.id, { concluida: !a.concluida }));
  }

  delAcao(a: Acao) {
    this.run(() => this.api.excluirAcao(a.id), 'Ação excluída.');
  }

  atrasada(a: Acao) {
    const d = diasAte(a.vencimento);
    return d !== null && d < 0;
  }
}
