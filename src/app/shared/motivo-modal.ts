import { Component, input, output, signal, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';

/** Modal para registrar o motivo ao descartar ou marcar como perdida. */
@Component({
  selector: 'app-motivo-modal',
  imports: [FormsModule],
  template: `
    @if (aberto()) {
      <div class="modal-fundo" (click)="cancelar.emit()">
        <form class="modal card" (click)="$event.stopPropagation()" (ngSubmit)="confirmar.emit(motivo())">
          <h2>{{ titulo() }}</h2>
          <label>Motivo
            <textarea name="motivo" rows="3" [ngModel]="motivo()" (ngModelChange)="motivo.set($event)"
              placeholder="Ex.: exige atestado que ainda não temos; valor inviável; fora dos CNAEs…" autofocus></textarea>
          </label>
          <div class="sugestoes">
            @for (s of sugestoes; track s) {
              <button type="button" class="chip" (click)="motivo.set(s)">{{ s }}</button>
            }
          </div>
          <div class="botoes">
            <button type="button" class="btn" (click)="cancelar.emit()">Cancelar</button>
            <button class="btn perigo">{{ rotulo() }}</button>
          </div>
        </form>
      </div>
    }
  `,
})
export class MotivoModal {
  aberto = input(false);
  titulo = input('Descartar oportunidade');
  rotulo = input('Descartar');
  confirmar = output<string>();
  cancelar = output<void>();
  motivo = signal('');
  sugestoes = [
    'Objeto fora dos CNAEs',
    'Exige atestado de capacidade técnica que não temos',
    'Valor ou porte incompatível',
    'Prazo insuficiente',
    'Exige presença física / execução local',
    'Não é exclusivo ME/EPP',
  ];

  constructor() {
    effect(() => {
      if (this.aberto()) this.motivo.set('');
    });
  }
}
