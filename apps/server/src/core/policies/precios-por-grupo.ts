/*
  UN SOLO PRECIO PARA VARIOS SABORES (30/12).

    "🍪 Cookie (rojo velvet, nutella, nutella y oreo o ferrero) — $4.500 cada una"

  De esas cuatro solo la red velvet sale $4.500; las otras, $5.500. El control de
  precios compara nombres completos del catálogo ("cookie nutella") y acá el
  nombre está partido: la palabra "cookie" una vez y los sabores después.

  Se mira el renglón que tiene UN precio al final, una palabra de cabeza y por lo
  menos dos sabores del catálogo antes del precio. Con un rango ("$5.000 a
  $5.500"), una promo, un combo o sin TACC no se mira: ahí el número es otro.
*/
import type { Product } from '../types/domain.js';
import type { PrecioMal } from './precios.js';

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const CABEZAS = ['mini torta', 'cookie', 'muffin', 'alfajor', 'brownie', 'tableta'];
const OTRO_PRECIO = /\b(tacc|promo|combo|pote|helado|total|docena|caja|box|2x1|3x2)\b|\+/;
const DICHO: Array<[RegExp, string]> = [[/\brojo velvet\b/g, 'red velvet']];

export function preciosDeGrupoMal(texto: string, products: Product[]): PrecioMal[] {
  const mal: PrecioMal[] = [];
  // En la carta de combos el renglón dice el sabor y el número lleva el pote sumado.
  const potes = products.filter((p) => /\bpote\b/.test(plano(p.name))).map((p) => p.price);
  let sinTacc = false;
  for (const [linea, crudo] of texto.split('\n').entries()) {
    const precios = [...crudo.matchAll(/\$\s?[0-9][0-9.,]*/g)];
    if (!precios.length) sinTacc = /\bsin tacc\b/.test(plano(crudo));
    if (precios.length !== 1 || sinTacc) continue;
    const escrito = precios[0][0].replace(/[.,]$/, '');
    let antes = plano(crudo.slice(0, precios[0].index));
    if (OTRO_PRECIO.test(plano(crudo))) continue;
    for (const [re, bien] of DICHO) antes = antes.replace(re, bien);
    const cabezas = CABEZAS.filter((c) => new RegExp(`\\b${c}s?\\b`).test(antes));
    if (cabezas.length !== 1) continue;
    const cabeza = cabezas[0];
    // Una cantidad adelante ("2 cookies: nutella y kinder $11.000") es una suma.
    const m = new RegExp(`(^|[^a-z])(\\d+\\s*x?|dos|tres|cuatro|cinco|seis)?\\s*${cabeza}s?\\b`).exec(antes);
    if (!m || m[2]) continue;
    let lista = antes.slice(m.index + m[0].length);
    const sabores = products
      .filter((p) => plano(p.name).startsWith(`${cabeza} `) && !/\btacc\b/.test(plano(p.name)))
      .map((p) => ({ p, sabor: plano(p.name).slice(cabeza.length + 1).trim() }))
      .sort((a, b) => b.sabor.length - a.sabor.length);
    const dichos: Product[] = [];
    for (const { p, sabor } of sabores) {
      const re = new RegExp(`(^|[^a-z0-9])${sabor.replace(/[^a-z0-9ñ ]/g, '.')}(?![a-z0-9])`);
      if (!re.test(lista)) continue;
      lista = lista.replace(re, '$1|');
      dichos.push(p);
    }
    if (dichos.length < 2) continue;
    // El precio va pegado a la lista: más lejos, es de otra cosa que se nombró en el medio.
    if (lista.slice(lista.lastIndexOf('|') + 1).length > 25) continue;
    const dijo = Number(escrito.replace(/\D/g, ''));
    if (dichos.some((p) => potes.some((pote) => p.price + pote === dijo))) continue;
    for (const p of dichos) {
      if (p.price !== dijo) mal.push({ producto: p.name, dijo, catalogo: p.price, escrito, linea });
    }
  }
  return mal;
}

/**
 * El último recurso, si al rehacerlo vuelve mal: el precio del catálogo si todos
 * los mal puestos salen lo mismo, y aclarando cuáles son.
 */
export function corregirPreciosDeGrupo(texto: string, products: Product[]): string {
  const lineas = texto.split('\n');
  const porLinea = new Map<number, PrecioMal[]>();
  for (const e of preciosDeGrupoMal(texto, products)) {
    porLinea.set(e.linea!, [...(porLinea.get(e.linea!) ?? []), e]);
  }
  for (const [i, errores] of porLinea) {
    const aclara = errores.map((e) => `${e.producto} $${e.catalogo.toLocaleString('es-AR')}`);
    lineas[i] = `${lineas[i].trimEnd()} (${aclara.join(', ')})`;
  }
  return lineas.join('\n');
}
