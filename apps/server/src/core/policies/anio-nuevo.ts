/*
  PASÓ LA NAVIDAD: AHORA ES AÑO NUEVO (Agus, 26/12/2026).

    - "Ya saquemos que pueden retirar el 23 o 24."
    - Box Popurrí, Felices Fiestas, Degustación y budines: se encargan para el
      día que necesiten. Pan dulces de 1/2 y 1/4: martes 29, miércoles 30 o
      jueves 31 (policies/pan-dulce.ts).
    - Cualquiera de esos, "si es para año nuevo se retira el 30 de 14 a 21 hs".
    - Cuando preguntan qué se puede encargar van las fotos "en vez de la
      listita, para que vean" (policies/fotos-de-box.ts).

  El modelo tiene en el historial lo que él mismo dijo antes de Navidad ("se
  agotó", "lo retirás el 23"), así que no alcanza con cambiar el conocimiento:
  el mensaje se mira antes de salir.
*/
import { seAgoto } from './rules.js';
import type { Product } from '../types/domain.js';

export const RETIRO_ANIO_NUEVO = '2026-12-30';
export const FRASE_ANIO_NUEVO = 'el miércoles 30 de diciembre de 14 a 21 hs';
/** Desde acá el 23 y el 24 son pasado. */
export const PASO_NAVIDAD = '2026-12-25';
const HASTA = '2027-01-01';

const plano = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const oraciones = (t: string): string[] => t.split(/\n+|(?<=[.!?])\s+/).filter((o) => o.trim());

export const rigeAnioNuevo = (hoy: string): boolean => hoy >= PASO_NAVIDAD && hoy < HASTA;

/** Lo que, para año nuevo, se retira el 30 de 14 a 21: pan dulces y budines rellenos (los box ya entran por esBoxDel23). */
export const esPanDulceOBudinRelleno = (p: { name: string } | null | undefined): boolean =>
  !!p && /^(?:pan dulce|budin relleno)/.test(plano(p.name.trim()));

interface Mensaje {
  direction: string;
  text: string | null;
}

const ANIO_NUEVO = /\bano nuevo\b|\bfin de ano\b|\bnoche (?:vieja|del 31)\b|\b31 (?:a|por|en) la noche\b/;
const SALUDO =
  /\b(?:feliz|felices|prospero|buen|lindo|excelente)\s+(?:y prospero\s+)?(?:ano nuevo|ano|fin de ano|comienzo)\b/g;

/** ¿La clienta lo quiere para año nuevo? "Feliz año nuevo" es un saludo, no cuenta. */
export const loQuiereParaAnioNuevo = (charla: Mensaje[]): boolean =>
  charla
    .filter((m) => m.direction === 'in')
    .slice(-8)
    .some((m) => ANIO_NUEVO.test(plano(m.text ?? '').replace(SALUDO, '')));

/** ¿Ya se le dijo que es el 30 y ella igual elige el 31? Entonces manda ella: el 31 se puede encargar. */
export function eligioEl31(charla: Mensaje[]): boolean {
  const ofrecido = charla.findIndex(
    (m) => m.direction === 'out' && /\b30\b[^\n]{0,40}\b14\b[^\n]{0,8}\b21\b/.test(m.text ?? ''),
  );
  if (ofrecido < 0) return false;
  return charla
    .slice(ofrecido + 1)
    .some((m) => m.direction === 'in' && /\b31\b|\bjueves\b/.test(plano(m.text ?? '')));
}

// "Queda anotado para el 23", sin decir el mes, también es el 23/12 (27/12, Roxana). "El 23 de enero", no.
const DIA_PASADO =
  /\b(?:el |miercoles |jueves )?2[34]\s*(?:\/\s*12|de diciembre)\b|\bmiercoles 23\b|\bjueves 24\b|\bpara el (?:dia )?2[34]\b(?!\s*(?:\/|:|-|de (?:ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov)))/;
const YA_FUE = /\b(?:fue|era|ya paso|ya pasaron|retiraste|encargaste|pediste)\b/;

/** La oración que ofrece el 23 o el 24 de diciembre, o algo "para Navidad", cuando ya pasaron. */
export function ofreceFechaPasada(texto: string, hoy: string): string | null {
  if (!rigeAnioNuevo(hoy)) return null;
  for (const o of oraciones(texto)) {
    const t = plano(o);
    if (YA_FUE.test(t)) continue;
    if (DIA_PASADO.test(t)) return o.trim();
    if (/\bpara (?:esta |la )?(?:navidad|nochebuena)\b/.test(t)) return o.trim();
  }
  return null;
}

/** La oración que, para año nuevo, manda a retirar el 31 (o el 1) en vez del 30. */
export function retiroMalDeAnioNuevo(texto: string, hoy: string): string | null {
  if (!rigeAnioNuevo(hoy)) return null;
  // Desde el 30 el Popurrí se encarga para el 31 (Agus, 30/12): ver popurri-manana.ts.
  if (hoy >= RETIRO_ANIO_NUEVO && /popurr/.test(plano(texto))) return null;
  for (const o of oraciones(texto)) {
    const t = plano(o).replace(SALUDO, '');
    if (!ANIO_NUEVO.test(t) || /\b30\b/.test(t)) continue;
    if (/\b31\b/.test(t) && /retir|busc|pasa|encarg|anot|list[oa]/.test(t)) return o.trim();
  }
  return null;
}

const POPURRI_NAVIDENO = /\bpopurr?i navide/;
const NO_HAY =
  /se (?:nos )?agoto|agotad|\bno (?:nos |te )?(?:hay|queda|quedan|quedo|tenemos)\b|sin stock|no se (?:encarga|toma)/;

/** Dice que el Popurrí Navideño se agotó, cuando se puede encargar. "Hoy no queda" está bien si ofrece otro día. */
export function niegaElPopurri(texto: string, products: Product[], hoy: string): string | null {
  if (!rigeAnioNuevo(hoy)) return null;
  // Apagado en el panel se agotó de verdad (Sofi, 30/12): decirlo está bien.
  if (!products.some((p) => POPURRI_NAVIDENO.test(plano(p.name)) && !seAgoto(p))) return null;
  const todas = oraciones(texto);
  for (const o of todas) {
    const t = plano(o);
    // "El Felices Fiestas se agotó, pero te ofrezco el Popurrí" (30/12): lo que no hay es el otro.
    if (!t.split(/\b(?:pero|aunque)\b/).some((c) => POPURRI_NAVIDENO.test(c) && NO_HAY.test(c))) continue;
    if (/encarg|para (?:otro dia|manana|el (?:lunes|martes|miercoles|jueves|viernes|sabado))/.test(plano(texto)) && !/agot/.test(t)) {
      continue;
    }
    return o.trim();
  }
  return null;
}

/** Último recurso: esas oraciones salen dichas como corresponde. */
export function corregirAnioNuevo(texto: string, products: Product[], hoy: string): string {
  let t = texto;
  for (let i = 0; i < 6; i++) {
    const popurri = niegaElPopurri(t, products, hoy);
    if (popurri) {
      t = t.replace(popurri, 'El Box Popurrí Navideño lo podés encargar para el día que lo necesites 🎄');
      continue;
    }
    const mal = retiroMalDeAnioNuevo(t, hoy) ?? ofreceFechaPasada(t, hoy);
    if (!mal) break;
    t = t.replace(mal, `Si es para año nuevo, se retira ${FRASE_ANIO_NUEVO}.`);
  }
  return t.replace(/(Si es para año nuevo, se retira [^\n.]*\.)(?:\s*\1)+/g, '$1');
}
