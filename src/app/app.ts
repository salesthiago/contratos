import { Component, inject } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { Api, Toast } from './core/api.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    @if (mostrarMenu()) {
      <header class="topbar">
        <a class="marca" routerLink="/">HRL <span>Licitações</span></a>
        <nav>
          <a routerLink="/" routerLinkActive="ativo" [routerLinkActiveOptions]="{ exact: true }">Painel</a>
          <a routerLink="/triagem" routerLinkActive="ativo">Triagem</a>
          <a routerLink="/funil" routerLinkActive="ativo">Funil</a>
          <a routerLink="/oportunidades" routerLinkActive="ativo" [routerLinkActiveOptions]="{ exact: true }">Oportunidades</a>
          <a routerLink="/acoes" routerLinkActive="ativo">Ações</a>
          <a routerLink="/config" routerLinkActive="ativo">Importação PNCP</a>
        </nav>
        <div class="acoes-topo">
          <a class="btn primario" routerLink="/oportunidades/nova">+ Nova</a>
          <button class="btn link" (click)="sair()">Sair</button>
        </div>
      </header>
    }
    <main [class.sem-menu]="!mostrarMenu()">
      <router-outlet />
    </main>
    @if (toast.msg(); as m) {
      <div class="toast" [class.erro]="m.tipo === 'erro'" role="status">{{ m.texto }}</div>
    }
  `,
})
export class App {
  private router = inject(Router);
  private api = inject(Api);
  protected toast = inject(Toast);
  protected mostrarMenu = toSignal(
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map((e) => !(e as NavigationEnd).urlAfterRedirects.startsWith('/login'))),
    { initialValue: false },
  );

  async sair() {
    await this.api.logout().catch(() => null);
    this.router.navigate(['/login']);
  }
}
