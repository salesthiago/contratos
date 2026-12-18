import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api, msgErro } from '../core/api.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  template: `
    <div class="login">
      <form class="card" (ngSubmit)="entrar()">
        <h1>HRL <span>Licitações</span></h1>
        <p class="muted">Painel de oportunidades e contratos públicos.</p>
        <label>E-mail
          <input type="email" name="email" [(ngModel)]="email" autocomplete="username" required autofocus />
        </label>
        <label>Senha
          <input type="password" name="senha" [(ngModel)]="senha" autocomplete="current-password" required />
        </label>
        @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }
        <button class="btn primario largo" [disabled]="carregando() || !email || !senha">{{ carregando() ? 'Entrando…' : 'Entrar' }}</button>
        <small class="muted">Esqueceu a senha? Peça ao administrador da sua empresa para redefini-la.</small>
      </form>
    </div>
  `,
})
export class LoginPage {
  private api = inject(Api);
  private router = inject(Router);
  email = '';
  senha = '';
  erro = signal('');
  carregando = signal(false);

  async entrar() {
    this.carregando.set(true);
    this.erro.set('');
    try {
      const s = await this.api.login(this.email, this.senha);
      this.router.navigate([s.usuario.deve_trocar_senha ? '/conta' : '/']);
    } catch (e) {
      this.erro.set(msgErro(e));
    } finally {
      this.carregando.set(false);
    }
  }
}
