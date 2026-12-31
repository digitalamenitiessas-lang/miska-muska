/*
  LOS ERRORES DEL 31/12 A LA MAÑANA (monitor).

  1. SIN TACC. "Lo que sí tenemos sin TACC es la Cookie red velvet ($4.500)": la
     sin TACC sale $6.200. El bot lo había escrito bien y lo bajó el control de
     precios, que leyó "Cookie red velvet" y comparó con la común.
  2. LA CANTIDAD. "Te puedo dejar abonado 2?" y el pedido se cargó por uno: la
     clienta pagó $30.000 y tuvo que transferir de nuevo.
  3. EL DÍA. Dijo tres veces "para hoy" y se lo volvió a preguntar.
  4. EL ENVÍO PROPIO. "Perfecto, lo llevamos a Yerba Buena sin problema", con el
     alias, sin que el local confirmara cadete ni costo.
  5. "EL BOX". Preguntan cuánto sale el box, un 31 de diciembre, y se ofrecen
     solo los de desayuno.
*/
import type { Product } from '../types/domain.js';
import type { PrecioMal } from './precios.js';

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

interface Mensaje {
  direction: string;
  author?: string;
  text: string | null;
  createdAt?: string;
}

/* ─────────────── 1. sin TACC ─────────────── */

const escapar = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CON_GLUTEN = /\b(?:normal(?:es)?|comun(?:es)?|con tacc|con gluten|no (?:es|son|tiene) sin tacc)\b/;

/** El producto y su versión sin TACC, cuando existen los dos. */
function paresSinTacc(products: Product[]): { comun: Product; sin: Product }[] {
  const pares: { comun: Product; sin: Product }[] = [];
  for (const sin of products) {
    const n = plano(sin.name);
    if (!n.endsWith(' sin tacc')) continue;
    const comun = products.find((p) => plano(p.name) === n.slice(0, -' sin tacc'.length));
    if (comun) pares.push({ comun, sin });
  }
  return pares;
}

/** Saca los avisos de precio que son en realidad el precio de la versión sin TACC. */
export function sinLosDeSinTacc<T extends PrecioMal>(mal: T[], texto: string, products: Product[]): T[] {
  if (!/\bsin tacc\b/.test(plano(texto))) return mal;
  const pares = paresSinTacc(products);
  return mal.filter((m) => !pares.some((p) => p.comun.name === m.producto && p.sin.price === m.dijo));
}

/** "Sin TACC tenemos la Cookie red velvet ($4.500)": ese es el precio de la común. */
export function preciosSinTaccMal(texto: string, products: Product[]): PrecioMal[] {
  const mal: PrecioMal[] = [];
  const pares = paresSinTacc(products).filter((p) => p.sin.price !== p.comun.price);
  texto.split('\n').forEach((crudo, linea) => {
    for (const oracion of crudo.split(/(?<=[.!?])\s+/)) {
      const o = plano(oracion);
      if (!/\bsin tacc\b/.test(o) || CON_GLUTEN.test(o)) continue;
      for (const { comun, sin } of pares) {
        const re = new RegExp(`${escapar(plano(comun.name))}(?: sin tacc)?[^\\p{L}\\p{N}$]*(?:(?:sale|a|cuesta|esta)\\s+)?(\\$ ?\\d[\\d.]*\\d)`, 'u');
        const m = o.match(re);
        if (!m || Number(m[1]!.replace(/\D/g, '')) !== comun.price) continue;
        const escrito = [...oracion.matchAll(/\$\s?\d[\d.]*\d/g)].map((x) => x[0]).find((x) => Number(x.replace(/\D/g, '')) === comun.price);
        if (escrito) mal.push({ producto: sin.name, dijo: comun.price, catalogo: sin.price, escrito, linea });
      }
    }
  });
  return mal;
}

/* ─────────────── 2. la cantidad ─────────────── */

const NUMEROS: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6 };
const N = '(dos|tres|cuatro|cinco|seis|[2-9])';
const CANTIDADES = [
  // "2 box", "dos cajas", "2 popurrí"
  new RegExp(`(?<![\\d/.,:$] ?)\\b${N} (?:box|boxes|cajas?|cajitas?|popurris?|degustacion(?:es)?)\\b`),
  // "son dos", "serían 2", "que sean dos"
  new RegExp(`\\b(?:son|serian|sean|van a ser) ${N}(?= por fa|[.,!?]|$)`),
  // "dejar abonado 2?", "quiero dos", "encargar 2 por favor"
  new RegExp(`\\b(?:abon\\w+|pag\\w+|quiero|queria|quisiera|encarg\\w+|reserv\\w+|llevo|llevaria|pido|pedir\\w*) ${N}(?= por fa|[.,!?]|$)`),
];

/** Los box que la clienta pidió, si dijo cuántos en sus últimos mensajes. Vale lo último que dijo. */
export function cantidadDeBoxQueDijo(charla: Mensaje[]): { cantidad: number; cita: string } | null {
  const suyos = charla.filter((m) => m.direction === 'in' && m.text).slice(-8);
  for (const m of suyos.reverse()) {
    const t = plano(m.text ?? '');
    if (/\b(?:solo|solamente|nomas) (?:un|uno|una|1)\b|\b(?:un|uno|1) solo\b|\b(?:mejor|al final|quiero|dame|serian?) (?:un|uno|1)\b(?: box| popurri| degustacion|[.,!?]|$)/.test(t)) return null;
    for (const re of CANTIDADES) {
      const hit = t.match(re);
      if (hit) return { cantidad: NUMEROS[hit[1]!] ?? Number(hit[1]), cita: (m.text ?? '').trim().replace(/\s+/g, ' ').slice(0, 120) };
    }
  }
  return null;
}

/* ─────────────── 3. el día ─────────────── */

const PREGUNTA_EL_DIA =
  /\bpara (?:que dia|cuando|que fecha)\b|\bcuando (?:lo|la|los|las) (?:necesitas|queres|retiras)\b|\bpara hoy\b[^.?!]{0,25}\bo\b[^.?!]{0,25}\b(?:otro dia|otra fecha|manana)\b/;
const DIJO_HOY = /\b(?:para|es|seria|seria para|todo) (?:hoy|ahora)\b|\bhoy mismo\b|^(?:para )?hoy\b[.! ]*$/;

/** Le pregunta para qué día, y ella ya dijo que es para hoy (en los últimos mensajes de hoy). */
export function repreguntaElDia(texto: string, charla: Mensaje[], ahora: Date = new Date()): string | null {
  const pregunta = texto
    .split(/\n+|(?<=[.!?])\s+/)
    .find((o) => o.includes('?') && PREGUNTA_EL_DIA.test(plano(o)) && !/\b(?:disponibles?|encargar)\b/.test(plano(o)));
  if (!pregunta) return null;
  const desde = ahora.getTime() - 3 * 3_600_000;
  const suyos = charla
    .slice(-16)
    .filter((m) => m.direction === 'in' && m.text && (!m.createdAt || Date.parse(m.createdAt) >= desde));
  for (const m of suyos.reverse()) {
    const t = plano(m.text ?? '');
    // Una pregunta ("tenés para hoy?") o si nombró otro día: no lo dejó dicho.
    if (/\b(?:manana|mnn|mñn|otro dia|lunes|martes|miercoles|viernes|sabado|domingo|enero)\b/.test(t)) return null;
    if (DIJO_HOY.test(t) && !/\bpara hoy ?\?|\b(?:tenes|tienen|tendri\w*|hay|queda\w*)\b/.test(t)) return pregunta.trim();
  }
  return null;
}

/* ─────────────── 4. el envío con nuestro cadete ─────────────── */

const LO_DA_POR_HECHO =
  /\b(?:te |se )?l[oa]s? (?:llevamos|enviamos|mandamos|acercamos)\b[^.?!\n]{0,60}\b(?:sin problemas?|sin drama)\b|\b(?:perfecto|dale|claro|listo|genial|buenisimo)\b[,! ]+(?:te |se )?l[oa]s? (?:llevamos|enviamos|mandamos|acercamos)\b/;
const LO_DEJA_A_CONFIRMAR = /\b(?:consult\w+|confirm(?:o|amos|en|an)|cheque\w+|averigu\w+|podemos|se puede|uber)\b/;

/** "Lo llevamos a Yerba Buena sin problema": da por hecho el envío. */
export function daPorHechoElEnvio(texto: string): string | null {
  return (
    texto
      .split(/\n+|(?<=[.!?])\s+/)
      .find((o) => !o.includes('?') && LO_DA_POR_HECHO.test(plano(o)) && !LO_DEJA_A_CONFIRMAR.test(plano(o)))
      ?.trim() ?? null
  );
}

/** Alguien del local ya le habló del envío o le pasó los datos para pagar. */
export const elLocalYaVioElEnvio = (charla: Mensaje[], alias?: string | null): boolean =>
  charla.some((m) => {
    if (m.direction !== 'out' || m.author !== 'human') return false;
    const t = plano(m.text ?? '');
    return /\b(?:cadete|envio|reparto|delivery)\b/.test(t) || (!!alias && t.includes(alias.trim().toLowerCase()));
  });

export const TEXTO_ENVIO_A_CONFIRMAR =
  'El envío con nuestro cadete lo confirma el local: chequean que haya cadete para ese día y cuánto sale hasta esa dirección 🙏🏻 Apenas me confirman te paso el total con el envío para que transfieras.';

/* ─────────────── 5. "el box" en las fiestas ─────────────── */

/** Hasta esta hora se retiran los box navideños el 31/12. */
const ULTIMO_DIA = '2026-12-31';
const HASTA_MINUTOS = 16 * 60;

/** Pregunta por "el box" sin decir cuál y la respuesta ofrece solo los de desayuno. */
export function olvidaLosNavidenos(
  texto: string,
  charla: Mensaje[],
  products: Product[],
  hoy: string,
  minutos: number,
): Product[] | null {
  if (hoy > ULTIMO_DIA || (hoy === ULTIMO_DIA && minutos >= HASTA_MINUTOS)) return null;
  const navidenos = products.filter(
    (p) => p.availableToday && /navid/i.test(p.category ?? '') && /^box\b/i.test(p.name.trim()) && !/pap[aá] noel/i.test(p.name),
  );
  if (!navidenos.length) return null;
  const t = plano(texto);
  if (!/\bbox (?:popurri|requete)|\bdesayuno (?:miska|buen dia)/.test(t)) return null;
  if (/navid|degustacion/.test(t)) return null;
  const suyos = charla.filter((m) => m.direction === 'in' && m.text).slice(-4).map((m) => plano(m.text ?? ''));
  if (!suyos.some((x) => /\b(?:box|boxes|caja|cajita)\b/.test(x))) return null;
  // Desayuno, cumple, regalo u otra fecha: los de desayuno están bien. Sin TACC: hay que contestar eso.
  if (suyos.some((x) => /desayun|popurri|tacc|celia|gluten|cumple|regal|merienda|requete|feliz\b|enero|sorpresa|novi[oa]|aniversario/.test(x))) return null;
  return navidenos;
}
