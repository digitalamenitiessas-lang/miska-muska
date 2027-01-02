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

/*
  POR TAMAÑO, Y TAMBIÉN EN LISTA (monitor, 2/1). La pidió "para ahora al mediodía":
  "la Chocotorta hoy no nos queda, pero tenemos otras opciones de 10 porciones:
  Franui, 3 Leches, Brownie...", las cinco apagadas en ese tamaño. Y "disponibles
  hoy: Torta 3 Leches (10 o 20 porciones)", con la de 20 apagada.
*/
const LISTA_DE_HOY = /\btortas?\b[^.!?\n]{0,40}\b(?:hoy|en este momento|ahora)\b[^.!?\n]{0,20}:|\b(?:hoy|en este momento|ahora)\b[^.!?\n]{0,40}\btortas?\b[^.!?\n]{0,30}:/;
const OFRECE = /\b(?:tenemos|hay|quedan?|opciones|disponibles?)\b/;
const ES_RENGLON = /^\s*[^a-z0-9\s]/i;
/** Sabores como los escribe el bot: "3 leches" y "tres leches" son la misma. */
const sinNumero = (t: string): string => t.replace(/\btres leches\b/g, '3 leches');
const TAMANOS = /\b(10|20)\b(?=[^.!?\n]{0,12}\bporciones\b)/g;
const tamanosDe = (t: string): string[] => [...new Set([...t.matchAll(TAMANOS)].map((m) => m[1]!))];
const tamanoDe = (p: Product): string => plano(p.name).match(/\b(\d+) porciones\b/)?.[1] ?? '';

/** ¿Nombra como de hoy un sabor que no está, o que no está en el tamaño que dice? */
function nombraLoQueNoHay(t: string, tortas: Product[]): boolean {
  const dichos = tamanosDe(t);
  let resto = sinNumero(t);
  const sabores = [...new Set(tortas.map(sabor))].filter((s) => s.length > 3).sort((a, b) => b.length - a.length);
  for (const s of sabores) {
    if (!new RegExp(`\\b${s}\\b`).test(resto)) continue;
    resto = resto.split(s).join(' # ');
    const suyas = tortas.filter((p) => sabor(p) === s);
    const hay = suyas.filter((p) => p.availableToday);
    if (!hay.length) return true;
    if (dichos.some((d) => suyas.some((p) => tamanoDe(p) === d) && !hay.some((p) => tamanoDe(p) === d))) return true;
  }
  return false;
}

function malasPorTamano(texto: string, tortas: Product[], paraHoy: boolean): number[] {
  const partes = partir(texto);
  const mal: number[] = [];
  let enLista = false;
  const hablaDeTortas = /\btortas?\b|\bporciones\b/.test(plano(texto).replace(/\bmini ?tortas?\b/g, ''));
  partes.forEach((parte, k) => {
    if (k % 2 || !parte.trim()) return;
    const t = plano(parte);
    const esRenglon = ES_RENGLON.test(parte.trim());
    if (LISTA_DE_HOY.test(t) && !NO_ES.test(t)) enLista = true;
    else if (!esRenglon) enLista = false;
    if (/\bmini\b|\bcuadrados?\b/.test(t) || NO_ES.test(t) || /\?\s*$/.test(t)) return;
    const suelta = paraHoy && !esRenglon && hablaDeTortas && OFRECE.test(t) && /\btortas?\b|\bporciones\b/.test(t);
    if ((enLista || suelta) && nombraLoQueNoHay(t, tortas)) mal.push(k);
  });
  return mal;
}

function malas(texto: string, products: Product[], paraHoy = false): number[] {
  const tortas = products.filter(esTorta);
  if (!tortas.length) return [];
  const hay = tortas.filter((p) => p.availableToday);
  const porTamano = malasPorTamano(texto, tortas, paraHoy);
  return partir(texto).flatMap((parte, k) => {
    if (k % 2) return [];
    if (porTamano.includes(k)) return [k];
    const t = plano(parte);
    if (!/\btortas?\b/.test(t) || !HAY_HOY.test(t) || NO_ES.test(t) || /\?\s*$/.test(t)) return [];
    const nombra = tortas.filter((p) => sabor(p).length > 3 && t.includes(sabor(p)));
    // Alguna hay: solo está mal si nombra una de la que no queda ningún tamaño.
    if (hay.length && !nombra.some((p) => !hay.some((h) => sabor(h) === sabor(p)))) return [];
    return [k];
  });
}

/** La parte que ofrece para hoy tortas que no hay, o null. */
export function ofreceTortasDeHoy(texto: string, products: Product[], paraHoy = false): string | null {
  const [k] = malas(texto, products, paraHoy);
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

export function corregirTortasDeHoy(texto: string, products: Product[], paraHoy = false): string {
  const mal = malas(texto, products, paraHoy);
  if (!mal.length) return texto;
  return partir(texto)
    .map((x, k) => (k === mal[0] ? `${estadoDeTortas(products)}` : mal.includes(k) ? '' : x))
    .join('')
    .replace(/,?\s+(?:pero|sino),?\s+(?=\p{Lu})/giu, '. ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
