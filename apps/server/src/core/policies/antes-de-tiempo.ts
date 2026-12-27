/*
  OFRECE UN DÍA ANTES DE QUE HAYA (27/12/2026).

  Yanet mandó una foto y pidió dos "para mañana a la tarde". El local le contestó
  "para el martes podrías encargar". Ella preguntó "¿a la mañana?" y el bot le
  dijo "pasás cuando quieras entre las 8 y las 13:30 del LUNES 28", un día antes
  de lo que acababa de decir el local, y ella se iba de viaje.

  Dos casos, el mismo error:
    - se habla de pan dulce, que hay recién desde el martes 29 (policies/pan-dulce.ts);
    - el local ya dio un día en la charla y el bot ofrece uno anterior.

  "Hoy" no se mira: lo de hoy lo decide el stock y tiene sus propios controles.
*/
import { diaCorto, masDias, nombra } from './dias-cerrados.js';
import { DIAS_PAN_DULCE } from './pan-dulce.js';

interface Mensaje {
  direction: string;
  author?: string | null;
  text: string | null;
}

const plano = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const oraciones = (t: string): string[] => t.split(/\n+|(?<=[.!?])\s+/).filter((o) => o.trim());

const PAN_DULCE = /\bpan(?:es)? dulces?\b/;
const OTRO_PRODUCTO = /\b(?:box|budin\w*|tortas?|desayunos?|cookies?|alfajor\w*|chipa\w*|brownies?|muffins?|tabletas?|sorrentinos?)\b/;
const sinMini = (t: string): string => t.replace(/\bmini pan(?:es)? dulces?\b/g, '');

/** ¿De qué se está hablando? Manda el último mensaje que nombra un producto. */
function hablanDePanDulce(texto: string, charla: Mensaje[]): boolean {
  for (const t of [texto, ...charla.slice(-10).reverse().map((m) => m.text ?? '')].map((x) => sinMini(plano(x)))) {
    const pan = PAN_DULCE.test(t);
    const otro = OTRO_PRODUCTO.test(t);
    if (pan || otro) return pan && !otro;
  }
  return false;
}

/** El primer día que dio el local en sus últimos mensajes ("para el martes podrías encargar"), o null. */
export function diaQueDioElLocal(charla: Mensaje[], hoy: string): string | null {
  for (const m of charla.slice(-8).reverse()) {
    if (m.direction !== 'out' || m.author !== 'human' || !m.text) continue;
    for (const o of oraciones(m.text)) {
      const t = plano(o);
      if (o.includes('?') || /\bno\b/.test(t)) continue;
      if (!/\b(?:para|desde|recien|a partir)\b/.test(t) || !/\b(?:pod\w+|encarg\w*|tendr\w+|vamos a tener|hay|recien|a partir)\b/.test(t)) continue;
      for (let i = 1; i <= 6; i++) {
        const f = masDias(hoy, i);
        const semana = plano(diaCorto(f).split(' ')[0]!);
        if (nombra(t, f, hoy) || new RegExp(`\\b${semana}\\b(?!\\s+\\d)`).test(t)) return f;
      }
    }
  }
  return null;
}

const OFRECE = /\b(?:pas(?:as|a|ar|en|es)|retir\w*|busc\w*|encarg\w*|anot\w*|list[oa]s?|te espera\w*|qued(?:a|an|o)|te lo (?:llevamos|preparamos|guardamos))\b/;
const NIEGA = /\b(?:no|recien|tampoco|ni|cerrad\w*)\b/;

export interface AntesDeTiempo {
  oracion: string;
  dijo: string;
  desde: string;
  panDulce: boolean;
}

/** La oración que ofrece un día anterior al primero posible, o null. */
export function ofreceAntesDeTiempo(texto: string, charla: Mensaje[], hoy: string): AntesDeTiempo | null {
  const panDulce = hoy < DIAS_PAN_DULCE[0]! && hablanDePanDulce(texto, charla);
  const desde = panDulce ? DIAS_PAN_DULCE[0]! : diaQueDioElLocal(charla, hoy);
  if (!desde) return null;
  for (const o of oraciones(texto)) {
    const t = plano(o);
    if (!OFRECE.test(t) || NIEGA.test(t) || nombra(t, desde, hoy)) continue;
    for (let f = masDias(hoy, 1); f < desde; f = masDias(f, 1)) {
      if (nombra(t, f, hoy)) return { oracion: o.trim(), dijo: f, desde, panDulce };
    }
  }
  return null;
}

/** Último recurso: esa oración dice el primer día posible. */
export function corregirAntesDeTiempo(texto: string, charla: Mensaje[], hoy: string): string {
  let t = texto;
  for (let i = 0; i < 4; i++) {
    const mal = ofreceAntesDeTiempo(t, charla, hoy);
    if (!mal) break;
    t = t.replace(
      mal.oracion,
      mal.panDulce ? 'A partir del martes 29 tendremos pan dulce.' : `Se puede encargar a partir del ${diaCorto(mal.desde)}.`,
    );
  }
  return t;
}
