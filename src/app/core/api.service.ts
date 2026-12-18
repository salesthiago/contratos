import { HttpClient, HttpErrorResponse, HttpInterceptorFn, HttpParams } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, firstValueFrom, map, of, throwError } from 'rxjs';
import { Acao, ConfigImportacao, Dashboard, Empresa, Importacao, Oportunidade, Papel, SessaoInfo, Usuario } from './models';

/** Usuário e empresa da sessão atual (preenchido pelo authGuard e pelo login). */
@Injectable({ providedIn: 'root' })
export class Sessao {
  readonly info = signal<SessaoInfo | null>(null);
}

@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  private base = '/api';

  private sessao = inject(Sessao);

  async login(email: string, senha: string) {
    const s = await firstValueFrom(this.http.post<SessaoInfo>(`${this.base}/auth/login`, { email, senha }));
    this.sessao.info.set(s);
    return s;
  }
  async logout() {
    await firstValueFrom(this.http.post(`${this.base}/auth/logout`, {}));
    this.sessao.info.set(null);
  }
  async trocarSenha(atual: string, nova: string) {
    const s = await firstValueFrom(this.http.post<SessaoInfo>(`${this.base}/conta/senha`, { atual, nova }));
    this.sessao.info.set(s);
    return s;
  }
  async atualizarConta(nome: string) {
    const s = await firstValueFrom(this.http.patch<SessaoInfo>(`${this.base}/conta`, { nome }));
    this.sessao.info.set(s);
    return s;
  }
  usuarios() {
    return firstValueFrom(this.http.get<Usuario[]>(`${this.base}/usuarios`));
  }
  criarUsuario(dados: { nome: string; email: string; papel: Papel }) {
    return firstValueFrom(this.http.post<{ usuario: Usuario; senha_provisoria: string }>(`${this.base}/usuarios`, dados));
  }
  atualizarUsuario(id: number, dados: Partial<Pick<Usuario, 'nome' | 'papel' | 'ativo'>>) {
    return firstValueFrom(this.http.patch<Usuario>(`${this.base}/usuarios/${id}`, dados));
  }
  redefinirSenha(id: number) {
    return firstValueFrom(this.http.post<{ senha_provisoria: string }>(`${this.base}/usuarios/${id}/redefinir-senha`, {}));
  }
  empresas() {
    return firstValueFrom(this.http.get<Empresa[]>(`${this.base}/empresas`));
  }
  criarEmpresa(dados: { cnpj: string; razao_social: string; nome_fantasia?: string; admin: { nome: string; email: string } }) {
    return firstValueFrom(this.http.post<{ empresa: Empresa; usuario: Usuario; senha_provisoria: string }>(`${this.base}/empresas`, dados));
  }
  atualizarEmpresa(id: number, dados: Partial<Pick<Empresa, 'razao_social' | 'nome_fantasia' | 'ativo'>>) {
    return firstValueFrom(this.http.patch<Empresa>(`${this.base}/empresas/${id}`, dados));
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
  const sessao = inject(Sessao);
  return next(req).pipe(
    catchError((e: HttpErrorResponse) => {
      if (e.status === 401 && !req.url.includes('/auth/')) {
        sessao.info.set(null);
        router.navigate(['/login']);
      }
      if (e.status === 403 && sessao.info()?.usuario.deve_trocar_senha) router.navigate(['/conta']);
      return throwError(() => e);
    }),
  );
};

/** Exige sessão; com senha provisória, só deixa abrir "Minha conta". */
export const authGuard: CanActivateFn = (_route, state) => {
  const http = inject(HttpClient);
  const router = inject(Router);
  const sessao = inject(Sessao);
  return http.get<SessaoInfo>('/api/auth/me').pipe(
    map((s) => {
      sessao.info.set(s);
      if (s.usuario.deve_trocar_senha && !state.url.startsWith('/conta')) return router.createUrlTree(['/conta']);
      return true;
    }),
    catchError(() => of(router.createUrlTree(['/login']))),
  );
};

export const adminGuard: CanActivateFn = () => {
  const s = inject(Sessao).info();
  return s?.usuario.papel === 'admin' ? true : inject(Router).createUrlTree(['/']);
};

export const superAdminGuard: CanActivateFn = () => {
  const s = inject(Sessao).info();
  return s?.usuario.super_admin ? true : inject(Router).createUrlTree(['/']);
};
