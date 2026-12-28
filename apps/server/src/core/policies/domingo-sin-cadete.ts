/*
  LOS DOMINGOS NO HAY CADETE, TAMPOCO CUANDO SOLO SE CONVERSA (27/12/2026).

  La regla está en rules.ts y el pedido con cadete para un domingo ya se frena en
  tools.ts, pero la charla no: ese domingo le dijo a Cami "hacemos envíos con
  nuestro cadete si es un desayuno o un box", a Flor "si querés que lo llevemos
  nosotros con cadete lo coordinamos" y a Meli "sí, estamos haciendo envíos hoy",
  a secas.

  Mandar un Uber sí se puede, así que "hacemos envíos: mandá un Uber" está bien.
  Y un domingo se puede coordinar el desayuno del martes con cadete: si la charla
  es de otro día, no se toca.
*/
import { NO_ES_UNA_OFERTA, OFRECE_EL_CADETE, plano } from './cadete.js';
import { esDomingo } from './rules.js';

interface Mensaje {
  direction: string;
  text: string | null;
}

export const FRASE_DOMINGO =
  'Hoy es domingo y no tenemos cadete 🙈 pero podés mandar un Uber a buscarlo o pasar a retirarlo por el local.';

const oraciones = (t: string): string[] => t.split(/\n+|(?<=[.!?])\s+/).filter((o) => o.trim());
const OTRO_DIA =
  /(?<!\b(?:la|de|esta) )\bmanana\b|\b(?:lunes|martes|miercoles|jueves|viernes|sabado)\b|\b\d{1,2}\s*\/\s*\d{1,2}\b|\b\d{1,2} de (?:enero|febrero|diciembre)\b/;
const LO_LLEVAMOS = /\b(?:te |se )?l[oa]s? (?:llevamos|llevemos|mandamos|mandemos|enviamos|enviemos)\b/;
const HAY_ENVIOS = /\b(?:si,? )?(?:estamos (?:haciendo|con)|hacemos|tenemos|realizamos) envios?\b/;
// "No tiene envío con cadete nuestro", "las tortas no viajan con cadete".
const NO_VIAJA = /\bno (?:tienen?|viajan?|van?|salen?|se envian?|lleva\w*)\b/;
// "La gift card te la enviamos digital por el chat".
const POR_CHAT = /\b(?:digital|chat|foto|fotos|imagen|link|carta|alias|ubicacion|comprobante)\b/;
const NIEGA = /\b(?:no|sin|solo hacemos|dentro de tucuman)\b/;

// "¿Están haciendo envíos?" → "Sí! Contame qué buscabas": un sí a secas también promete.
const PREGUNTA_ENVIO = /\b(?:envios?|envian|mandan|llevan a domicilio|delivery)\b/;
const SI_A_SECAS = /^(?:hol[ai]\w*[^.!?\n]{0,25}[!.,]*\s*)?(?:si|claro|obvio|por supuesto)\b/;
const DICE_COMO = /\b(?:uber|cadete|retir\w*|domingos?|a domicilio)\b/;

/** La oración que un domingo ofrece llevarlo nosotros, o null. */
export function ofreceCadeteEnDomingo(texto: string, charla: Mensaje[], hoy: string): string | null {
  if (!esDomingo(hoy)) return null;
  const t = plano(texto);
  // El local abre de lunes a sábado... nombrar los días en el horario no es hablar de otra fecha.
  if (OTRO_DIA.test(t) && !/\bhoy\b/.test(t)) return null;
  const previos = plano(charla.slice(-6).map((m) => m.text ?? '').join(' \n '));
  if (OTRO_DIA.test(previos) && !/\bhoy\b/.test(t)) return null;
  if (/\bdomingos?\b[^.!?\n]{0,60}\bno\b|\bno\b[^.!?\n]{0,60}\bdomingos?\b/.test(t)) return null;
  const conUber = /\buber\b/.test(t);
  for (const o of oraciones(texto)) {
    const p = plano(o);
    if (NO_ES_UNA_OFERTA.some((re) => re.test(p)) || NO_VIAJA.test(p) || POR_CHAT.test(p)) continue;
    if (OFRECE_EL_CADETE.some((re) => re.test(p))) return o.trim();
    if (NIEGA.test(p) || conUber) continue;
    if (LO_LLEVAMOS.test(p) || HAY_ENVIOS.test(p)) return o.trim();
  }
  const ultimo = plano(charla.filter((m) => m.direction === 'in').at(-1)?.text ?? '');
  if (PREGUNTA_ENVIO.test(ultimo) && !OTRO_DIA.test(ultimo) && SI_A_SECAS.test(t) && !DICE_COMO.test(t)) {
    return oraciones(texto).find((o) => /\b(?:si|claro|obvio|por supuesto)\b/.test(plano(o)))?.trim() ?? null;
  }
  return null;
}

export function corregirCadeteEnDomingo(texto: string, charla: Mensaje[], hoy: string): string {
  let t = texto;
  let dicho = false;
  for (let i = 0; i < 4; i++) {
    const mal = ofreceCadeteEnDomingo(t, charla, hoy);
    if (!mal) break;
    t = t.replace(mal, dicho ? '' : FRASE_DOMINGO);
    dicho = true;
  }
  return t.replace(/\n{3,}/g, '\n\n').trim();
}
