/**
 * Bus de eventos en proceso. El pipeline publica; la capa HTTP se suscribe y
 * los reenvía al panel por SSE. `core/` no conoce HTTP.
 */

import type { Conversation, Order, StoredMessage } from '../types/domain.js';

export type AppEvent =
  | { type: 'message'; conversationId: string; message: StoredMessage }
  | { type: 'conversation'; conversation: Conversation }
  | { type: 'order'; order: Order }
  | { type: 'typing'; conversationId: string; on: boolean }
  | { type: 'channel-status'; channel: string; ok: boolean; detail?: string }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string; data?: unknown };

type Listener = (event: AppEvent) => void;

class EventBus {
  #listeners = new Set<Listener>();
  /** Anillo de los últimos eventos, para que un panel recién abierto tenga contexto. */
  #recent: AppEvent[] = [];
  /** Lo mismo sin logs y numerado, para el panel que pregunta en vez de escuchar. */
  #paraPanel: Array<{ n: number; event: AppEvent }> = [];
  #n = 0;
  /** Cambia en cada arranque: un cursor de antes de reiniciar no sirve. */
  readonly #arranque = Date.now().toString(36);

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  emit(event: AppEvent): void {
    this.#recent.push(event);
    if (this.#recent.length > 200) this.#recent.shift();
    if (event.type !== 'log') {
      this.#paraPanel.push({ n: ++this.#n, event });
      if (this.#paraPanel.length > 500) this.#paraPanel.shift();
    }
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {
        // Un panel desconectado no debe romper el pipeline.
      }
    }
  }

  recent(): AppEvent[] {
    return [...this.#recent];
  }

  /**
   * Lo que pasó después de `cursor`. `perdido` es true cuando no se puede saber
   * (panel recién abierto, bot reiniciado, o estuvo dormido demasiado): ahí el
   * panel tiene que recargar en vez de seguir desde un hueco.
   */
  desde(cursor: string | undefined): { events: AppEvent[]; cursor: string; perdido: boolean } {
    const ahora = `${this.#arranque}.${this.#n}`;
    const [arranque, numero] = (cursor ?? '').split('.');
    const n = Number(numero);
    const primero = this.#paraPanel[0]?.n ?? this.#n + 1;
    if (arranque !== this.#arranque || !Number.isInteger(n) || n > this.#n || n < primero - 1) {
      return { events: [], cursor: ahora, perdido: true };
    }
    return { events: this.#paraPanel.filter((e) => e.n > n).map((e) => e.event), cursor: ahora, perdido: false };
  }

  get subscriberCount(): number {
    return this.#listeners.size;
  }
}

export const bus = new EventBus();

export function log(level: 'info' | 'warn' | 'error', message: string, data?: unknown): void {
  const line = `[${new Date().toISOString()}] ${level.toUpperCase()} ${message}`;
  if (level === 'error') console.error(line, data ?? '');
  else if (level === 'warn') console.warn(line, data ?? '');
  else console.log(line, data ?? '');
  bus.emit({ type: 'log', level, message, data });
}
