import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api, msgErro, Sessao, Toast } from '../core/api.service';
import { formatarCnpj } from '../core/models';

@Component({
  selector: 'app-conta',
  imports: [FormsModule],
  template: `
    <div class="cabecalho">
      <div><h1>Minha conta</h1><p class="muted">Seus dados de acesso.</p></div>
    </div>

    @if (s(); as s) {
      @if (s.usuario.deve_trocar_senha) {
        <p class="aviso bloco">Você entrou com uma senha provisória. Defina uma senha nova para continuar usando o sistema.</p>
      }

      <div class="grid2">
        <section class="card">
          <h2>Dados</h2>
          <form class="botoes-v" (ngSubmit)="salvarNome()">
            <label>Nome <input name="nome" [(ngModel)]="nome" required /></label>
            <label>E-mail <input [value]="s.usuario.email" disabled /></label>
            <label>Empresa <input [value]="s.empresa.razao_social + ' · ' + cnpj(s.empresa.cnpj)" disabled /></label>
            <label>Perfil <input [value]="perfil()" disabled /></label>
            <div class="botoes"><button class="btn" [disabled]="!nome.trim() || nome === s.usuario.nome">Salvar nome</button></div>
          </form>
        </section>

        <section class="card">
          <h2>Trocar senha</h2>
          <form class="botoes-v" (ngSubmit)="trocar()">
            <label>Senha atual
              <input type="password" name="atual" [(ngModel)]="atual" autocomplete="current-password" required />
            </label>
            <label>Nova senha
              <input type="password" name="nova" [(ngModel)]="nova" autocomplete="new-password" required />
            </label>
            <label>Repita a nova senha
              <input type="password" name="confirma" [(ngModel)]="confirma" autocomplete="new-password" required />
            </label>
            <small class="muted">Mínimo de 10 caracteres, com letras e números. Ao trocar, as sessões abertas em outros aparelhos são encerradas.</small>
            @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }
            <div class="botoes">
              <button class="btn primario" [disabled]="salvando() || !atual || !nova || nova !== confirma">
                {{ salvando() ? 'Salvando…' : 'Trocar senha' }}
              </button>
            </div>
            @if (nova && confirma && nova !== confirma) { <small class="erro-txt">As senhas não conferem.</small> }
          </form>
        </section>
      </div>
    }
  `,
})
export class ContaPage implements OnInit {
  private api = inject(Api);
  private toast = inject(Toast);
  private router = inject(Router);
  protected s = inject(Sessao).info;
  nome = '';
  atual = '';
  nova = '';
  confirma = '';
  erro = signal('');
  salvando = signal(false);
  cnpj = formatarCnpj;

  ngOnInit() {
    this.nome = this.s()?.usuario.nome ?? '';
  }

  perfil() {
    const u = this.s()?.usuario;
    if (!u) return '';
    return (u.papel === 'admin' ? 'Administrador da empresa' : 'Membro') + (u.super_admin ? ' · Administrador do sistema' : '');
  }

  async salvarNome() {
    try {
      await this.api.atualizarConta(this.nome);
      this.toast.show('Nome atualizado.');
    } catch (e) {
      this.toast.show(msgErro(e), 'erro');
    }
  }

  async trocar() {
    this.erro.set('');
    this.salvando.set(true);
    const eraProvisoria = !!this.s()?.usuario.deve_trocar_senha;
    try {
      await this.api.trocarSenha(this.atual, this.nova);
      this.atual = this.nova = this.confirma = '';
      this.toast.show('Senha alterada.');
      if (eraProvisoria) this.router.navigate(['/']);
    } catch (e) {
      this.erro.set(msgErro(e));
    } finally {
      this.salvando.set(false);
    }
  }
}
