/*
  LAS TORTAS ENTERAS SE HACEN POR ENCARGO (monitor, 30/12). A Carolina le dijo "hoy
  tenemos otras opciones de tortas disponibles: Matilda, 3 Leches, Franui..." con
  las siete apagadas. `ofreceApagados` no las mira porque una torta apagada sí se
  puede encargar: lo que está mal es decir que hay HOY.
*/
import { faltaLaFruta } from './rules.js';
import type { Product } from '../types/domain.js';

const plano = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const esTorta = (p: Product): boolean => plano(String(p.category)) === 'tortas';
const sabor = (p: Product): string =>
  plano(p.name).replace(/\b(?:torta|cuadrada|redonda|de|\d+ porciones)\b/g, ' ').replace(/\s+/g, ' ').trim();

const HAY_HOY =
  /\b(?:hoy|en este momento)\b[^.!?\n]{0,30}\b(?:tenemos|hay|quedan?|disponibles?)\b|\b(?:tenemos|hay|quedan?|disponibles?)\b[^.!?\n]{0,60}\b(?:hoy|en este momento)\b/;
const NO_ES =
  /\bno\b|\bagot|\bmini\b|\bencarg|\banticipacion\b|\bpara manana\b|\bporcion(?:es)? de torta\b|\bpor porcion\b/;

/** Las partes de una oración: "hoy no nos queda, pero hoy tenemos Matilda" son dos. */
const partir = (texto: string): string[] => texto.split(/(\n+|(?<=[.!?])\s+|,?\s+(?=(?:pero|sino)\b))/i);

function malas(texto: string, products: Product[]): number[] {
  const tortas = products.filter(esTorta);
  if (!tortas.length) return [];
  const hay = tortas.filter((p) => p.availableToday);
  return partir(texto).flatMap((parte, k) => {
    if (k % 2) return [];
    const t = plano(parte);
    if (!/\btortas?\b/.test(t) || !HAY_HOY.test(t) || NO_ES.test(t) || /\?\s*$/.test(t)) return [];
    const nombra = tortas.filter((p) => sabor(p).length > 3 && t.includes(sabor(p)));
    // Alguna hay: solo está mal si nombra una de la que no queda ningún tamaño.
    if (hay.length && !nombra.some((p) => !hay.some((h) => sabor(h) === sabor(p)))) return [];
    return [k];
  });
}

/** La parte que ofrece para hoy tortas que no hay, o null. */
export function ofreceTortasDeHoy(texto: string, products: Product[]): string | null {
  const [k] = malas(texto, products);
  return k === undefined ? null : partir(texto)[k]!.trim();
}

/** Lo que hay de verdad, para la nota al modelo y para el último recurso. */
export function estadoDeTortas(products: Product[]): string {
  const hay = products.filter((p) => esTorta(p) && p.availableToday).map((p) => p.name);
  const minis = products.filter((p) => /^mini torta/.test(plano(p.name)) && p.availableToday && !faltaLaFruta(p)).map((p) => p.name);
  return (
    (hay.length ? `Tortas enteras para hoy: ${hay.join(', ')}. Las demás son por encargo.` : 'Las tortas enteras son por encargo, hoy no tenemos.') +
    (minis.length ? ` Para hoy tenemos mini tortas: ${minis.map((n) => n.replace(/^mini torta (?:de )?/i, '')).join(', ')}.` : '')
  );
}

export function corregirTortasDeHoy(texto: string, products: Product[]): string {
  const mal = malas(texto, products);
  if (!mal.length) return texto;
  return partir(texto)
    .map((x, k) => (k === mal[0] ? `${estadoDeTortas(products)}` : mal.includes(k) ? '' : x))
    .join('')
    .replace(/,?\s+(?:pero|sino),?\s+(?=\p{Lu})/giu, '. ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
