import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, msgErro, Sessao, Toast } from '../core/api.service';
import { DataPipe } from '../core/format';
import { ConfigImportacao, Importacao } from '../core/models';

@Component({
  selector: 'app-config',
  imports: [FormsModule, DataPipe],
  template: `
    <div class="cabecalho">
      <div>
        <h1>Importação PNCP</h1>
        <p class="muted">Roda todo dia às 6h30 (Brasília) e cria em “Triagem” os editais com propostas abertas que casam com os seus CNAEs. Nada é duplicado; descartados não voltam.</p>
      </div>
      <button class="btn primario" (click)="rodar()" [disabled]="rodando()">{{ rodando() ? 'Consultando o PNCP…' : 'Rodar agora' }}</button>
    </div>
    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }
    @if (!admin()) { <p class="aviso">Só administradores da empresa podem alterar a configuração. Você pode consultar e rodar a importação.</p> }

    @if (c(); as c) {
      <form class="card form-grid" (ngSubmit)="salvar()">
        <label class="check span2"><input type="checkbox" name="ativo" [(ngModel)]="c.ativo" /> Importação diária ativa</label>

        <h2 class="span2">Fontes consultadas</h2>
        @for (f of c.fontes; track $index) {
          <div class="span2 linha-form">
            <select [name]="'mod' + $index" [(ngModel)]="f.modalidade">
              <option [ngValue]="8">Dispensa</option><option [ngValue]="6">Pregão eletrônico</option>
            </select>
            <input [name]="'uf' + $index" [(ngModel)]="f.uf" placeholder="UF (vazio = Brasil)" maxlength="2" />
            <label class="inline">páginas (50/pág.)<input [name]="'pg' + $index" type="number" min="1" max="20" [(ngModel)]="f.maxPaginas" /></label>
            <button type="button" class="btn link" (click)="c.fontes.splice($index, 1)" aria-label="Remover fonte">✕</button>
          </div>
        }
        <div class="span2"><button type="button" class="btn" (click)="c.fontes.push({ modalidade: 8, uf: 'GO', maxPaginas: 5 })">+ Fonte</button></div>

        <label>Valor máximo para “alta aderência” (R$)<input name="vmax" type="number" [(ngModel)]="c.valorMaximo" /></label>
        <label>Horizonte de busca (dias)<input name="hz" type="number" min="1" max="90" [(ngModel)]="c.diasHorizonte" /></label>

        <h2 class="span2">Termos (um por linha, no formato <code>termo | CNAE</code>)</h2>
        <label class="span2"><textarea name="termos" rows="10" [(ngModel)]="termosTxt"></textarea></label>
        <h2 class="span2">Exclusões (um por linha)</h2>
        <label class="span2"><textarea name="excl" rows="5" [(ngModel)]="exclTxt"></textarea></label>

        <div class="span2 botoes">
          <button type="button" class="btn link" (click)="restaurar()">Restaurar padrão</button>
          <button class="btn primario" [disabled]="salvando() || !admin()">{{ salvando() ? 'Salvando…' : 'Salvar configuração' }}</button>
        </div>
      </form>
    }

    <section class="card">
      <h2>Execuções</h2>
      <table>
        <thead><tr><th>Início</th><th>Origem</th><th class="num">Analisados</th><th class="num">Compatíveis</th><th class="num">Novos</th><th>Erros</th></tr></thead>
        <tbody>
          @for (i of hist(); track i.id) {
            <tr>
              <td>{{ i.iniciado_em | data: true }}</td><td>{{ i.origem === 'cron' ? 'diária' : 'manual' }}</td>
              <td class="num">{{ i.analisados }}</td><td class="num">{{ i.compativeis }}</td><td class="num"><strong>{{ i.novos }}</strong></td>
              <td class="pre erro-txt">{{ i.erros || '' }}</td>
            </tr>
          } @empty { <tr><td colspan="6" class="muted">Nenhuma execução ainda.</td></tr> }
        </tbody>
      </table>
    </section>
  `,
})
export class ConfigPage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  private sessao = inject(Sessao).info;
  admin = () => this.sessao()?.usuario.papel === 'admin';
  c = signal<ConfigImportacao | null>(null);
  padrao: ConfigImportacao | null = null;
  hist = signal<Importacao[]>([]);
  termosTxt = '';
  exclTxt = '';
  erro = signal('');
  salvando = signal(false);
  rodando = signal(false);

  async ngOnInit() {
    try {
      const r = await this.api.config();
      this.padrao = r.padrao;
      this.aplicar(r.config);
      this.hist.set(await this.api.importacoes());
    } catch (e) {
      this.erro.set(msgErro(e));
    }
  }

  private aplicar(c: ConfigImportacao) {
    this.c.set(structuredClone(c));
    this.termosTxt = c.termos.map((t) => `${t.termo} | ${t.cnae}`).join('\n');
    this.exclTxt = c.exclusoes.join('\n');
  }

  restaurar() {
    if (this.padrao) this.aplicar(this.padrao);
  }

  async salvar() {
    const c = this.c();
    if (!c) return;
    c.termos = this.termosTxt.split('\n').map((l) => l.split('|')).filter((p) => p[0]?.trim())
      .map(([termo, cnae]) => ({ termo: termo.trim(), cnae: (cnae ?? '').trim() }));
    c.exclusoes = this.exclTxt.split('\n').map((l) => l.trim()).filter(Boolean);
    c.fontes = c.fontes.map((f) => ({ ...f, uf: f.uf ? f.uf : null }));
    this.salvando.set(true);
    try {
      const r = await this.api.salvarConfig(c);
      this.aplicar(r.config);
      this.toast.show('Configuração salva.');
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    } finally {
      this.salvando.set(false);
    }
  }

  async rodar() {
    this.rodando.set(true);
    try {
      const r = await this.api.importarPncp();
      this.toast.show(`${r.novos} novas oportunidades em Triagem.`, r.erros.length ? 'erro' : 'ok');
      this.hist.set(await this.api.importacoes());
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    } finally {
      this.rodando.set(false);
    }
  }
}
