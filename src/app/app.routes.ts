import { Routes } from '@angular/router';
import { adminGuard, authGuard, superAdminGuard } from './core/api.service';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login').then((m) => m.LoginPage), title: 'Entrar — HRL Licitações' },
  {
    path: '',
    canActivate: [authGuard],
    children: [
      { path: '', loadComponent: () => import('./pages/painel').then((m) => m.PainelPage), title: 'Painel — HRL Licitações' },
      { path: 'triagem', loadComponent: () => import('./pages/triagem').then((m) => m.TriagemPage), title: 'Triagem — HRL Licitações' },
      { path: 'funil', loadComponent: () => import('./pages/funil').then((m) => m.FunilPage), title: 'Funil — HRL Licitações' },
      { path: 'oportunidades', loadComponent: () => import('./pages/lista').then((m) => m.ListaPage), title: 'Oportunidades — HRL Licitações' },
      { path: 'oportunidades/nova', loadComponent: () => import('./pages/form').then((m) => m.FormPage), title: 'Nova oportunidade — HRL Licitações' },
      { path: 'oportunidades/:id/editar', loadComponent: () => import('./pages/form').then((m) => m.FormPage), title: 'Editar — HRL Licitações' },
      { path: 'oportunidades/:id', loadComponent: () => import('./pages/detalhe').then((m) => m.DetalhePage), title: 'Oportunidade — HRL Licitações' },
      { path: 'acoes', loadComponent: () => import('./pages/acoes').then((m) => m.AcoesPage), title: 'Ações — HRL Licitações' },
      { path: 'config', loadComponent: () => import('./pages/config').then((m) => m.ConfigPage), title: 'Importação PNCP — HRL Licitações' },
      { path: 'conta', loadComponent: () => import('./pages/conta').then((m) => m.ContaPage), title: 'Minha conta — HRL Licitações' },
      { path: 'usuarios', canActivate: [adminGuard], loadComponent: () => import('./pages/usuarios').then((m) => m.UsuariosPage), title: 'Usuários — HRL Licitações' },
      { path: 'empresas', canActivate: [superAdminGuard], loadComponent: () => import('./pages/empresas').then((m) => m.EmpresasPage), title: 'Empresas — HRL Licitações' },
    ],
  },
  { path: '**', redirectTo: '' },
];
