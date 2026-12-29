/*
  LOS PRECIOS DE LOS DOS TAMAÑOS EN EL MISMO RENGLÓN (monitor, 29/12).

    "Chocotorta cuadrada (10 porciones $43.000 / 20 porciones $55.000)
     Chocotorta redonda (10 porciones $45.000 / 20 porciones $58.000)"

  Están cruzados. `preciosMalEnLista` mira el renglón que es un producto y su
  precio, y en el catálogo cada tamaño es un producto aparte ("Chocotorta
  cuadrada 10 porciones"), así que esta forma no la veía. La clienta eligió la
  cuadrada de 20 con $3.000 de menos.

  Se mira solo lo que no deja dudas: el nombre entero sin el tamaño, y pegados
  a él, uno atrás del otro, los pares de tamaño y precio. También cuando el
  nombre está solo en el renglón de arriba, como título.
*/
import type { Product } from '../types/domain.js';

/** Mismo largo que el original, para que las posiciones sirvan en los dos. */
const plano = (s: string): string =>
  s
    .split('')
    .map((c) => c.toLowerCase().normalize('NFD')[0] ?? c)
    .join('');

const TAMANO_DEL_NOMBRE = /\s*(?:\bde\s+)?\b(?:(\d+)\s*porciones|(1\/[24])\s*kg)\b\s*/i;
const PAR = /(?:(\d+)\s*(?:porciones|porc\.?|p\b)|(1\/[24])(?:\s*(?:kg|kilo))?)\s*[)*:=→–—-]*\s*(?:(?:a|sale|cuesta|esta|son)\s+)?(\$\s?\d[\d.]*\d)/g;
/** Entre el nombre y el primer tamaño, o entre un par y el siguiente: nada que cambie de tema. */
const PEGADO = /^[\s(:*·•|/,;–—-]*(?:(?:de|en|y|la|el|o)\s+)*[\s(:*·•|/,;–—-]*$/;

export interface PrecioDeTamanoMal {
  producto: string;
  dijo: number;
  catalogo: number;
  desde: number;
  hasta: number;
}

export function preciosDeTamanoMal(texto: string, products: Product[]): PrecioDeTamanoMal[] {
  const familias = new Map<string, Map<string, Product>>();
  for (const p of products) {
    const m = p.name.match(TAMANO_DEL_NOMBRE);
    if (!m) continue;
    const base = plano(p.name.replace(m[0], ' ')).replace(/\s+/g, ' ').trim();
    const tamanos = familias.get(base) ?? new Map<string, Product>();
    tamanos.set(m[1] ?? m[2]!, p);
    familias.set(base, tamanos);
  }
  const bases = [...familias.keys()].filter((b) => b.length > 5).sort((a, b) => b.length - a.length);
  const t = plano(texto);
  if (!bases.length || /\b(?:promo\w*|descuento|2x1|3x2)\b/.test(t)) return [];

  // Dónde se nombra cada familia; si dos se pisan vale la más larga.
  const nombres: Array<{ base: string; desde: number; hasta: number }> = [];
  for (const base of bases) {
    for (let i = t.indexOf(base); i >= 0; i = t.indexOf(base, i + 1)) {
      const hasta = i + base.length;
      if (/[a-z0-9]/.test(t[i - 1] ?? '') || /[a-z0-9]/.test(t[hasta] ?? '')) continue;
      // "Mini torta kinder" no es la "Torta kinder".
      if (/\bmini\s*$/.test(t.slice(0, i))) continue;
      if (nombres.some((n) => i < n.hasta && hasta > n.desde)) continue;
      nombres.push({ base, desde: i, hasta });
    }
  }
  nombres.sort((a, b) => a.desde - b.desde);

  const mal: PrecioDeTamanoMal[] = [];
  for (const [k, n] of nombres.entries()) {
    const fin = nombres[k + 1]?.desde ?? t.length;
    let cursor = n.hasta;
    for (const m of t.slice(n.hasta, fin).matchAll(PAR)) {
      const en = n.hasta + (m.index ?? 0);
      if (!PEGADO.test(t.slice(cursor, en).replace(/[^\x20-\x7e\n·•–—]/g, ''))) break;
      const precio = m[3]!;
      const hasta = en + m[0].length;
      cursor = hasta;
      const p = familias.get(n.base)!.get(m[1] ?? m[2]!);
      const dijo = Number(precio.replace(/\D/g, ''));
      if (!p || !dijo || dijo === p.price) continue;
      mal.push({ producto: p.name, dijo, catalogo: p.price, desde: hasta - precio.length, hasta });
    }
  }
  return mal;
}

/** Pone el precio del catálogo en su lugar, de atrás para adelante para no correr posiciones. */
export function corregirPreciosDeTamano(texto: string, products: Product[]): string {
  let sale = texto;
  for (const m of preciosDeTamanoMal(texto, products).sort((a, b) => b.desde - a.desde)) {
    sale = `${sale.slice(0, m.desde)}$${m.catalogo.toLocaleString('es-AR')}${sale.slice(m.hasta)}`;
  }
  return sale;
}
