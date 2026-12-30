/*
  EL BOX POPURRÍ NAVIDEÑO, EL 23/12 A LA NOCHE (Agus, audios del 23/12 19:42).

  "Cuando pidan el box popurrí, ¿se puede poner que hoy ya no tenemos stock, pero
  que sí pueden retirar mañana de 9 a 16? Tomar pedido para mañana de 9 a 16."

  Apagarlo en el catálogo no alcanzaba: de un box apagado el bot dice "sujeto a
  stock, te confirma una persona" y no cobra, y mañana alguien se tenía que
  acordar de prenderlo. Así que:
    - el 23/12 el bot lo ve sin stock, aunque en el panel figure prendido;
    - para el 24 se toma y se cobra directo, con retiro de 9 a 16. Los otros box
      siguen de 11 a 16 (Agus, 21/12).
  Se apaga solo al cambiar el día.

  EL 30/12 SE REPITE (Agus, audio de las 17:34): "acabamos de agregar stock del box
  popurrí, pero va a estar para mañana; hoy no hay, pero que se lo pueda encargar
  para mañana". Retiro del 31: 11 a 16, como todo lo encargado. Lo
  apagaron en el panel a las 17:46 por eso mismo, así que ese día apagado NO es
  agotado (`seAgoto`). Desde el 31 vuelve a mandar el panel.
*/
import type { Product } from '../types/domain.js';
import { localToday } from '../store/db.js';
import { primeraHora } from './rules.js';

export const DIA_SIN_POPURRI = '2026-12-30';
export const DIA_CON_POPURRI = '2026-12-31';
/** Cómo se le dice a la clienta. */
export const MANANA_POPURRI = 'mañana jueves 31, con retiro de 11 a 16 hs';
const DESDE_MANANA = 11;
export const FRANJA_24_POPURRI = '09:00 a 16:00';
export const DESDE_24_POPURRI = 9;

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const POPURRI = /\b(?:popurr?i|popourr?i|potpourri|popurry)/;
const OTRO_BOX =
  /felices fiestas|degustaci|papa noel|requete|desayuno|(?:box|combo) (?:de )?(?:cookies|muffins)/;
/** La descripción del Popurrí nombra la "caja de Felices Fiestas": eso no es el otro box. */
const limpio = (s: string): string => plano(s).replace(/caja (?:roja )?(?:de )?["“]?felices fiestas/g, '');

export const esPopurriNavideno = (
  p: { name: string; category?: string | null } | null | undefined,
): boolean =>
  !!p && POPURRI.test(plano(p.name)) && !/desayuno/.test(plano(`${p.name} ${p.category ?? ''}`));

export const popurriSinStockHoy = (hoy: string = localToday()): boolean => hoy === DIA_SIN_POPURRI;

/** El catálogo como lo tiene que ver el bot: el 23, el Popurrí Navideño figura sin stock. */
export function conStockDelDia<T extends Product>(products: T[], hoy: string = localToday()): T[] {
  if (!popurriSinStockHoy(hoy)) return products;
  return products.map((p) =>
    esPopurriNavideno(p) ? { ...p, availableToday: false, soloManana: true } : p,
  );
}

/** ¿La charla es del Popurrí Navideño y de ningún otro box? Manda el mensaje; si no nombra ninguno, el último que nombró uno. */
export function hablaSoloDelPopurri(mensaje: string, anteriores: string[]): boolean {
  for (const t of [mensaje, ...[...anteriores].reverse()].map(limpio)) {
    const popurri = POPURRI.test(t);
    const otro = OTRO_BOX.test(t);
    if (popurri || otro) return popurri && !otro;
  }
  return false;
}

/** Un pedido nocturno del Popurrí para el 24 desde las 9 ya lo autorizó el local. */
export const autorizadoParaManana = (
  fecha: string | null | undefined,
  hora: string | null | undefined,
): boolean => {
  if (fecha !== DIA_CON_POPURRI) return false;
  const desde = primeraHora(hora);
  return desde === null || desde >= DESDE_MANANA * 60;
};

const HOY = /\bhoy\b|\bmiercoles 30\b|\b30 de diciembre\b|\b30\/12\b|\bel 30\b/;
const NIEGA =
  /\bno (?:nos |te |lo |la |los |las )?(?:tenemos|hay|queda|quedan|quedo|quedaron|contamos|tengo|esta|puedo|podemos|podes|llegamos)\b|\bya no\b|sin stock|agotad|se (?:nos )?(?:termino|terminaron|acabo|acabaron)/;
const MANANA = /\b(?:para|es|retiras?|retirarlo|retirar|buscas?|pasas?|pasar) (?:para )?manana\b|\bmanana\b|\b31\b/;

const oraciones = (t: string): string[] => t.split(/\n+|(?<=[.!?])\s+/).filter((o) => o.trim());

/** La oración que ofrece el Popurrí para el 23, si hay una. */
export function ofrecePopurriHoy(
  mensaje: string,
  anteriores: string[],
  hoy: string = localToday(),
): string | null {
  if (!popurriSinStockHoy(hoy)) return null;
  const solo = hablaSoloDelPopurri(mensaje, anteriores);
  const enElMensaje = POPURRI.test(limpio(mensaje));
  if (!solo && !enElMensaje) return null;
  // "Tenemos dos box disponibles hoy" y abajo la lista: el Popurrí va en el paquete, salvo que lo aclare.
  const loAclara = oraciones(mensaje).some((o) => {
    const t = limpio(o);
    return NIEGA.test(t) && HOY.test(t) && (POPURRI.test(t) || solo);
  });
  for (const o of oraciones(mensaje)) {
    const t = limpio(o);
    if (!HOY.test(t) || NIEGA.test(t)) continue;
    const nombra = POPURRI.test(t);
    if (!nombra && (OTRO_BOX.test(t) || loAclara)) continue;
    // "Lo dejás pagado hoy y lo retirás mañana" está bien; "¿hoy o mañana?" no.
    if (MANANA.test(t) && !/\bhoy (?:mismo )?o\b|\bo (?:para )?hoy\b/.test(t)) continue;
    if (/(?:transfer|pag|encarg|anot|ped)\w* hoy\b/.test(t) && !nombra) continue;
    if (!nombra && !/tenemos|disponib|retir|busc|pas[aá]s|para hoy|hoy (?:mismo )?o\b|\bhay\b|stock/.test(t)) continue;
    return o.trim();
  }
  return null;
}

export const RESPUESTA_POPURRI_MANANA =
  'Del Box Popurrí Navideño hoy ya no nos queda stock 🙈 pero te lo puedo tomar para mañana, ' +
  'jueves 31: lo retirás de 11 a 16 hs. Te sirve? 🎄';

/** Último recurso: se sacan las oraciones que lo ofrecen para hoy y va la frase del local. */
export function sacarPopurriHoy(mensaje: string, anteriores: string[], hoy?: string): string {
  let t = mensaje;
  for (let i = 0; i < 6; i++) {
    const mala = ofrecePopurriHoy(t, anteriores, hoy);
    if (!mala) break;
    t = t.replace(mala, '');
  }
  return `${t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()}\n\n${RESPUESTA_POPURRI_MANANA}`.trim();
}

/** Los otros box del 24 son de 11 a 16; el Popurrí, de 9 a 16. */
export const conFranjaDelPopurri = (texto: string): string =>
  texto
    .replace(/\b11(?::00)?\s*(?:hs\s*)?a\s*(?:las\s*)?16(?::00)?\b/g, '9 a 16')
    .replace(/\bentre las 11(?::00)? y las 16\b/g, 'entre las 9 y las 16');
