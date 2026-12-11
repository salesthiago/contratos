import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, msgErro, Toast } from '../core/api.service';
import { BrlPipe, DataPipe, PrazoPipe } from '../core/format';
import { ME_EPP, Oportunidade } from '../core/models';
import { MotivoModal } from '../shared/motivo-modal';

@Component({
  selector: 'app-triagem',
  imports: [RouterLink, BrlPipe, DataPipe, PrazoPipe, MotivoModal],
  template: `
    <div class="cabecalho">
      <div>
        <h1>Triagem</h1>
        <p class="muted">Oportunidades novas (importadas do PNCP ou cadastradas). Decida rápido: analisar ou descartar.</p>
      </div>
      <button class="btn" (click)="importar()" [disabled]="importando()">{{ importando() ? 'Consultando o PNCP…' : 'Buscar no PNCP agora' }}</button>
    </div>
    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }

    @for (o of itens(); track o.id) {
      <article class="card triagem-item">
        <div class="cresce">
          <div class="tags">
            @if (o.aderencia) { <span class="tag" [class.verde]="o.aderencia === 'alta'">Aderência {{ o.aderencia }}</span> }
            <span class="tag">{{ meEpp(o.me_epp) }}</span>
            @if (o.cnae) { <span class="tag">CNAE {{ o.cnae }}</span> }
            @if (o.origem === 'pncp_auto') { <span class="tag">PNCP automático</span> }
          </div>
          <h3><a [routerLink]="['/oportunidades', o.id]">{{ o.orgao }}</a></h3>
          <p class="muted">{{ o.uf }}{{ o.municipio ? ' · ' + o.municipio : '' }} · {{ o.modalidade }} {{ o.numero_edital }}
            @if (o.plataforma) { · {{ o.plataforma }} }</p>
          <p>{{ o.objeto }}</p>
          <p>
            <strong>{{ o.valor_estimado | brl }}</strong>
            @if (o.data_fim_propostas) { · propostas até {{ o.data_fim_propostas | data: true }} ({{ o.data_fim_propostas | prazo }}) }
          </p>
          @if (o.link_pncp) { <a [href]="o.link_pncp" target="_blank" rel="noopener">Abrir no PNCP ↗</a> }
        </div>
        <div class="botoes-v">
          <button class="btn primario" (click)="analisar(o)">Analisar</button>
          <button class="btn perigo-claro" (click)="descartando.set(o)">Descartar</button>
        </div>
      </article>
    } @empty {
      @if (!carregando()) { <p class="muted card">Nada para triar. A importação diária roda às 6h30.</p> }
    }

    <app-motivo-modal [aberto]="!!descartando()" (confirmar)="descartar($event)" (cancelar)="descartando.set(null)" />
  `,
})
export class TriagemPage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  itens = signal<Oportunidade[]>([]);
  carregando = signal(true);
  importando = signal(false);
  erro = signal('');
  descartando = signal<Oportunidade | null>(null);
  meEpp = (v: string) => ME_EPP[v] ?? v;

  async ngOnInit() {
    await this.carregar();
  }

  async carregar() {
    try {
      const l = await this.api.listar({ etapa: 'novo' });
      // alta aderência primeiro, depois prazo mais próximo
      l.sort((a, b) => (a.aderencia === 'alta' ? 0 : 1) - (b.aderencia === 'alta' ? 0 : 1)
        || (a.data_fim_propostas ?? '9').localeCompare(b.data_fim_propostas ?? '9'));
      this.itens.set(l);
    } catch (e) {
      this.erro.set(msgErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  async analisar(o: Oportunidade) {
    try {
      await this.api.mudarEtapa(o.id, 'analise');
      this.itens.update((l) => l.filter((x) => x.id !== o.id));
      this.toast.show('Movida para “Em análise”.');
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
  }

  async descartar(motivo: string) {
    const o = this.descartando();
    this.descartando.set(null);
    if (!o) return;
    try {
      await this.api.mudarEtapa(o.id, 'descartada', motivo);
      this.itens.update((l) => l.filter((x) => x.id !== o.id));
      this.toast.show('Descartada.');
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
  }

  async importar() {
    this.importando.set(true);
    try {
      const r = await this.api.importarPncp();
      this.toast.show(`${r.analisados} analisados, ${r.compativeis} compatíveis, ${r.novos} novos.` + (r.erros.length ? ' Houve erros — veja em Importação PNCP.' : ''), r.erros.length ? 'erro' : 'ok');
      await this.carregar();
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    } finally {
      this.importando.set(false);
    }
  }
}
