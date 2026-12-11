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
        <p class="muted">Painel de oportunidades e contratos públicos da HRL - Soft Builders.</p>
        <label>Senha
          <input type="password" name="senha" [(ngModel)]="senha" autocomplete="current-password" required autofocus />
        </label>
        @if (erro()) { <p class="erro-txt">{{ erro() }}</p> }
        <button class="btn primario largo" [disabled]="carregando() || !senha">{{ carregando() ? 'Entrando…' : 'Entrar' }}</button>
      </form>
    </div>
  `,
})
export class LoginPage {
  private api = inject(Api);
  private router = inject(Router);
  senha = '';
  erro = signal('');
  carregando = signal(false);

  async entrar() {
    this.carregando.set(true);
    this.erro.set('');
    try {
      await this.api.login(this.senha);
      this.router.navigate(['/']);
    } catch (e) {
      this.erro.set(msgErro(e));
    } finally {
      this.carregando.set(false);
    }
  }
}
