/*
  DÍAS EN QUE EL LOCAL ABRE, PERO EN OTRO HORARIO (Agus, 26/12/2026: el 31 abren
  "de 8 a 18 hs", "pero pueden retirar de 11 a 16 hs"). Son dos horarios:
  - el del local, que vale para envíos y para lo que se compra en el día;
  - el de retiro, para lo que se encarga de antes (incluye el Uber que manda el
    cliente). El mismo 31, lo que hay en el mostrador se retira hasta el cierre.

  Las fechas van con el año: pasadas, esto se apaga solo. Los días que no abre
  están en dias-cerrados.ts.
*/
import { localToday } from '../store/db.js';
import { diaCorto, nombra } from './dias-cerrados.js';

export interface HorarioEspecial {
  /** En minutos desde las 0. */
  abre: number;
  cierra: number;
  /** Como se le dice a la clienta. */
  texto: string;
  /** Cuándo se retira lo encargado de antes. */
  retiro: { desde: number; hasta: number; texto: string };
}

export const HORARIOS_ESPECIALES: Readonly<Record<string, HorarioEspecial>> = {
  // Agus dijo 8 a 18, pero el 31 al mediodía el local les escribía a las clientas "16hs cerramos" (ok de Lu, 31/12).
  '2026-12-31': { abre: 8 * 60, cierra: 16 * 60, texto: 'de 8 a 16 hs', retiro: { desde: 11 * 60, hasta: 16 * 60, texto: 'de 11 a 16 hs' } },
};

export const horarioEspecial = (fecha: string | null | undefined): HorarioEspecial | null =>
  (fecha && HORARIOS_ESPECIALES[fecha.slice(0, 10)]) || null;

/** Lo que lee el modelo en el contexto del día. null cuando ya no queda ninguno. */
export function avisoHorarioEspecial(hoy: string = localToday()): string | null {
  const quedan = Object.keys(HORARIOS_ESPECIALES).filter((f) => f >= hoy);
  if (!quedan.length) return null;
  return quedan
    .map((f) => {
      const h = HORARIOS_ESPECIALES[f];
      return (
        `HORARIO ESPECIAL: ${f === hoy ? 'HOY, ' : 'el '}${diaCorto(f)}, el local abre ${h.texto}, de corrido. ` +
        'Ese día no valen el corte del mediodía ni las 21:30: no hay retiros ni envíos después de ' +
        `las ${h.cierra / 60}. ` +
        (f === hoy
          ? `Lo que ya estaba encargado y los BOX NAVIDEÑOS (Degustación y Popurrí Navideño), aunque los pidan hoy, se ` +
            `retiran ${h.retiro.texto}; lo demás que se compra hoy, hasta el cierre. ` +
            `HOY SE CIERRA A LAS ${h.cierra / 60}: si en la charla se dijo otra hora, vale esta, y no ofrezcas nada para después.`
          : `LO QUE SE ENCARGA PARA ESE DÍA SE RETIRA ${h.retiro.texto.toUpperCase()} (o lo busca un Uber en ese ` +
            'horario). No preguntes a qué hora viene: decile esa franja. Si pide otra hora, decile el horario de retiro.')
      );
    })
    .join('\n');
}

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const NIEGA = /\b(?:no|ni|tampoco|cerrad[oa]s?|cerramos(?! (?:hoy )?a las))\b/;
/** "Estamos hasta las 18", "cerramos a las 18": sin decir el día, es hoy. */
const DEL_CIERRE = /\b(?:cerramos|cierra\w*|abiert[oa]s?|atend\w+|estamos|recibimos|hasta las)\b/;
const DIA = 'lunes|martes|miercoles|jueves|viernes|sabado|domingo';

const oraciones = (texto: string): string[] => texto.split(/(\n+|(?<=[.!?])\s+)/);

/** Las horas que dice la oración, en minutos. Ni precios, ni fechas, ni "1/2 kg". */
function horas(o: string): number[] {
  const salen: number[] = [];
  const pon = (h: string, m: string | undefined, resto = '') => {
    let n = Number(h);
    if (n > 23) return;
    if (n >= 1 && n <= 11 && /^\s*(?:hs?\b\.?|horas)?\s*(?:de|a|por) la (?:tarde|noche)/.test(resto)) n += 12;
    salen.push(n * 60 + Number(m ?? 0));
  };
  for (const m of o.matchAll(/(?<![\d/$.,])(\d{1,2}):([0-5]\d)(?!\d)/g)) pon(m[1], m[2], o.slice(m.index! + m[0].length));
  for (const m of o.matchAll(/\ba las (\d{1,2})(?![\d:.,/])/g)) pon(m[1], undefined, o.slice(m.index! + m[0].length));
  for (const m of o.matchAll(/\b(?:hasta|antes de) las (\d{1,2})(?![\d:.,/])/g)) pon(m[1], undefined, o.slice(m.index! + m[0].length));
  for (const m of o.matchAll(/(?<![\d/$.,:])(\d{1,2})\s*(?:hs|horas)\b/g)) pon(m[1], undefined, o.slice(m.index! + m[0].length));
  for (const m of o.matchAll(/\bde (?:las )?\d{1,2}(?::\d{2})? a (?:las )?(\d{1,2})(?![\d:.,/])/g)) {
    pon(m[1], undefined, o.slice(m.index! + m[0].length));
  }
  return salen;
}

/** Nombra esa fecha y ningún otro día: "29, 30 o 31" no cuenta. */
function soloEseDia(o: string, fecha: string, hoy: string): boolean {
  const dia = Number(fecha.slice(8, 10));
  if (!nombra(o, fecha, hoy) && !new RegExp(`\\bel ${dia}(?![\\d/:.,])`).test(o)) return false;
  return !nombraOtroDia(o, fecha, hoy);
}

function manana(hoy: string): string {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function nombraOtroDia(o: string, fecha: string, hoy: string): boolean {
  const dia = Number(fecha.slice(8, 10));
  const semana = plano(diaCorto(fecha).split(' ')[0]);
  if ([...o.matchAll(new RegExp(`\\b(?:${DIA})\\b`, 'g'))].some((m) => m[0] !== semana)) return true;
  if ([...o.matchAll(/(?<![\d/$.,:])(\d{1,2})(?=\s*(?:de (?:diciembre|enero)|\/\s*\d{1,2}(?!\d)|,\s*\d{1,2}\b| (?:o|y) (?:el )?(?:\w+ )?\d{1,2}\b(?!:)))/g)]
    .some((m) => Number(m[1]) >= 25 && Number(m[1]) !== dia)) return true;
  if (/\bel (?:2[5-9]|30)(?![\d/:.,])/.test(o)) return true;
  // "Mañana" es otro día, salvo que mañana sea esa fecha. "A la mañana" es la hora.
  if (fecha !== manana(hoy) && /(?<!\b(?:la|de|esta|pasado)\s)\bmanana\b/.test(o)) return true;
  return fecha !== hoy && /\bhoy\b/.test(o);
}

const RETIRA = /\b(?:retir\w*|pas(?:as|ar|a|es|e)\b|busc\w*|te esper\w*|uber|venis|venir|vengas)/;
const ABRE = /\b(?:abr\w+|atend\w+|estamos|el local (?:esta|abre)|horario del local|envi\w+|llev\w+|cadete)\b/;

/** La franja de retiro está dicha: "abrimos de 8 a 18 y se retira de 11 a 16". */
const diceLaFranja = (o: string): boolean => /\b11(?::00)?(?: ?hs)? (?:a|y|hasta) (?:las )?16\b/.test(o);

/** La hora en que empieza una franja: "de 8 a 18", "desde las 9". */
const arranques = (o: string): number[] =>
  [...o.matchAll(/\b(?:de|desde) (?:las )?(\d{1,2})(?::(\d{2}))?(?: ?hs)?(?= (?:a|hasta) (?:las )?\d| en adelante|$|[.,!])/g)]
    .filter((m) => Number(m[1]) <= 23)
    .map((m) => Number(m[1]) * 60 + Number(m[2] ?? 0));

/*
  UN BOX NAVIDEÑO PEDIDO EL MISMO 31 TAMBIÉN SE RETIRA DE 11 A 16 (monitor,
  31/12). A Sabri, por un Degustación, le dijo "tenés hasta las 18 hs para
  retirarlo". Hasta el cierre es lo del mostrador.
*/
const BOX_NAVIDENO = /\bdegustaci|\bpopurr?i navide|\bbox(?:es)? navide/;
const OTRO_PRODUCTO = /\bpan(?:es)? dulces?\b|\bbudin|\bcookies?\b|\bbrownies?\b|\btortas?\b|\balfajor|\bdesayuno|\bmuffin|\bpopurr?i\b|\brequete/;

/** ¿Se está hablando de un box navideño? Manda el mensaje; si no nombra nada, lo último que se nombró. */
export function hablaDeBoxNavideno(mensaje: string, anteriores: string[]): boolean {
  for (const t of [mensaje, ...[...anteriores].reverse()].map(plano)) {
    if (BOX_NAVIDENO.test(t)) return true;
    if (OTRO_PRODUCTO.test(t)) return false;
  }
  return false;
}
/** "A las 08:00 alguien del local te confirma": es cuándo le contestan, no cuándo retira. */
const LE_CONTESTAN = /\bconfirm|\bte lo tom|\bse lo tom|\bcomunic|\bescrib|\bavis/;

interface Mala {
  fecha: string;
  retiro: boolean;
}

/**
 * Las oraciones que dan para ese día una hora en la que ya cerró. El día se
 * arrastra: "Lo retirás el jueves 31.\nDe 16:00 a 21:30" también está mal.
 */
function malas(texto: string, hoy: string, boxHoy = false): Map<number, Mala> {
  const salen = new Map<number, Mala>();
  const vigentes = Object.keys(HORARIOS_ESPECIALES).filter((f) => f >= hoy);
  if (!vigentes.length) return salen;
  // Con un box navideño, "tenés hasta las 18 para retirarlo" es hoy aunque no diga el día.
  let enTema: string | null = boxHoy && vigentes.includes(hoy) ? hoy : null;
  let retirando = false;
  const otroDiaEnElMensaje = nombraOtroDia(plano(texto), hoy, hoy);
  oraciones(texto).forEach((cruda, k) => {
    if (k % 2) return;
    const o = plano(cruda);
    const dicha = vigentes.find((f) => soloEseDia(o, f, hoy)) ?? null;
    if (dicha !== null && dicha !== enTema) retirando = false;
    if (dicha) enTema = dicha;
    else if (!enTema && vigentes.includes(hoy) && !otroDiaEnElMensaje && DEL_CIERRE.test(o)) enTema = hoy;
    else if (enTema && nombraOtroDia(o, enTema, hoy)) enTema = null;
    if (!enTema || NIEGA.test(o)) return;
    const h = HORARIOS_ESPECIALES[enTema];
    if (RETIRA.test(o)) retirando = true;
    // Lo encargado de antes se retira en su franja; el mismo día vale hasta el cierre.
    const deBox = boxHoy && (BOX_NAVIDENO.test(o) || !OTRO_PRODUCTO.test(o)) && (RETIRA.test(o) || !LE_CONTESTAN.test(o));
    const retiro = (enTema !== hoy || deBox) && retirando && (RETIRA.test(o) || !ABRE.test(o));
    const dichas = horas(o);
    const mal =
      dichas.some((x) => x > h.cierra) ||
      (retiro &&
        !diceLaFranja(o) &&
        [...dichas, ...arranques(o)].some((x) => x < h.retiro.desde || x > h.retiro.hasta));
    if (mal) salen.set(k, { fecha: enTema, retiro });
  });
  return salen;
}

/*
  CUANDO LA ORACIÓN NOMBRA DOS DÍAS (monitor, 29/12: "para el miércoles 30
  (retira de 14 a 21 hs) o el jueves 31 (retira de 14 a 21 hs)"). `malas` las
  deja pasar enteras, porque la hora puede ser del otro día. Acá se parte en
  tramos: a cada día le toca lo que viene hasta que se nombra el siguiente.
*/
interface Tramo {
  fecha: string;
  retiro: boolean;
  /** Dónde está la hora equivocada, en la oración. */
  desde: number;
  hasta: number;
  /** "el 30 o el 31 de 14 a 21": la hora era del otro día, y va detrás de él. */
  delOtro: number | null;
}

const RANGO = String.raw`(?:de|desde) (?:las )?\d{1,2}(?::\d{2})?(?: ?hs)? (?:a|hasta) (?:las )?\d{1,2}(?::\d{2})?(?: ?hs\b)?`;
const HORA_DICHA = new RegExp(`\\b${RANGO}(?:,? (?:y|o) ${RANGO})?|\\b(?:a|hasta|desde|antes de) las \\d{1,2}(?::\\d{2})?(?: ?hs\\b)?`);
const ALGUN_DIA = new RegExp(
  `\\b(${DIA})\\b(?: (\\d{1,2})(?![\\d:]))?|(?<![\\d/$.,:])(\\d{1,2})(?!\\d|[:.]\\d|,\\d|\\s*(?:hs|horas|kg|min|porc|cuotas|%))|` +
    '\\b(hoy)\\b|(?<!\\b(?:la|de|esta|pasado)\\s)\\b(manana)\\b|\\b((?:ano nuevo|fin de ano))\\b',
  'g',
);

function tramosMalos(cruda: string, hoy: string, boxHoy = false): Tramo[] {
  const o = plano(cruda);
  // Los índices se usan sobre la oración con acentos: si no coinciden, no se toca.
  if (o.length !== cruda.length) return [];
  const salen: Tramo[] = [];
  for (const fecha of Object.keys(HORARIOS_ESPECIALES).filter((f) => f >= hoy)) {
    if (!nombraOtroDia(o, fecha, hoy)) continue;
    const h = HORARIOS_ESPECIALES[fecha];
    const dia = Number(fecha.slice(8, 10));
    const semana = plano(diaCorto(fecha).split(' ')[0]);
    // "El jueves" a secas es esa fecha solo si es el próximo jueves.
    const estaSemana = Date.parse(fecha) - Date.parse(hoy) < 7 * 86_400_000;
    const dias = [...o.matchAll(ALGUN_DIA)]
      .filter((m) => m[3] === undefined || Number(m[3]) >= 25 || /\bel $/.test(o.slice(0, m.index)))
      .map((m) => ({
        i: m.index!,
        fin: m.index! + m[0].length,
        es:
          (m[1] !== undefined && m[1] === semana && (m[2] === undefined ? estaSemana : Number(m[2]) === dia)) ||
          (m[3] !== undefined && Number(m[3]) === dia) ||
          (m[4] !== undefined && fecha === hoy) ||
          (m[5] !== undefined && fecha === manana(hoy)),
      }));
    dias.forEach((d, k) => {
      if (!d.es) return;
      const tramo = o.slice(d.fin, dias[k + 1]?.i ?? o.length);
      const hora = HORA_DICHA.exec(tramo);
      if (!hora || NIEGA.test(tramo.slice(0, hora.index + hora[0].length))) return;
      const desde = d.fin + hora.index;
      const hasta = desde + hora[0].length;
      // ¿Habla de retirar o de que abren? Manda lo último dicho antes de la hora.
      const antes = o.slice(0, desde);
      const ultimo = (r: RegExp) => [...antes.matchAll(new RegExp(r.source, 'g'))].at(-1)?.index ?? -1;
      const retira = ultimo(RETIRA);
      const abre = ultimo(ABRE);
      const retiro = (fecha !== hoy || boxHoy) && (retira > abre || (abre < 0 && RETIRA.test(o)));
      const dichas = [...hora[0].matchAll(/(\d{1,2})(?::(\d{2}))?/g)].map((m) => Number(m[1]) * 60 + Number(m[2] ?? 0));
      if (!dichas.some((x) => x > h.cierra || (retiro && (x < h.retiro.desde || x > h.retiro.hasta)))) return;
      const previo = dias[k - 1];
      const union = previo && !previo.es ? /^( de \w+)?\s*(?:,|\b[oyu]\b)\s*(?:el )?$/.exec(o.slice(previo.fin, d.i)) : null;
      salen.push({ fecha, retiro, desde, hasta, delOtro: union ? previo.fin + (union[1]?.length ?? 0) : null });
    });
  }
  return salen;
}

const corregirTramos = (cruda: string, hoy: string, boxHoy = false): string =>
  tramosMalos(cruda, hoy, boxHoy)
    .sort((a, b) => b.desde - a.desde)
    .reduce((t, m) => {
      const h = HORARIOS_ESPECIALES[m.fecha];
      const bien = m.retiro ? h.retiro.texto : h.texto;
      const cambiada = t.slice(0, m.desde) + bien + t.slice(m.hasta);
      if (m.delOtro === null) return cambiada;
      return `${cambiada.slice(0, m.delOtro)} ${t.slice(m.desde, m.hasta)}${cambiada.slice(m.delOtro)}`;
    }, cruda);

/** La fecha para la que el mensaje da una hora con el local ya cerrado, o null. */
export const horaFueraDelEspecial = (texto: string, hoy: string = localToday(), boxHoy = false): string | null =>
  [...malas(texto, hoy, boxHoy).values()][0]?.fecha ??
  oraciones(texto).flatMap((o) => tramosMalos(o, hoy, boxHoy))[0]?.fecha ??
  null;

const HORARIO_COMUN =
  /de (?:las )?8(?::00)?(?: ?hs)? a (?:las )?13:30(?: ?hs)?,?(?: (?:y|o|u))?(?: de)? (?:las )?16(?::00)?(?: ?hs)? a (?:las )?21:30(?: ?hs\b\.?)?/gi;

/** Pone el horario de ese día; el resto del mensaje no se toca. */
export function corregirHoraEspecial(texto: string, hoy: string = localToday(), boxHoy = false): string {
  const mal = malas(texto, hoy, boxHoy);
  return oraciones(texto)
    .map((o, k) => {
      const m = mal.get(k);
      if (!m) return corregirTramos(o, hoy, boxHoy);
      const h = HORARIOS_ESPECIALES[m.fecha];
      const cambiada = o.replace(HORARIO_COMUN, m.retiro ? h.retiro.texto : h.texto);
      if (cambiada !== o && !horas(plano(cambiada)).some((x) => x > h.cierra)) return cambiada;
      return m.retiro
        ? `El ${diaCorto(m.fecha)} se retira ${h.retiro.texto}.`
        : `El ${diaCorto(m.fecha)} el local abre ${h.texto}.`;
    })
    .join('')
    .trim();
}

/**
 * La franja de un pedido para ese día. `tarde` si empieza fuera del horario; si
 * solo se pasa de un lado ("16:00 a 21:30"), se recorta. `retiro` es lo que se
 * encarga de antes y se retira: va en la franja de retiro y no en la del local.
 */
export function franjaEspecial(
  fecha: string | null | undefined,
  hora: string | null | undefined,
  retiro = false,
): { tarde: boolean; hora: string | null | undefined } {
  const h = horarioEspecial(fecha);
  if (!h || !hora) return { tarde: false, hora };
  const m = /^\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs)?\s*(?:(?:a|-|–)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:hs)?)?\s*$/i.exec(hora);
  if (!m) return { tarde: false, hora };
  const abre = retiro ? h.retiro.desde : 0;
  const cierra = retiro ? h.retiro.hasta : h.cierra;
  const pide = Number(m[1]) * 60 + Number(m[2] ?? 0);
  const hastaPide = m[3] === undefined ? null : Number(m[3]) * 60 + Number(m[4] ?? 0);
  if (hastaPide === null) return { tarde: pide < abre || pide > cierra || (!retiro && pide >= cierra), hora };
  if (pide >= cierra || hastaPide <= abre) return { tarde: true, hora };
  if (pide >= abre && hastaPide <= cierra) return { tarde: false, hora };
  const desde = Math.max(pide, abre);
  const hasta = Math.min(hastaPide, cierra);
  const hhmm = (x: number) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
  return { tarde: false, hora: `${hhmm(desde)} a ${hhmm(hasta)}` };
}
