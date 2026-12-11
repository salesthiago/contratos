import { Pipe, PipeTransform } from '@angular/core';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Sao_Paulo' });
const dth = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });

@Pipe({ name: 'brl' })
export class BrlPipe implements PipeTransform {
  transform(v: unknown): string {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    return Number.isFinite(n) ? brl.format(n) : '—';
  }
}

@Pipe({ name: 'data' })
export class DataPipe implements PipeTransform {
  transform(v: string | null | undefined, comHora = false): string {
    if (!v) return '—';
    const d = new Date(v);
    return isNaN(d.getTime()) ? '—' : (comHora ? dth : dt).format(d);
  }
}

@Pipe({ name: 'prazo' })
export class PrazoPipe implements PipeTransform {
  transform(v: string | null | undefined): string {
    if (!v) return '';
    const dias = Math.floor((new Date(v).getTime() - Date.now()) / 86400000);
    if (dias < -1) return `encerrado há ${-dias} dias`;
    if (dias < 0) return 'encerrou';
    if (dias === 0) return 'hoje';
    if (dias === 1) return 'amanhã';
    return `em ${dias} dias`;
  }
}

/** Converte ISO para o valor de <input type="datetime-local"> no horário de Brasília. */
export function isoParaInput(v: string | null | undefined): string {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d.getTime())) return '';
  const br = new Date(d.getTime() - 3 * 3600000);
  return br.toISOString().slice(0, 16);
}

/** Converte o valor de <input type="datetime-local"> (Brasília) para ISO com fuso. */
export function inputParaIso(v: string | null | undefined): string | null {
  if (!v) return null;
  return `${v.length === 16 ? v + ':00' : v}-03:00`;
}
