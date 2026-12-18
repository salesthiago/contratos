export type Etapa =
  | 'novo' | 'analise' | 'esclarecimento' | 'proposta' | 'disputa' | 'habilitacao'
  | 'ganha' | 'contrato' | 'perdida' | 'descartada';

export const ETAPAS: { id: Etapa; label: string; cor: string; ativa: boolean }[] = [
  { id: 'novo', label: 'Novo', cor: '#64748b', ativa: true },
  { id: 'analise', label: 'Em análise', cor: '#2563eb', ativa: true },
  { id: 'esclarecimento', label: 'Esclarecimento', cor: '#7c3aed', ativa: true },
  { id: 'proposta', label: 'Proposta enviada', cor: '#0891b2', ativa: true },
  { id: 'disputa', label: 'Sessão/disputa', cor: '#d97706', ativa: true },
  { id: 'habilitacao', label: 'Habilitação', cor: '#ca8a04', ativa: true },
  { id: 'ganha', label: 'Ganha', cor: '#16a34a', ativa: true },
  { id: 'contrato', label: 'Contrato assinado', cor: '#15803d', ativa: true },
  { id: 'perdida', label: 'Perdida', cor: '#dc2626', ativa: false },
  { id: 'descartada', label: 'Descartada', cor: '#9ca3af', ativa: false },
];

export function etapaInfo(id: string) {
  return ETAPAS.find((e) => e.id === id) ?? ETAPAS[0];
}

export const ME_EPP: Record<string, string> = {
  exclusivo: 'Exclusivo ME/EPP',
  exclusivo_parcial: 'Itens exclusivos ME/EPP',
  cota: 'Cota reservada ME/EPP',
  nao: 'Sem benefício ME/EPP',
  nao_informado: 'ME/EPP não informado',
};

export const TIPOS_INTERACAO: Record<string, string> = {
  nota: 'Anotação',
  email: 'E-mail',
  esclarecimento: 'Pedido de esclarecimento',
  proposta: 'Proposta',
  documento: 'Documento',
  ligacao: 'Ligação',
  sessao: 'Sessão pública',
  resultado: 'Resultado',
  sistema: 'Sistema',
};

export interface Interacao {
  id: number;
  oportunidade_id: number;
  tipo: string;
  direcao: 'enviado' | 'recebido' | 'interno';
  assunto: string | null;
  descricao: string | null;
  data: string;
}

export interface Acao {
  id: number;
  oportunidade_id: number;
  titulo: string;
  vencimento: string | null;
  concluida: boolean;
  concluida_em: string | null;
  orgao?: string;
  etapa?: Etapa;
}

export interface Oportunidade {
  id: number;
  numero_controle_pncp: string | null;
  orgao: string;
  cnpj_orgao: string | null;
  uf: string | null;
  municipio: string | null;
  modalidade: string | null;
  numero_edital: string | null;
  processo: string | null;
  objeto: string | null;
  valor_estimado: string | number | null;
  valor_proposta: string | number | null;
  valor_contratado: string | number | null;
  data_publicacao: string | null;
  data_abertura_propostas: string | null;
  data_fim_propostas: string | null;
  data_sessao: string | null;
  me_epp: string;
  link_pncp: string | null;
  link_sistema: string | null;
  plataforma: string | null;
  contato_nome: string | null;
  contato_email: string | null;
  contato_telefone: string | null;
  etapa: Etapa;
  prioridade: 'alta' | 'media' | 'baixa';
  aderencia: 'alta' | 'media' | 'baixa' | null;
  cnae: string | null;
  motivo_descarte: string | null;
  observacoes: string | null;
  origem: 'manual' | 'pncp_auto';
  created_at: string;
  updated_at: string;
  acoes_pendentes?: number;
  proxima_acao?: string | null;
  interacoes?: Interacao[];
  acoes?: Acao[];
}

export interface Importacao {
  id: number;
  origem: string;
  iniciado_em: string;
  finalizado_em: string | null;
  analisados: number;
  compativeis: number;
  novos: number;
  erros: string | null;
}

export interface Dashboard {
  porEtapa: { etapa: Etapa; qtd: number; valor: number }[];
  prazos: Oportunidade[];
  acoes: Acao[];
  triagem: number;
  ultimaImportacao: Importacao | null;
  recentes: (Interacao & { orgao: string })[];
}

export interface ConfigImportacao {
  ativo: boolean;
  fontes: { modalidade: number; uf: string | null; maxPaginas: number }[];
  termos: { termo: string; cnae: string }[];
  exclusoes: string[];
  valorMaximo: number;
  diasHorizonte: number;
}

export function prazoDe(o: Pick<Oportunidade, 'data_sessao' | 'data_fim_propostas'>): string | null {
  return o.data_sessao ?? o.data_fim_propostas;
}

/** Dias inteiros até a data (negativo = já passou). */
export function diasAte(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.floor(ms / 86400000);
}

export type Papel = 'admin' | 'membro';

export interface SessaoInfo {
  usuario: { id: number; nome: string; email: string; papel: Papel; super_admin: boolean; deve_trocar_senha: boolean };
  empresa: { id: number; cnpj: string; razao_social: string; nome_fantasia: string | null };
}

export interface Usuario {
  id: number;
  empresa_id: number;
  nome: string;
  email: string;
  papel: Papel;
  super_admin: boolean;
  ativo: boolean;
  deve_trocar_senha: boolean;
  ultimo_acesso: string | null;
  created_at: string;
}

export interface Empresa {
  id: number;
  cnpj: string;
  razao_social: string;
  nome_fantasia: string | null;
  ativo: boolean;
  created_at: string;
  usuarios_ativos?: number;
  oportunidades?: number;
}

export function formatarCnpj(c: string | null | undefined): string {
  const d = (c ?? '').replace(/\D/g, '');
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : (c ?? '');
}
