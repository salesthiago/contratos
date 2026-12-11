import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, msgErro, Toast } from '../core/api.service';
import { DataPipe } from '../core/format';
import { Acao, diasAte, etapaInfo } from '../core/models';

@Component({
  selector: 'app-acoes',
  imports: [FormsModule, RouterLink, DataPipe],
  template: `
    <div class="cabecalho">
      <div><h1>Ações</h1><p class="muted">Próximos passos de todas as oportunidades.</p></div>
      <label class="check"><input type="checkbox" [(ngModel)]="todas" (ngModelChange)="carregar()" /> mostrar concluídas</label>
    </div>
    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }
    <section class="card">
      @for (a of itens(); track a.id) {
        <div class="linha" [class.feita]="a.concluida">
          <input type="checkbox" [checked]="a.concluida" (change)="toggle(a)" [attr.aria-label]="'Concluir ' + a.titulo" />
          <a class="cresce" [routerLink]="['/oportunidades', a.oportunidade_id]">
            <strong>{{ a.titulo }}</strong>
            <small class="muted">{{ a.orgao }} · {{ etapa(a.etapa!).label }}</small>
          </a>
          <small [class.atrasada]="!a.concluida && atrasada(a)">{{ a.vencimento ? (a.vencimento | data: true) : 'sem data' }}</small>
        </div>
      } @empty { <p class="muted">Nenhuma ação.</p> }
    </section>
  `,
})
export class AcoesPage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  itens = signal<Acao[]>([]);
  erro = signal('');
  todas = false;
  etapa = etapaInfo;

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    try {
      this.itens.set(await this.api.listarAcoes(this.todas));
    } catch (e) {
      this.erro.set(msgErro(e));
    }
  }

  async toggle(a: Acao) {
    try {
      const n = await this.api.atualizarAcao(a.id, { concluida: !a.concluida });
      this.itens.update((l) => (this.todas ? l.map((x) => (x.id === a.id ? { ...x, ...n } : x)) : l.filter((x) => x.id !== a.id)));
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
  }

  atrasada(a: Acao) {
    const d = diasAte(a.vencimento);
    return d !== null && d < 0;
  }
}
