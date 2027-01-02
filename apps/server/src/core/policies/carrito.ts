/*
  DE 13 A 16 NO ESTÁ CERRADO: ATIENDE EL CARRITO (monitor, 2/1/2027).

  Una clienta avisó que no llegaba a las 13:30 y preguntó si podía retirar su mini
  torta "antes de las 14". "Entre las 13:30 y las 16 el local está cerrado,
  lamentablemente", le contestó el bot, y ella se despidió. De lunes a sábado en
  esa franja se vende y se retira por el carrito de adelante (el local, 21/12:
  "sii podes retirarlo del carrito!").
*/
import { esDiaCerrado } from './dias-cerrados.js';
import { horarioEspecial } from './horario-especial.js';
import { esDomingo } from './rules.js';

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

const TRAMO = /\b13(?::?[03]0)?\b[^.!?\n]{0,20}\b(?:a|y|hasta)\b[^.!?\n]{0,8}\b16(?::00)?\b/;
const CERRADO = /\bcerrad[oa]s?\b|\bcerramos\b|\bno (?:abrimos|atendemos|estamos|abre|atiende)\b/;
const REABRE =
  /\b(?:reabrimos|reabre|volvemos a abrir|abrimos de nuevo|abre de nuevo)\b[^.!?\n]{0,25}\b16\b|\b16\b[^.!?\n]{0,35}\b(?:reabrimos|reabre|volvemos a abrir|abrimos de nuevo|abre de nuevo)\b/;
const OTRO_DIA = /\b(?:domingos?|feriados?|manana)\b/;
/** "De 8 a 13:30 y de 16 a 21:30" es el horario entero, no un cartel de cerrado. */
const HORARIO_ENTERO = /\b8(?::00)?\b[^.!?\n]{0,20}\b13:30\b[^.!?\n]{0,20}\b16(?::00)?\b[^.!?\n]{0,20}\b21:30\b/;

export const HAY_CARRITO =
  'De 13 a 16 atendemos por el carrito de adelante, así que también podés pasar a retirar en ese horario 🙌🏼';

const partir = (texto: string): string[] => texto.split(/(\n+|(?<=[.!?])\s+)/);

/** Las oraciones que lo dan por cerrado (`cierra`) y las que solo se olvidan del carrito. */
function malas(texto: string, hoy: string): Array<{ k: number; cierra: boolean }> {
  if (esDomingo(hoy) || esDiaCerrado(hoy) || horarioEspecial(hoy)) return [];
  const nombraElCarrito = /\bcarrito\b/.test(plano(texto));
  return partir(texto).flatMap((parte, k): Array<{ k: number; cierra: boolean }> => {
    if (k % 2) return [];
    const t = plano(parte);
    if (/\bcarrito\b/.test(t) || OTRO_DIA.test(t) || HORARIO_ENTERO.test(t)) return [];
    if (TRAMO.test(t) && CERRADO.test(t)) return [{ k, cierra: true }];
    return REABRE.test(t) && /\b13\b/.test(t) && !nombraElCarrito ? [{ k, cierra: false }] : [];
  });
}

/** La oración que da por cerrado el mediodía sin contar el carrito, o null. */
export function cierraElMediodia(texto: string, hoy: string): string | null {
  const [mala] = malas(texto, hoy);
  return mala ? partir(texto)[mala.k]!.trim() : null;
}

/** Último recurso: la que dice cerrado se cambia por la del carrito; a la otra se le suma. */
export function corregirMediodia(texto: string, hoy: string): string {
  const mal = malas(texto, hoy);
  if (!mal.length) return texto;
  return partir(texto)
    .map((x, k) => {
      const esta = mal.find((m) => m.k === k);
      if (!esta) return x;
      const aviso = k === mal[0]!.k ? HAY_CARRITO : '';
      return esta.cierra ? aviso : `${x} ${aviso}`.trim();
    })
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
