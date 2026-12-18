import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, msgErro, Sessao, Toast } from '../core/api.service';
import { DataPipe } from '../core/format';
import { Empresa, formatarCnpj } from '../core/models';

@Component({
  selector: 'app-empresas',
  imports: [FormsModule, DataPipe],
  template: `
    <div class="cabecalho">
      <div>
        <h1>Empresas</h1>
        <p class="muted">Cada empresa tem os próprios usuários, oportunidades e importação do PNCP. Uma não enxerga os dados da outra.</p>
      </div>
    </div>

    @if (criada(); as c) {
      <div class="aviso bloco">
        <p><strong>{{ c.empresa }}</strong> cadastrada. Acesso do administrador: <strong>{{ c.email }}</strong> · senha provisória <code>{{ c.senha }}</code></p>
        <p class="muted">A senha aparece só agora; envie por um canal seguro. A importação automática do PNCP da empresa começa desligada até ela revisar os termos.</p>
        <div class="botoes"><button class="btn" (click)="copiar(c.senha)">Copiar senha</button><button class="btn link" (click)="criada.set(null)">Fechar</button></div>
      </div>
    }

    <section class="card">
      <h2>Nova empresa</h2>
      <form class="form-grid" (ngSubmit)="criar()">
        <label>CNPJ <input name="cnpj" [(ngModel)]="nova.cnpj" placeholder="00.000.000/0000-00" required /></label>
        <label>Razão social <input name="razao" [(ngModel)]="nova.razao_social" required /></label>
        <label>Nome fantasia (opcional) <input name="fantasia" [(ngModel)]="nova.nome_fantasia" /></label>
        <span></span>
        <label>Nome do administrador <input name="adminNome" [(ngModel)]="nova.adminNome" required /></label>
        <label>E-mail do administrador <input name="adminEmail" type="email" [(ngModel)]="nova.adminEmail" required /></label>
        <div class="span2 botoes">
          <button class="btn primario" [disabled]="salvando() || !nova.cnpj || !nova.razao_social || !nova.adminNome || !nova.adminEmail">
            {{ salvando() ? 'Cadastrando…' : 'Cadastrar empresa' }}
          </button>
        </div>
      </form>
    </section>

    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }

    <section class="card tabela-wrap">
      <table>
        <thead><tr><th>Empresa</th><th>CNPJ</th><th>Usuários ativos</th><th>Oportunidades</th><th>Desde</th><th>Situação</th><th></th></tr></thead>
        <tbody>
          @for (e of itens(); track e.id) {
            <tr [class.feita]="!e.ativo">
              <td>{{ e.razao_social }} @if (e.id === sessao()?.empresa?.id) { <span class="tag">sua</span> }</td>
              <td>{{ cnpj(e.cnpj) }}</td>
              <td>{{ e.usuarios_ativos }}</td>
              <td>{{ e.oportunidades }}</td>
              <td><small>{{ e.created_at | data }}</small></td>
              <td>@if (e.ativo) { <span class="tag verde">ativa</span> } @else { <span class="tag">inativa</span> }</td>
              <td>
                @if (e.id !== sessao()?.empresa?.id) {
                  <button class="btn link" (click)="alternar(e)">{{ e.ativo ? 'Desativar' : 'Reativar' }}</button>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </section>
  `,
})
export class EmpresasPage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  protected sessao = inject(Sessao).info;
  itens = signal<Empresa[]>([]);
  erro = signal('');
  salvando = signal(false);
  criada = signal<{ empresa: string; email: string; senha: string } | null>(null);
  nova = { cnpj: '', razao_social: '', nome_fantasia: '', adminNome: '', adminEmail: '' };
  cnpj = formatarCnpj;

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    try {
      this.itens.set(await this.api.empresas());
    } catch (e) {
      this.erro.set(msgErro(e));
    }
  }

  async criar() {
    this.salvando.set(true);
    try {
      const r = await this.api.criarEmpresa({
        cnpj: this.nova.cnpj,
        razao_social: this.nova.razao_social,
        nome_fantasia: this.nova.nome_fantasia || undefined,
        admin: { nome: this.nova.adminNome, email: this.nova.adminEmail },
      });
      this.criada.set({ empresa: r.empresa.razao_social, email: r.usuario.email, senha: r.senha_provisoria });
      this.nova = { cnpj: '', razao_social: '', nome_fantasia: '', adminNome: '', adminEmail: '' };
      await this.carregar();
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    } finally {
      this.salvando.set(false);
    }
  }

  async alternar(e: Empresa) {
    if (e.ativo && !confirm(`Desativar ${e.razao_social}? Todos os usuários dela perdem o acesso (os dados são mantidos).`)) return;
    try {
      await this.api.atualizarEmpresa(e.id, { ativo: !e.ativo });
      await this.carregar();
    } catch (err) {
      this.toast.show(msgErro(err), 'erro');
    }
  }

  async copiar(t: string) {
    await navigator.clipboard?.writeText(t).catch(() => null);
    this.toast.show('Senha copiada.');
  }
}
