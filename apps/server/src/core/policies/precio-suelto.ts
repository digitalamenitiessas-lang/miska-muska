/*
  UN PRECIO QUE NO ES EL DEL CATÁLOGO NO SALE, ESTÉ ESCRITO COMO ESTÉ (30/12).

  "Box Requete Feliz, $23.000 🎁", y sale $25.000. La noche anterior había salido
  "($23.000)" y se corrigió esa forma; al otro día volvió con una coma. En vez de
  sumar formas de a una, acá se mira el renglón: si nombra UN solo producto y UN
  solo precio después, ese precio es del producto. Un múltiplo es una cantidad
  ("2 Box Felices Fiestas por $90.000"), y con un combo, un total o una seña de
  por medio no se mira.
*/
import type { PrecioMal } from './precios.js';
import type { Product } from '../types/domain.js';

const plano = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const OTRA_CUENTA =
  /\+|\b(?:pote|helado|combo|promo|total|sena|resto|diferencia|descuento|envio|cada un[oa]|c\/u|sumando|mitad|juntos?|ambos|ambas|extra|agregar|antes|a favor|desde|entre)\b|\bson \$|50 ?%/;

export function preciosSueltosMal(texto: string, products: Product[]): PrecioMal[] {
  const nombres = products
    .map((p) => ({ p, n: plano(p.name).replace(/[^\p{L}\p{N}/ ]+/gu, ' ').replace(/\s+/g, ' ').trim() }))
    .filter((x) => x.n.length > 6)
    .sort((a, b) => b.n.length - a.n.length);
  // La cookie con el pote de helado: el precio del combo, aunque el renglón no diga "pote".
  const potes = products.filter((p) => /\bpote\b/.test(plano(p.name))).map((p) => p.price);
  const mal: PrecioMal[] = [];
  texto.split('\n').forEach((crudo, linea) => {
    for (const oracion of crudo.split(/(?<=[.!?])\s+/)) {
      const precios = [...oracion.matchAll(/\$\s?\d[\d.]*\d/g)];
      if (precios.length !== 1) continue;
      const t = plano(oracion);
      if (OTRA_CUENTA.test(t)) continue;
      // Los nombres más largos primero: "cookie nutella y oreo" no es "cookie nutella".
      let resto = t;
      const dichos: { p: Product; fin: number }[] = [];
      for (const { p, n } of nombres) {
        const i = resto.search(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u'));
        if (i < 0) continue;
        dichos.push({ p, fin: i + n.length });
        resto = resto.slice(0, i) + '_'.repeat(n.length) + resto.slice(i + n.length);
      }
      if (dichos.length !== 1) continue;
      const { p, fin } = dichos[0]!;
      const donde = t.indexOf(plano(precios[0]![0]));
      const medio = t.slice(fin, donde);
      // Pegado al nombre: signos, un emoji, o "sale", "son", "a", "por", "de".
      if (donde < fin || !/^[^\p{L}\p{N}]*(?:(?:te )?(?:sale|queda|cuesta|vale|esta|son|es|a|por|de|en|que|tiene un valor)[^\p{L}\p{N}]+){0,3}$/u.test(medio)) continue;
      // "Cookie nutella (sin TACC)" o "alfajor en caja" ya son otra cosa: no llegan acá por `medio`.
      const dijo = Number(precios[0]![0].replace(/\D/g, ''));
      if (!dijo || !p.price || dijo % p.price === 0 || potes.some((x) => p.price + x === dijo)) continue;
      if (products.some((q) => q.id !== p.id && plano(q.name).startsWith(plano(p.name)) && q.price === dijo)) continue;
      mal.push({ producto: p.name, dijo, catalogo: p.price, escrito: precios[0]![0], linea });
    }
  });
  return mal;
}
