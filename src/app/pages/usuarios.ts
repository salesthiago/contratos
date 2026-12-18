import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, msgErro, Sessao, Toast } from '../core/api.service';
import { DataPipe } from '../core/format';
import { Papel, Usuario } from '../core/models';

@Component({
  selector: 'app-usuarios',
  imports: [FormsModule, DataPipe],
  template: `
    <div class="cabecalho">
      <div>
        <h1>Usuários</h1>
        <p class="muted">Quem acessa as oportunidades de {{ sessao()?.empresa?.razao_social }}. Cada usuário só vê os dados desta empresa.</p>
      </div>
    </div>

    @if (senhaGerada(); as g) {
      <div class="aviso bloco">
        <p><strong>Senha provisória de {{ g.email }}:</strong> <code>{{ g.senha }}</code></p>
        <p class="muted">Ela aparece só agora. Envie ao usuário por um canal seguro; no primeiro acesso ele será obrigado a trocá-la.</p>
        <div class="botoes"><button class="btn" (click)="copiar(g.senha)">Copiar</button><button class="btn link" (click)="senhaGerada.set(null)">Fechar</button></div>
      </div>
    }

    <section class="card">
      <h2>Novo usuário</h2>
      <form class="linha-form" (ngSubmit)="criar()">
        <input name="nome" [(ngModel)]="novo.nome" placeholder="Nome" required />
        <input name="email" type="email" [(ngModel)]="novo.email" placeholder="E-mail" required />
        <select name="papel" [(ngModel)]="novo.papel">
          <option value="membro">Membro</option>
          <option value="admin">Administrador</option>
        </select>
        <button class="btn primario" [disabled]="!novo.nome.trim() || !novo.email.trim()">Adicionar</button>
      </form>
      <small class="muted">Membro: usa o painel. Administrador: também gerencia usuários e a importação do PNCP.</small>
    </section>

    @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }

    <section class="card tabela-wrap">
      <table>
        <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Situação</th><th>Último acesso</th><th></th></tr></thead>
        <tbody>
          @for (u of itens(); track u.id) {
            <tr [class.feita]="!u.ativo">
              <td>{{ u.nome }} @if (u.id === sessao()?.usuario?.id) { <span class="tag">você</span> }</td>
              <td>{{ u.email }}</td>
              <td>
                <select [ngModel]="u.papel" (ngModelChange)="mudarPapel(u, $event)" [attr.aria-label]="'Perfil de ' + u.nome">
                  <option value="membro">Membro</option>
                  <option value="admin">Administrador</option>
                </select>
              </td>
              <td>
                @if (!u.ativo) { <span class="tag">inativo</span> }
                @else if (u.deve_trocar_senha) { <span class="tag">senha provisória</span> }
                @else { <span class="tag verde">ativo</span> }
              </td>
              <td><small>{{ u.ultimo_acesso ? (u.ultimo_acesso | data: true) : 'nunca' }}</small></td>
              <td>
                <div class="botoes">
                  <button class="btn link" (click)="redefinir(u)">Redefinir senha</button>
                  @if (u.id !== sessao()?.usuario?.id) {
                    <button class="btn link" (click)="alternarAtivo(u)">{{ u.ativo ? 'Desativar' : 'Reativar' }}</button>
                  }
                </div>
              </td>
            </tr>
          } @empty { <tr><td colspan="6" class="muted">Nenhum usuário.</td></tr> }
        </tbody>
      </table>
    </section>
  `,
})
export class UsuariosPage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  protected sessao = inject(Sessao).info;
  itens = signal<Usuario[]>([]);
  erro = signal('');
  senhaGerada = signal<{ email: string; senha: string } | null>(null);
  novo: { nome: string; email: string; papel: Papel } = { nome: '', email: '', papel: 'membro' };

  ngOnInit() {
    this.carregar();
  }

  async carregar() {
    try {
      this.itens.set(await this.api.usuarios());
    } catch (e) {
      this.erro.set(msgErro(e));
    }
  }

  async criar() {
    try {
      const r = await this.api.criarUsuario(this.novo);
      this.senhaGerada.set({ email: r.usuario.email, senha: r.senha_provisoria });
      this.novo = { nome: '', email: '', papel: 'membro' };
      await this.carregar();
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
  }

  async mudarPapel(u: Usuario, papel: Papel) {
    try {
      await this.api.atualizarUsuario(u.id, { papel });
      this.toast.show('Perfil atualizado.');
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
    await this.carregar();
  }

  async alternarAtivo(u: Usuario) {
    if (u.ativo && !confirm(`Desativar ${u.nome}? Ele perde o acesso imediatamente.`)) return;
    try {
      await this.api.atualizarUsuario(u.id, { ativo: !u.ativo });
      await this.carregar();
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
  }

  async redefinir(u: Usuario) {
    if (!confirm(`Gerar nova senha provisória para ${u.nome}? A senha atual deixa de funcionar.`)) return;
    try {
      const r = await this.api.redefinirSenha(u.id);
      this.senhaGerada.set({ email: u.email, senha: r.senha_provisoria });
      await this.carregar();
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
  }

  async copiar(t: string) {
    await navigator.clipboard?.writeText(t).catch(() => null);
    this.toast.show('Senha copiada.');
  }
}
