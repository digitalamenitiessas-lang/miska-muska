/*
  DECIR QUE HOY NO HAY ALGO QUE ESTÁ PRENDIDO (monitor, 29/12).

  Una clienta quería pagar el Box Popurrí Navideño y pasarlo a buscar en un
  rato. "Hoy no nos queda 🙈 pero lo podés encargar para otro día", le contestó
  el bot, con el box prendido en el catálogo. Cinco minutos después se lo
  ofreció para hoy.

  La oración casi nunca nombra al producto ("hoy no nos queda"), así que si no
  nombra ninguno se busca en la charla el último mensaje del bot que hable de
  UN solo producto. Es una deducción: por eso se rehace el mensaje pidiéndole
  que mire de nuevo, y nunca se corrige a mano.
*/
import type { Product } from '../types/domain.js';

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const NO_HAY =
  /\bhoy (?:ya )?no (?:(?:nos|me|te) )?(?:quedan?|hay|tenemos|tengo)\b|\b(?:ya )?no (?:(?:nos|me) )?(?:quedan?|hay|tenemos)\b[^.!?\n]{0,60}\bhoy\b|\bno (?:nos|me) quedan?\b|\bse (?:nos )?(?:agoto|agotaron|termino|terminaron|acabo|acabaron)\b/;
/** Lo que falta no es el producto: lugar, turno, envío, cadete. */
const DE_OTRA_COSA =
  /\b(?:lugar|lugares|mesas?|reservas?|turnos?|cupos?|envios?|cadetes?|delivery|promo\w*|descuentos?|fotos?|imagen|horarios?|clases?|cursos?)\b/;
/** Palabras con las que se nombra mercadería. */
const MERCADERIA =
  /\b(?:box|caja|cajita|cookies?|galletas?|galletitas?|brownies?|cuadrados?|tortas?|tartas?|mini ?tortas?|muffins?|budin(?:es)?|pan(?:es)? dulces?|alfajor(?:es)?|tabletas?|desayunos?|helados?|potes?|chipas?|sanguch\w*|sandwich\w*|chocotortas?|velas?|velitas?|conitos?|cheesecakes?|lemon|matilda|sorrentinos?|cafe\w*|franui|macarons?|roll\w*|croissants?|medialunas?)\b/;

/** "La de Oreo hoy no nos queda": es una variante, no lo último que se habló. */
const LA_DE = /\b(?:el|la|los|las|es[ae]s?|est[ae]s?|ning\w+) de \w+/;

/** "La kinder hoy no nos queda": lo mismo, sin el "de". */
const LA_TAL = /\b(?:el|la|los|las) (?!que\b)\w+/;

/** Los productos nombrados por su nombre entero. "Cookie nutella y oreo" no es también "Cookie nutella". */
function nombrados(texto: string, products: Product[]): Product[] {
  let resto = ` ${plano(texto)} `;
  const hallados: Product[] = [];
  for (const p of [...products].sort((a, b) => b.name.length - a.name.length)) {
    const n = plano(p.name);
    if (n.length < 6 || !n.includes(' ')) continue;
    const en = resto.indexOf(n);
    if (en < 0 || /[a-z0-9]/.test(resto[en - 1] ?? '') || /[a-z0-9]/.test(resto[en + n.length] ?? '')) continue;
    hallados.push(p);
    resto = resto.split(n).join(' # ');
  }
  return hallados;
}

export interface NegadoQueHay {
  producto: Product;
  /** false: se dedujo de la charla, la oración no lo nombra. */
  nombrado: boolean;
}

/**
 * Lo que el mensaje dice que hoy no hay y figura disponible.
 * `charla`: los mensajes anteriores, del más viejo al más nuevo.
 */
export function niegaLoQueHay(
  texto: string,
  charla: Array<{ deLaClienta: boolean; texto: string }>,
  products: Product[],
): NegadoQueHay[] {
  const salen: NegadoQueHay[] = [];
  const sumar = (producto: Product, nombrado: boolean) => {
    if (producto.availableToday && !salen.some((s) => s.producto.id === producto.id)) {
      salen.push({ producto, nombrado });
    }
  };
  for (const oracion of texto.split(/\n+|(?<=[.!?])\s+|,?\s+pero\s+|;|—/i)) {
    const o = plano(oracion);
    const no = o.match(NO_HAY);
    if (!no || o.includes('?')) continue;
    // "Tenemos la nutella, la kinder hoy no nos queda": lo de antes de la coma sí hay.
    // Pero "la tableta de pistacho, lamentablemente hoy no nos queda" sí la nombra.
    const trozos = o.slice(0, no.index).split(/,| y (?=el |la |los |las )/);
    let antes = trozos.pop() ?? '';
    if (trozos.length && !MERCADERIA.test(antes) && !LA_DE.test(antes) && !LA_TAL.test(antes)) antes = `${trozos.pop()},${antes}`;
    const parte = antes + o.slice(no.index);
    if (DE_OTRA_COSA.test(parte)) continue;
    const suyos = nombrados(parte, products);
    if (suyos.length) {
      for (const p of suyos) sumar(p, true);
      continue;
    }
    // Nombra mercadería que no está con su nombre entero: no se adivina cuál es.
    if (MERCADERIA.test(parte) || LA_DE.test(parte) || LA_TAL.test(antes) || salen.length) continue;
    for (let i = charla.length - 1; i >= 0 && i >= charla.length - 12; i--) {
      const m = charla[i]!;
      const ps = nombrados(m.texto, products);
      if (m.deLaClienta) {
        // Preguntó por otra cosa después: el "no nos queda" es de eso.
        if (!ps.length && MERCADERIA.test(plano(m.texto))) break;
        if (!ps.length) continue;
      } else if (!ps.length) {
        if (MERCADERIA.test(plano(m.texto))) break;
        continue;
      }
      if (ps.length === 1) sumar(ps[0]!, false);
      break;
    }
  }
  return salen;
}
