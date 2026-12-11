import { Component, inject, OnInit, signal } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { RouterLink } from '@angular/router';
import { Api, msgErro, Toast } from '../core/api.service';
import { BrlPipe, DataPipe, PrazoPipe } from '../core/format';
import { diasAte, Etapa, ETAPAS, Oportunidade, prazoDe } from '../core/models';
import { MotivoModal } from '../shared/motivo-modal';

@Component({
  selector: 'app-funil',
  imports: [CdkDropListGroup, CdkDropList, CdkDrag, RouterLink, BrlPipe, DataPipe, PrazoPipe, MotivoModal],
  template: `
    <div class="cabecalho">
      <div>
        <h1>Funil</h1>
        <p class="muted">Arraste os cartões entre as etapas. Solte em “Descartar” ou “Perdida” para arquivar com motivo.</p>
      </div>
    </div>
    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }

    <div class="kanban" cdkDropListGroup>
      @for (e of colunas; track e.id) {
        <section class="coluna" [style.--cor]="e.cor">
          <header><span>{{ e.label }}</span><strong>{{ porEtapa(e.id).length }}</strong></header>
          <div class="cartoes" cdkDropList [id]="e.id" [cdkDropListData]="e.id" (cdkDropListDropped)="soltar($event)">
            @for (o of porEtapa(e.id); track o.id) {
              <article class="cartao" cdkDrag [cdkDragData]="o">
                <a [routerLink]="['/oportunidades', o.id]">
                  <strong>{{ o.orgao }}</strong>
                  <small class="muted">{{ o.uf }}{{ o.municipio ? ' · ' + o.municipio : '' }} · {{ o.modalidade || 'modalidade —' }} {{ o.numero_edital }}</small>
                  <p class="objeto">{{ o.objeto }}</p>
                  <div class="meta">
                    <span>{{ (o.valor_proposta ?? o.valor_estimado) | brl }}</span>
                    @if (prazo(o)) {
                      <span class="badge" [class.urgente]="urgente(o)" [title]="prazo(o) | data: true">{{ prazo(o) | prazo }}</span>
                    }
                  </div>
                  @if (o.acoes_pendentes) { <small class="muted">{{ o.acoes_pendentes }} ação(ões) pendente(s)</small> }
                </a>
              </article>
            }
          </div>
        </section>
      }
      <section class="coluna arquivo">
        <header><span>Arquivar</span></header>
        <div class="cartoes alvo" cdkDropList id="descartada" cdkDropListData="descartada" (cdkDropListDropped)="soltar($event)">Descartar</div>
        <div class="cartoes alvo perdida" cdkDropList id="perdida" cdkDropListData="perdida" (cdkDropListDropped)="soltar($event)">Perdida</div>
      </section>
    </div>

    <app-motivo-modal [aberto]="!!pendente()" [titulo]="pendente()?.etapa === 'perdida' ? 'Marcar como perdida' : 'Descartar oportunidade'"
      [rotulo]="pendente()?.etapa === 'perdida' ? 'Marcar perdida' : 'Descartar'"
      (confirmar)="confirmarArquivo($event)" (cancelar)="pendente.set(null)" />
  `,
})
export class FunilPage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  colunas = ETAPAS.filter((e) => e.ativa);
  itens = signal<Oportunidade[]>([]);
  erro = signal('');
  pendente = signal<{ o: Oportunidade; etapa: Etapa } | null>(null);
  prazo = prazoDe;

  async ngOnInit() {
    try {
      this.itens.set(await this.api.listar());
    } catch (e) {
      this.erro.set(msgErro(e));
    }
  }

  porEtapa(id: string) {
    return this.itens().filter((o) => o.etapa === id);
  }
  urgente(o: Oportunidade) {
    const d = diasAte(prazoDe(o));
    return d !== null && d <= 2;
  }

  soltar(ev: CdkDragDrop<any>) {
    const o = ev.item.data as Oportunidade;
    const destino = ev.container.data as Etapa;
    if (o.etapa === destino) return;
    if (destino === 'descartada' || destino === 'perdida') {
      this.pendente.set({ o, etapa: destino });
      return;
    }
    this.mover(o, destino);
  }

  async confirmarArquivo(motivo: string) {
    const p = this.pendente();
    this.pendente.set(null);
    if (p) await this.mover(p.o, p.etapa, motivo);
  }

  private async mover(o: Oportunidade, etapa: Etapa, motivo?: string) {
    const anterior = o.etapa;
    this.itens.update((l) => l.map((x) => (x.id === o.id ? { ...x, etapa } : x)).filter((x) => !['descartada', 'perdida'].includes(x.etapa)));
    try {
      await this.api.mudarEtapa(o.id, etapa, motivo);
      this.toast.show(`“${o.orgao}” → ${ETAPAS.find((e) => e.id === etapa)?.label}`);
    } catch (e) {
      this.itens.update((l) => [...l.filter((x) => x.id !== o.id), { ...o, etapa: anterior }]);
      this.toast.show(msgErro(e), 'erro');
    }
  }
}
