/*
  VENTA NOCTURNA DE NAVIDAD (pedido de Sofi, 21/12/2026).

  De noche el bot atiende pero no toma pedidos (ver `sePuedenTomarPedidos`).
  Para Navidad el local pidió lo contrario, hasta el miércoles 23 a la noche:
  "que todo lo que haya consultas de Navidad lo venda, pero que no comprometa
  stock hasta por lo menos 11 o 12 del mediodía sin antes una previa consulta".
  Hay publicidad en Facebook y quieren que lo que entra de noche se venda en el
  momento.

  Entonces, con el local cerrado y hasta la mañana del jueves 24:
  - un pedido con algo de la sección Navidad y Año Nuevo se toma y se cobra
    como siempre;
  - salvo que sea para la mañana siguiente antes de las 11 (o sin hora): eso
    compromete a quien entra a la mañana, así que no se confirma ni se cobra,
    y se avisa al local para que lo confirme.

  Se apaga solo: pasada la fecha, todo vuelve a ser como antes.
*/
import type { Product } from '../types/domain.js';
import { localMinutes, localToday } from '../store/db.js';
import { claveDeCategoria, primeraHora } from './rules.js';

/** Hasta cuándo dura: el jueves 24 cuando abre la franja de pedidos. */
export const VENTA_NOCTURNA_NAVIDAD_HASTA = new Date('2026-12-24T08:30:00-03:00');

/** Antes de esta hora de la mañana siguiente no se confirma nada de noche. */
export const HORA_MINIMA_MANANA = 11 * 60;

export const ventaNocturnaNavidadActiva = (at: Date = new Date()): boolean =>
  at < VENTA_NOCTURNA_NAVIDAD_HASTA;

export const esDeNavidad = (p: Pick<Product, 'category'> | undefined | null): boolean =>
  !!p && claveDeCategoria(p.category) === claveDeCategoria('Navidad y Año Nuevo');

/**
 * La mañana que se compromete con un pedido tomado ahora. A la noche es la de
 * mañana; de madrugada (antes del mediodía) es la de hoy.
 */
export function mananaQueSeCompromete(at: Date = new Date()): string {
  if (localMinutes(at) < 12 * 60) return localToday(at);
  return localToday(new Date(at.getTime() + 24 * 60 * 60 * 1000));
}

/**
 * Si un pedido nocturno para esa fecha y hora necesita que el local lo
 * confirme antes. true cuando es para antes de la mañana que se compromete
 * (ya pasó), o para esa misma mañana antes de las 11 o sin hora.
 */
export function comprometeLaManana(
  fecha: string | null | undefined,
  hora: string | null | undefined,
  at: Date = new Date(),
): boolean {
  const manana = mananaQueSeCompromete(at);
  if (!fecha) return true;
  if (fecha < manana) return true;
  if (fecha > manana) return false;
  const desde = primeraHora(hora);
  return desde === null || desde < HORA_MINIMA_MANANA;
}
