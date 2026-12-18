import { Component, inject, input, OnInit, signal, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api, msgErro, Toast } from '../core/api.service';
import { inputParaIso, isoParaInput } from '../core/format';
import { ETAPAS, ME_EPP, Oportunidade } from '../core/models';

type Campos = Record<string, string>;

const DATAS = ['data_abertura_propostas', 'data_fim_propostas', 'data_sessao'];
const TEXTO = ['numero_controle_pncp', 'orgao', 'cnpj_orgao', 'uf', 'municipio', 'modalidade', 'numero_edital', 'processo', 'objeto',
  'valor_estimado', 'valor_proposta', 'valor_contratado', 'me_epp', 'link_pncp', 'link_sistema', 'plataforma', 'contato_nome',
  'contato_email', 'contato_telefone', 'etapa', 'prioridade', 'aderencia', 'cnae', 'observacoes', ...DATAS];

@Component({
  selector: 'app-form',
  imports: [FormsModule, RouterLink],
  template: `
    <div class="cabecalho">
      <h1>{{ id() ? 'Editar oportunidade' : 'Nova oportunidade' }}</h1>
      <a class="btn link" [routerLink]="id() ? ['/oportunidades', id()] : ['/oportunidades']">Cancelar</a>
    </div>

    @if (!id()) {
      <section class="card">
        <h2>Preencher pelo PNCP</h2>
        <p class="muted">Cole o link do edital no PNCP (pncp.gov.br/app/editais/…) ou o número de controle (CNPJ-1-SEQUENCIAL/ANO). Para dispensas recebidas só por e-mail, preencha manualmente abaixo.</p>
        <form class="linha-form" (ngSubmit)="buscarPncp()">
          <input name="ref" [(ngModel)]="ref" placeholder="https://pncp.gov.br/app/editais/00000000000000/2026/25" />
          <button class="btn" [disabled]="!ref || buscando()">{{ buscando() ? 'Consultando…' : 'Buscar' }}</button>
        </form>
        @if (existente()) {
          <p class="aviso">Essa contratação já está cadastrada. <a [routerLink]="['/oportunidades', existente()]">Abrir oportunidade</a></p>
        }
        @if (situacao()) { <p class="muted">Situação no PNCP: {{ situacao() }}</p> }
      </section>
    }

    <form class="card form-grid" (ngSubmit)="salvar()">
      <h2 class="span2">Dados da contratação</h2>
      <label class="span2">Órgão *<input name="orgao" [(ngModel)]="f['orgao']" required /></label>
      <label>CNPJ do órgão<input name="cnpj" [(ngModel)]="f['cnpj_orgao']" /></label>
      <div class="dupla">
        <label>UF<input name="uf" [(ngModel)]="f['uf']" maxlength="2" /></label>
        <label>Município<input name="mun" [(ngModel)]="f['municipio']" /></label>
      </div>
      <label>Modalidade
        <input name="mod" [(ngModel)]="f['modalidade']" list="modalidades" />
        <datalist id="modalidades">
          <option value="Dispensa de Licitação"></option><option value="Dispensa Eletrônica"></option>
          <option value="Pregão - Eletrônico"></option><option value="Concorrência - Eletrônica"></option><option value="Inexigibilidade"></option>
        </datalist>
      </label>
      <div class="dupla">
        <label>Nº do edital<input name="ned" [(ngModel)]="f['numero_edital']" placeholder="25/2026" /></label>
        <label>Processo<input name="proc" [(ngModel)]="f['processo']" /></label>
      </div>
      <label class="span2">Objeto<textarea name="obj" rows="3" [(ngModel)]="f['objeto']"></textarea></label>

      <label>Valor estimado (R$)<input name="ve" type="number" step="0.01" [(ngModel)]="f['valor_estimado']" /></label>
      <label>Valor da nossa proposta (R$)<input name="vp" type="number" step="0.01" [(ngModel)]="f['valor_proposta']" /></label>
      <label>Abertura das propostas<input name="dap" type="datetime-local" [(ngModel)]="f['data_abertura_propostas']" /></label>
      <label>Fim do recebimento de propostas<input name="dfp" type="datetime-local" [(ngModel)]="f['data_fim_propostas']" /></label>
      <label>Sessão pública / disputa<input name="ds" type="datetime-local" [(ngModel)]="f['data_sessao']" /></label>
      <label>Benefício ME/EPP
        <select name="me" [(ngModel)]="f['me_epp']">
          @for (k of meEppKeys; track k) { <option [value]="k">{{ meEpp[k] }}</option> }
        </select>
      </label>

      <h2 class="span2">Links e contato</h2>
      <label>Link no PNCP<input name="lp" [(ngModel)]="f['link_pncp']" /></label>
      <label>Link da plataforma de disputa<input name="ls" [(ngModel)]="f['link_sistema']" /></label>
      <label>Nº de controle PNCP<input name="ncp" [(ngModel)]="f['numero_controle_pncp']" /></label>
      <label>Plataforma<input name="plat" [(ngModel)]="f['plataforma']" placeholder="Compras.gov.br, BLL, BNC, e-mail…" /></label>
      <label>Contato (agente de contratação)<input name="cn" [(ngModel)]="f['contato_nome']" /></label>
      <label>E-mail do órgão<input name="ce" type="email" [(ngModel)]="f['contato_email']" /></label>
      <label>Telefone<input name="ct" [(ngModel)]="f['contato_telefone']" /></label>

      <h2 class="span2">Acompanhamento</h2>
      <label>Etapa
        <select name="etapa" [(ngModel)]="f['etapa']">
          @for (e of etapas; track e.id) { <option [value]="e.id">{{ e.label }}</option> }
        </select>
      </label>
      <div class="dupla">
        <label>Prioridade
          <select name="pri" [(ngModel)]="f['prioridade']"><option value="alta">Alta</option><option value="media">Média</option><option value="baixa">Baixa</option></select>
        </label>
        <label>Aderência
          <select name="ad" [(ngModel)]="f['aderencia']"><option value="">—</option><option value="alta">Alta</option><option value="media">Média</option><option value="baixa">Baixa</option></select>
        </label>
      </div>
      <label>CNAE que cobre o objeto<input name="cnae" [(ngModel)]="f['cnae']" placeholder="62.01-5-02" /></label>
      <label class="span2">Observações<textarea name="obs" rows="3" [(ngModel)]="f['observacoes']"></textarea></label>

      @if (erro()) { <p class="erro-txt span2">{{ erro() }}</p> }
      <div class="span2 botoes">
        <button class="btn primario" [disabled]="salvando() || !f['orgao']">{{ salvando() ? 'Salvando…' : 'Salvar' }}</button>
      </div>
    </form>
  `,
})
export class FormPage implements OnInit {
  private api = inject(Api);
  private router = inject(Router);
  private toast = inject(Toast);
  private cdr = inject(ChangeDetectorRef);
  id = input<string>();
  etapas = ETAPAS;
  meEpp = ME_EPP;
  meEppKeys = Object.keys(ME_EPP);
  f: Campos = { etapa: 'analise', prioridade: 'media', me_epp: 'nao_informado', aderencia: '' };
  ref = '';
  buscando = signal(false);
  salvando = signal(false);
  erro = signal('');
  existente = signal<number | null>(null);
  situacao = signal<string | null>(null);

  async ngOnInit() {
    if (this.id()) {
      try {
        this.preencher(await this.api.obter(Number(this.id())));
      } catch (e) {
        this.erro.set(msgErro(e));
      }
    }
  }

  private preencher(o: Partial<Oportunidade>) {
    const novo: Campos = { ...this.f };
    for (const k of TEXTO) {
      const v = (o as any)[k];
      if (v === undefined) continue;
      novo[k] = DATAS.includes(k) ? isoParaInput(v) : v == null ? '' : String(v);
    }
    this.f = novo;
    // app sem zone.js: após um await, avisa o Angular que o formulário mudou
    this.cdr.markForCheck();
  }

  async buscarPncp() {
    this.buscando.set(true);
    this.erro.set('');
    this.existente.set(null);
    try {
      const d = await this.api.consultarPncp(this.ref);
      this.existente.set(d.existente_id);
      this.situacao.set(d.situacao ?? null);
      this.preencher(d);
      this.toast.show('Dados carregados do PNCP. Revise antes de salvar.');
    } catch (e) {
      this.erro.set(msgErro(e));
    } finally {
      this.buscando.set(false);
    }
  }

  async salvar() {
    this.salvando.set(true);
    this.erro.set('');
    const dados: Record<string, unknown> = {};
    for (const k of TEXTO) {
      const v = this.f[k];
      if (v === undefined) continue;
      dados[k] = DATAS.includes(k) ? inputParaIso(v) : v === '' ? null : v;
    }
    try {
      const o = this.id() ? await this.api.atualizar(Number(this.id()), dados as any) : await this.api.criar({ ...dados, origem: 'manual' } as any);
      this.toast.show('Oportunidade salva.');
      this.router.navigate(['/oportunidades', o.id]);
    } catch (e) {
      this.erro.set(msgErro(e));
    } finally {
      this.salvando.set(false);
    }
  }
}
