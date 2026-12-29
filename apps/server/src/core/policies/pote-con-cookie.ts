import type { Product } from '../types/domain.js';

/*
  EL POTE DE HELADO NO SE OFRECE SOLO (Lu, 29/12).

  "Con $4.000 tenés el helado solo", le dijo el bot a una clienta que tenía
  $2.000. El pote va siempre con al menos una cookie. Y en las listas de precios
  salía "potes de helado desde $4.000", sin aclarar nada.

  Decir que se vende solo se rehace. La lista sin aclarar se completa acá: es
  agregar unas palabras, no hace falta otra vuelta del modelo.
*/
const plano = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const HELADO = /\b(?:potes?|helados?)\b/;
const NIEGA = /\bno\b|\bnunca\b|\bsiempre\b|\btampoco\b/;
const SOLO =
  /\b(?:pote|helado)s?(?: de helado)?(?: (?:de )?(?:americana|dulce de leche))? (?:solos?|solitos?|sin (?:la |una |ninguna )?cookies?)\b|\bsolo (?:el |un )(?:pote|helado)\b(?!\s*\+)/;
/** "Si juntás $4.000 ya tenés el pote": lo ofrece solo sin decir "solo". */
const CON_ESO_LO_TENES =
  /\$\s?\d[\d.]*[^!?\n]{0,90}\b(?:tenes|llevas|te alcanza para) (?:el |un )?(?:pote|helado)\b/;
const JUNTOS =
  /(?:\+|\bcon\b|\bmas\b|\bacompan\w*|\bsuma\w*)[^\n]{0,45}\bcookies?\b|\bcookies?\b[^\n]{0,40}(?:\+|\bcon\b)[^\n]{0,20}\b(?:pote|helado)/;
const PRECIO_DEL_POTE =
  /(?:potes?|helados?)[^\n$]{0,60}\$\s?(\d{1,2}[.]?\d{3})(?:\s*(?:c\/u|cada uno))?/gi;

const oraciones = (t: string): string[] => t.split(/(\n+|(?<=[.!?])\s+)/);
const pesos = (n: number): string => `$${n.toLocaleString('es-AR')}`;

/** "Tenés el helado solo", "te vendo el pote sin cookie". Lo que pregunta o niega, no. */
export function ofreceElPoteSolo(texto: string): string | null {
  for (const [k, o] of oraciones(texto).entries()) {
    if (k % 2) continue;
    const t = plano(o);
    if (NIEGA.test(t) || o.includes('?')) continue;
    if (SOLO.test(t) || (CON_ESO_LO_TENES.test(t) && !/\bcookies?\b/.test(t))) return o.trim();
  }
  return null;
}

/** "Potes de helado desde $4.000" en una lista, sin decir en ningún lado que va con cookie. */
export function aclararQueVaConCookie(texto: string, products: Product[]): string {
  const todo = plano(texto);
  if (!HELADO.test(todo)) return texto;
  // Un pedido ya armado o un total: ahí las cookies van en su renglón.
  if (/\btotal\b|\balias\b|\btransfer/.test(todo)) return texto;
  // Con que una oración junte el helado y la cookie como regla, ya está dicho.
  const dicho = oraciones(texto).some((o) => {
    const t = plano(o);
    // "A la cookie le podés sumar un pote" y "+ Cookie a elegir" también lo dicen.
    if (/\b(?:sum|agreg|combin)\w*[^\n]{0,40}\b(?:pote|helado)/.test(t) || /\+\s*cookie/.test(t)) return true;
    return (HELADO.test(t) || /\bvan?\b/.test(t)) && JUNTOS.test(t) && !/\blo mejor\b/.test(t);
  });
  if (dicho) return texto;
  const precios = new Set(
    products.filter((p) => /\bpote\b/.test(plano(p.name))).map((p) => p.price),
  );
  let puesto = false;
  return texto.replace(PRECIO_DEL_POTE, (tramo: string, n: string) => {
    if (puesto || !precios.has(Number(n.replace('.', '')))) return tramo;
    puesto = true;
    return `${tramo} + la cookie que elijas`;
  });
}

/** Último recurso: la oración que lo ofrecía solo se cambia por la regla. */
export function corregirPoteSolo(texto: string, products: Product[]): string {
  const hoy = products.filter((p) => p.availableToday);
  const cookies = hoy.filter((p) => plano(p.category) === 'cookies').map((p) => p.price);
  const potes = hoy.filter((p) => /\bpote\b/.test(plano(p.name))).map((p) => p.price);
  const desde =
    cookies.length && potes.length
      ? `: los dos juntos salen desde ${pesos(Math.min(...cookies) + Math.min(...potes))}`
      : '';
  let puesta = false;
  return oraciones(texto)
    .map((o, k) => {
      if (k % 2 || !ofreceElPoteSolo(o)) return o;
      if (puesta) return '';
      puesta = true;
      return `El pote de helado va siempre con una cookie${desde}.`;
    })
    .join('')
    .trim();
}
