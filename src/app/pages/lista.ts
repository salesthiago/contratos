import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Api, msgErro } from '../core/api.service';
import { BrlPipe, DataPipe, PrazoPipe } from '../core/format';
import { ETAPAS, etapaInfo, Oportunidade, prazoDe } from '../core/models';

@Component({
  selector: 'app-lista',
  imports: [FormsModule, RouterLink, BrlPipe, DataPipe, PrazoPipe],
  template: `
    <div class="cabecalho">
      <h1>Oportunidades</h1>
      <a class="btn primario" routerLink="/oportunidades/nova">+ Nova oportunidade</a>
    </div>
    <form class="filtros card" (ngSubmit)="aplicar()">
      <input name="q" [(ngModel)]="q" placeholder="Buscar órgão, objeto, município, nº do edital…" />
      <select name="etapa" [(ngModel)]="etapa" (ngModelChange)="aplicar()">
        <option value="">Todas em andamento</option>
        @for (e of etapas; track e.id) { <option [value]="e.id">{{ e.label }}</option> }
      </select>
      <select name="origem" [(ngModel)]="origem" (ngModelChange)="aplicar()">
        <option value="">Qualquer origem</option>
        <option value="manual">Cadastro manual</option>
        <option value="pncp_auto">PNCP automático</option>
      </select>
      <label class="check"><input type="checkbox" name="arq" [(ngModel)]="arquivadas" (ngModelChange)="aplicar()" /> incluir descartadas/perdidas</label>
      <button class="btn">Buscar</button>
    </form>
    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }

    <div class="tabela-wrap card">
      <table>
        <thead>
          <tr><th>Órgão</th><th>Objeto</th><th>Modalidade</th><th>Etapa</th><th class="num">Valor</th><th>Prazo</th><th>Ações</th></tr>
        </thead>
        <tbody>
          @for (o of itens(); track o.id) {
            <tr (click)="abrir(o)" class="clicavel">
              <td><strong>{{ o.orgao }}</strong><br /><small class="muted">{{ o.uf }}{{ o.municipio ? ' · ' + o.municipio : '' }}</small></td>
              <td class="objeto-col">{{ o.objeto }}</td>
              <td>{{ o.modalidade }}<br /><small class="muted">{{ o.numero_edital }}</small></td>
              <td><span class="etapa-tag" [style.--cor]="etapaInfo(o.etapa).cor">{{ etapaInfo(o.etapa).label }}</span></td>
              <td class="num">{{ (o.valor_proposta ?? o.valor_estimado) | brl }}</td>
              <td>@if (prazo(o)) { {{ prazo(o) | data }}<br /><small class="muted">{{ prazo(o) | prazo }}</small> } @else { — }</td>
              <td>{{ o.acoes_pendentes || '—' }}</td>
            </tr>
          } @empty {
            <tr><td colspan="7" class="muted">{{ carregando() ? 'Carregando…' : 'Nenhuma oportunidade encontrada.' }}</td></tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class ListaPage implements OnInit {
  private api = inject(Api);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  etapas = ETAPAS;
  etapaInfo = etapaInfo;
  prazo = prazoDe;
  itens = signal<Oportunidade[]>([]);
  carregando = signal(true);
  erro = signal('');
  q = '';
  etapa = '';
  origem = '';
  arquivadas = false;

  ngOnInit() {
    const p = this.route.snapshot.queryParamMap;
    this.etapa = p.get('etapa') ?? '';
    this.q = p.get('q') ?? '';
    this.aplicar();
  }

  async aplicar() {
    this.carregando.set(true);
    try {
      this.itens.set(await this.api.listar({ etapa: this.etapa, q: this.q, origem: this.origem, arquivadas: this.arquivadas }));
      this.erro.set('');
    } catch (e) {
      this.erro.set(msgErro(e));
    } finally {
      this.carregando.set(false);
    }
  }

  abrir(o: Oportunidade) {
    this.router.navigate(['/oportunidades', o.id]);
  }
}
