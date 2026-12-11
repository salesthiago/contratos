import { HttpClient, HttpErrorResponse, HttpInterceptorFn, HttpParams } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, firstValueFrom, map, of, throwError } from 'rxjs';
import { Acao, ConfigImportacao, Dashboard, Importacao, Oportunidade } from './models';

@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  private base = '/api';

  login(senha: string) {
    return firstValueFrom(this.http.post(`${this.base}/auth/login`, { senha }));
  }
  logout() {
    return firstValueFrom(this.http.post(`${this.base}/auth/logout`, {}));
  }
  dashboard() {
    return firstValueFrom(this.http.get<Dashboard>(`${this.base}/dashboard`));
  }
  listar(filtros: { etapa?: string; q?: string; origem?: string; arquivadas?: boolean } = {}) {
    let p = new HttpParams();
    if (filtros.etapa) p = p.set('etapa', filtros.etapa);
    if (filtros.q) p = p.set('q', filtros.q);
    if (filtros.origem) p = p.set('origem', filtros.origem);
    if (filtros.arquivadas) p = p.set('arquivadas', '1');
    return firstValueFrom(this.http.get<Oportunidade[]>(`${this.base}/oportunidades`, { params: p }));
  }
  obter(id: number) {
    return firstValueFrom(this.http.get<Oportunidade>(`${this.base}/oportunidades/${id}`));
  }
  criar(dados: Partial<Oportunidade>) {
    return firstValueFrom(this.http.post<Oportunidade>(`${this.base}/oportunidades`, dados));
  }
  atualizar(id: number, dados: Partial<Oportunidade>) {
    return firstValueFrom(this.http.patch<Oportunidade>(`${this.base}/oportunidades/${id}`, dados));
  }
  excluir(id: number) {
    return firstValueFrom(this.http.delete(`${this.base}/oportunidades/${id}`));
  }
  mudarEtapa(id: number, etapa: string, motivo?: string) {
    return firstValueFrom(this.http.post<Oportunidade>(`${this.base}/oportunidades/${id}/etapa`, { etapa, motivo }));
  }
  registrarInteracao(id: number, dados: { tipo: string; direcao: string; assunto?: string; descricao?: string; data?: string }) {
    return firstValueFrom(this.http.post<Oportunidade>(`${this.base}/oportunidades/${id}/interacoes`, dados));
  }
  excluirInteracao(id: number) {
    return firstValueFrom(this.http.delete(`${this.base}/interacoes/${id}`));
  }
  criarAcao(id: number, dados: { titulo: string; vencimento?: string | null }) {
    return firstValueFrom(this.http.post<Oportunidade>(`${this.base}/oportunidades/${id}/acoes`, dados));
  }
  listarAcoes(todas = false) {
    return firstValueFrom(this.http.get<Acao[]>(`${this.base}/acoes`, { params: todas ? { todas: '1' } : {} }));
  }
  atualizarAcao(id: number, dados: Partial<Acao>) {
    return firstValueFrom(this.http.patch<Acao>(`${this.base}/acoes/${id}`, dados));
  }
  excluirAcao(id: number) {
    return firstValueFrom(this.http.delete(`${this.base}/acoes/${id}`));
  }
  consultarPncp(ref: string) {
    return firstValueFrom(this.http.get<Partial<Oportunidade> & { existente_id: number | null; situacao: string | null }>(
      `${this.base}/pncp/consultar`, { params: { ref } }));
  }
  importarPncp() {
    return firstValueFrom(this.http.post<{ analisados: number; compativeis: number; novos: number; erros: string[] }>(
      `${this.base}/pncp/importar`, {}));
  }
  importacoes() {
    return firstValueFrom(this.http.get<Importacao[]>(`${this.base}/importacoes`));
  }
  config() {
    return firstValueFrom(this.http.get<{ config: ConfigImportacao; padrao: ConfigImportacao }>(`${this.base}/configuracoes/importacao`));
  }
  salvarConfig(c: ConfigImportacao) {
    return firstValueFrom(this.http.put<{ config: ConfigImportacao; padrao: ConfigImportacao }>(`${this.base}/configuracoes/importacao`, c));
  }
}

/** Mensagem de erro amigável a partir da resposta da API. */
export function msgErro(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    return (e.error && typeof e.error === 'object' && 'erro' in e.error) ? String(e.error.erro)
      : e.status === 0 ? 'Sem conexão com o servidor.' : `Erro ${e.status}`;
  }
  return String((e as Error)?.message ?? e);
}

/** Avisos rápidos (toast) compartilhados entre as telas. */
@Injectable({ providedIn: 'root' })
export class Toast {
  readonly msg = signal<{ texto: string; tipo: 'ok' | 'erro' } | null>(null);
  private t?: ReturnType<typeof setTimeout>;
  show(texto: string, tipo: 'ok' | 'erro' = 'ok') {
    this.msg.set({ texto, tipo });
    clearTimeout(this.t);
    this.t = setTimeout(() => this.msg.set(null), 4000);
  }
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const router = inject(Router);
  return next(req).pipe(
    catchError((e: HttpErrorResponse) => {
      if (e.status === 401 && !req.url.includes('/auth/')) router.navigate(['/login']);
      return throwError(() => e);
    }),
  );
};

export const authGuard: CanActivateFn = () => {
  const http = inject(HttpClient);
  const router = inject(Router);
  return http.get('/api/auth/me').pipe(
    map(() => true),
    catchError(() => of(router.createUrlTree(['/login']))),
  );
};
