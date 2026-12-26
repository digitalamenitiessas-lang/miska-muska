/*
  BOX DEGUSTACIÓN: SOLO EL 23 O EL 24 DE DICIEMBRE, DE 11 A 16 HS.

  Del local (18/12): "Se retira el 23 o 24 de diciembre de 11 a 16 hs. Se toma
  pedido igual que los otros box." Es otro horario que el de los box del 23 (14
  a 21), y es justo el tipo de dato que el modelo mezcla: ya confirmó retiros
  del 23 "a las 10" cuando la clienta lo pidió así. Se frena en los dos lugares
  donde llega a alguien:
    - el pedido: si la fecha no es el 23 o el 24, no se carga; si la hora cae
      fuera de 11 a 16, se anota la franja y se le avisa al modelo;
    - el mensaje: si en la oración del Degustación hay otro día u otra hora, no
      sale así.
*/
import { horasNombradas } from './retiro-navidad.js';

export const FRANJA_DEGUSTACION = '11:00 a 16:00';
const DESDE = 11;
const HASTA = 16;

const sinTildes = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const esBoxDegustacion = (p: { name: string } | null | undefined): boolean =>
  !!p && /\bdegustaci/.test(sinTildes(p.name));

/*
  Desde el 26/12 se encarga "para el día que necesiten" (Agus): la regla del 23 y
  el 24 valía para Navidad. Ver policies/anio-nuevo.ts.
*/
const ULTIMO_DIA = '2026-12-24';

/** ¿La fecha del pedido es el 23 o el 24 de diciembre? Pasada la Navidad vale cualquiera. */
export const fechaValidaDegustacion = (
  fecha: string | null | undefined,
  hoy = '',
): boolean => hoy > ULTIMO_DIA || (!!fecha && /-12-2[34]$/.test(fecha.trim()));

/** La hora anotada, ¿cae fuera de 11 a 16? Vacía no cuenta. */
export function horaFueraDeDegustacion(hora: string | null | undefined): boolean {
  if (!hora || !hora.trim()) return false;
  const t = sinTildes(hora);
  if (/tarde|noche/.test(t)) return true;
  const horas = [...t.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\b/g)].map(
    (m) => Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0),
  );
  return horas.some((h) => h < DESDE || h > HASTA);
}

/** ¿Se habla del Box Degustación (y no de otro box navideño) en estos textos? */
export function hablaSoloDeDegustacion(textos: string[]): boolean {
  const t = sinTildes(textos.join('\n'));
  return /\bdegustaci/.test(t) && !/felices fiestas|popurri|papa noel/.test(t);
}

const RETIRO = /\b(retir|busc|pasa[rs]?|entreg|listo|lista)/;

/**
 * Las oraciones que hablan del retiro del Degustación: las que lo nombran y,
 * si la charla es solo de ese box, también las que hablan de retirar.
 */
function oracionesDelDegustacion(texto: string, soloDegustacion: boolean): string[] {
  return texto
    .split(/\n+|(?<=[.!?])\s+/)
    .filter((o) => {
      const t = sinTildes(o);
      return /\bdegustaci/.test(t) || (soloDegustacion && RETIRO.test(t));
    });
}

/** Los días de diciembre que nombra una oración ("22 de diciembre", "el 22/12", "lunes 21"). */
function diasNombrados(oracion: string): number[] {
  const t = sinTildes(oracion);
  const dias: number[] = [];
  for (const m of t.matchAll(/\b(\d{1,2})\s*(?:\/\s*12\b|de diciembre)/g)) dias.push(Number(m[1]));
  for (const m of t.matchAll(/\b(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo)\s+(\d{1,2})\b/g)) {
    dias.push(Number(m[1]));
  }
  return dias;
}

/** ¿El mensaje le da al Degustación otro día que el 23/24, "hoy", u otra hora que 11 a 16? */
export function mensajeConDegustacionMal(
  texto: string,
  soloDegustacion: boolean,
  hoy = '',
): string[] {
  if (hoy > ULTIMO_DIA) return [];
  // El 23 y el 24, "hoy" es un día válido para este box (el horario lo mira la guarda del 23).
  const hoyVale = /-12-2[34]$/.test(hoy);
  const mal: string[] = [];
  for (const oracion of oracionesDelDegustacion(texto, soloDegustacion)) {
    // Lo que dice de los OTROS box ("los demás son de 14 a 21") tiene su propio horario: no cuenta.
    const propia = oracion.replace(/\b(los (otros|dem[aá]s)|el (box )?(felices|popurr)|al de los otros)[^.\n]*/gi, '');
    const t = sinTildes(propia);
    const dias = diasNombrados(propia).filter((d) => d !== 23 && d !== 24);
    if (dias.length) mal.push(`día ${dias.join(', ')}`);
    if (!hoyVale && /\b(hoy mismo|retirar hoy|retiras hoy|para hoy)\b/.test(t)) mal.push('hoy');
    // 'A las 18 ya está cerrado' explica la regla, no la rompe: en una oración que niega, la hora no cuenta.
    const niega = /\bno\b|cerrad|fuera de|no se puede/.test(t);
    const sinFechas = propia.replace(/\b\d{1,2}\s*(\/\s*12\b|de diciembre)/gi, '');
    // Desde el 21/12 el 23 es de 14 a 21 y el 24 de 11 a 16 (retiro-navidad.ts):
    // acá solo se frena lo que no entra en ninguno de los dos.
    const horas = horasNombradas(sinFechas).filter((h) => h < DESDE || h > 21);
    if (horas.length && !niega) mal.push(`hora ${horas.join(', ')}`);
  }
  return mal;
}

/** Último recurso: en las oraciones del Degustación, la hora equivocada pasa a ser 11 a 16. */
export function corregirHorarioDegustacion(texto: string, soloDegustacion: boolean): string {
  return texto
    .split(/(\n+)/)
    .map((linea) => {
      const t = sinTildes(linea);
      if (!(/\bdegustaci/.test(t) || (soloDegustacion && RETIRO.test(t)))) return linea;
      return linea.replace(
        /\b(a las|desde las|tipo|entre las|de)\s+\d{1,2}(?:[:.]\d{2})?\s*(?:hs|hrs|h|horas)?(?:\s*(?:a|y|hasta)\s*(?:las\s+)?\d{1,2}(?:[:.]\d{2})?\s*(?:hs|hrs|h|horas)?)?/gi,
        (m) =>
          horasNombradas(m).some((h) => h < DESDE || h > 21)
            ? /\b24\b/.test(linea)
              ? 'de 11 a 16 hs'
              : 'de 14 a 21 hs'
            : m,
      );
    })
    .join('');
}
