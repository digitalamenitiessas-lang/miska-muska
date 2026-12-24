/*
  LOS PAN DULCES SE ENCARGAN SOLO PARA EL 29, 30 O 31 (Agus, 24/12): "panes ahora
  actualizo el stock, pero sí pueden encargar para el 29/30 o 31". Para el día se
  venden si están prendidos en el panel; para otra fecha, nada más que esas tres.
*/
import type { Product } from '../types/domain.js';

export const DIAS_PAN_DULCE = ['2026-12-29', '2026-12-30', '2026-12-31'];
const HASTA = '2026-12-31';

const plano = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const esPanDulce = (p: Pick<Product, 'name'> | null | undefined): boolean =>
  !!p && /^pan dulce/.test(plano(p.name.trim()));

/** ¿Un pan dulce para esa fecha no se toma? El mismo día lo decide el stock. */
export const fechaMalDePanDulce = (fecha: string | null | undefined, hoy: string): boolean =>
  !!fecha && hoy <= HASTA && fecha > hoy && !DIAS_PAN_DULCE.includes(fecha);

const CUALQUIER_DIA =
  /\b(?:para |en )?(?:cualquier (?:otro )?dia|otro dia|otra fecha|el dia que (?:lo |los )?(?:necesites|quieras|prefieras|te quede bien)|la fecha que (?:lo |los )?(?:necesites|quieras|prefieras))(?: que (?:lo |los )?(?:necesites|quieras|prefieras))?/;
const DICE_CUANDO = /\b(?:29|30|31)\b/;

/** ¿Ofrece encargar un pan dulce para cualquier día? */
export function panDulceCualquierDia(texto: string, hoy: string): boolean {
  if (hoy > HASTA) return false;
  const t = plano(texto);
  return /\bpan(?:es)? dulces?\b/.test(t) && CUALQUIER_DIA.test(t) && !DICE_CUANDO.test(t.replace(/\$\s?[\d.]+/g, ''));
}

/** Último recurso: "para el día que quieras" pasa a ser la fecha posible. */
export function corregirDiaPanDulce(texto: string): string {
  return texto.replace(
    /\b(?:para |en )?(?:cualquier (?:otro )?d[ií]a|otro d[ií]a|otra fecha|el d[ií]a que (?:lo |los )?(?:necesites|quieras|prefieras|te quede bien)|la fecha que (?:lo |los )?(?:necesites|quieras|prefieras))(?: que (?:lo |los )?(?:necesites|quieras|prefieras))?/i,
    'para el 29, 30 o 31 de diciembre',
  );
}
