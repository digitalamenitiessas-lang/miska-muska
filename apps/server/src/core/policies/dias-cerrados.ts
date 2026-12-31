/*
  DÍAS EN QUE EL LOCAL NO ABRE (Agus, 23/12/2026): "25 y 1 cerrado. No se toman
  pedidos ni reservas".

  Son dos cosas, y van las dos:
  - para esas fechas no se carga nada: ni retiro, ni envío, ni reserva;
  - y esos días, escriba quien escriba, el bot contesta dudas pero no toma
    pedidos ni cobra, igual que de noche (ver `sePuedenTomarPedidos`).

  Las fechas van con el año: pasadas, esto se apaga solo.
*/
import { localToday } from '../store/db.js';

export const DIAS_CERRADOS: readonly string[] = ['2026-12-25', '2027-01-01'];

export const esDiaCerrado = (fecha: string | null | undefined): boolean =>
  !!fecha && DIAS_CERRADOS.includes(fecha.slice(0, 10));

export const masDias = (fecha: string, n: number): string => {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** "2026-12-25" → "viernes 25/12". */
export const diaCorto = (fecha: string): string => {
  const d = new Date(`${fecha}T12:00:00Z`);
  return `${DIAS[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
};

/** El primer día abierto después de esa fecha. */
export function proximoDiaAbierto(fecha: string): string {
  let f = masDias(fecha, 1);
  while (esDiaCerrado(f)) f = masDias(f, 1);
  return f;
}

/** Lo que lee el modelo en el contexto del día. null cuando ya no queda ninguno. */
export function avisoDiasCerrados(hoy: string = localToday()): string | null {
  const quedan = DIAS_CERRADOS.filter((f) => f >= hoy);
  if (!quedan.length) return null;
  const lista = quedan.map(diaCorto).join(' y el ');
  return (
    `DÍAS CERRADOS: el ${lista} el local NO ABRE.\n` +
    '- Para esos días no se toma NADA: ni pedidos, ni retiros, ni envíos, ni reservas. No lo ' +
    'consultes ni lo ofrezcas: si lo piden, decí que ese día está cerrado y ofrecé el día ' +
    'anterior o el siguiente.' +
    (esDiaCerrado(hoy)
      ? `\n- HOY ESTÁ CERRADO. No ofrezcas nada para hoy ni digas "hoy tenemos". El próximo día ` +
        `abierto es el ${diaCorto(proximoDiaAbierto(hoy))}.`
      : '')
  );
}

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const MESES: Record<string, string> = { '01': 'enero', '12': 'diciembre' };

/** Las formas de nombrar un día cerrado, contando "hoy" y "mañana". */
export function nombra(oracion: string, fecha: string, hoy: string): boolean {
  const dia = Number(fecha.slice(8, 10));
  const mes = fecha.slice(5, 7);
  const n = dia === 1 ? '(?:1|1ro|1°|1º|primero)' : String(dia);
  const semana = plano(diaCorto(fecha).split(' ')[0]);
  const formas = [
    `(?<![\\d/])0?${dia}\\s*/\\s*0?${Number(mes)}(?![\\d/]*\\d)`,
    `(?<!\\d)${n}\\s+de\\s+${MESES[mes]}`,
    `\\b${semana}\\s+${n}(?![\\d/:°º])`,
  ];
  if (fecha === hoy) formas.push('\\bhoy\\b');
  if (fecha === masDias(hoy, 1)) {
    // "a la mañana" es la parte del día, no el día siguiente.
    formas.push('(?<!\\b(?:la|de|esta|pasado)\\s)\\bmanana\\b');
  }
  return new RegExp(formas.join('|')).test(oracion);
}

const NIEGA = /\b(?:no|cerrad[oa]s?|cerramos|ni|tampoco|sin atencion)\b/;
const OFRECE =
  /\b(?:retir\w*|pas(?:as|ar|a|en|es)\s+a?\s*(?:busc\w*|por)|busc(?:as|ar|arlo|arla)|abrimos|abierto|abre|atendemos|te esperamos|entreg\w*|envi\w*|te lo llevamos|llega\w*|qued(?:o|a)\s+(?:encargad|anotad|reservad|para)\w*|encarg\w*|reserv\w*|anot\w*|listo|lista|de \d{1,2}(?::\d{2})? a \d{1,2})\b/;

const oraciones = (texto: string): string[] => texto.split(/(\n+|(?<=[.!?])\s+)/);

/** Qué día cerrado da por abierto esa oración, o null. */
const diaMal = (oracion: string, hoy: string): string | null => {
  const o = plano(oracion);
  if (NIEGA.test(o) || !OFRECE.test(o)) return null;
  return DIAS_CERRADOS.find((f) => f >= hoy && nombra(o, f, hoy)) ?? null;
};

/** El primer día cerrado para el que el mensaje ofrece algo, o null. */
export function ofreceDiaCerrado(texto: string, hoy: string = localToday()): string | null {
  for (const o of oraciones(texto)) {
    const f = diaMal(o, hoy);
    if (f) return f;
  }
  return null;
}

/** Cambia esas oraciones por la verdad; el resto del mensaje no se toca. */
export function corregirDiaCerrado(texto: string, hoy: string = localToday()): string {
  const dichos = new Set<string>();
  return oraciones(texto)
    .map((o, k) => {
      if (k % 2) return o;
      const f = diaMal(o, hoy);
      if (!f) return o;
      if (dichos.has(f)) return '';
      dichos.add(f);
      return `El ${diaCorto(f)} estamos cerrados 🙈 Volvemos a abrir el ${diaCorto(proximoDiaAbierto(f))}.`;
    })
    .join('')
    .trim();
}

/*
  "EL 1 Y 2 DE ENERO EL LOCAL ESTÁ CERRADO" (monitor, 30/12). Cierra solo el 1:
  a Arlene, que quería festejar el cumple, le sacó un día que sí se podía.
*/
const CIERRA = /\b(?:cerrad[oa]s?|cerramos|no abrimos|no abre|no atendemos|no trabajamos)\b/;
const NUMEROS =
  /(?<![\d$.,:/])(\d{1,2})(?:\s*(?:,|y|e|o|ni)\s*(?:el\s+)?(\d{1,2}))?(?:\s*(?:,|y|e|o|ni)\s*(?:el\s+)?(\d{1,2}))?\s+de\s+(enero|diciembre)\b/g;
const CON_BARRA = /(?<![\d/])(\d{1,2})\/(0?1|12)(?![\d/])/g;

/** Los días, de los próximos diez, que la oración da por cerrados y no lo están. */
const cierraDeMas = (oracion: string, hoy: string): string[] => {
  const o = plano(oracion);
  // "El 1 cerramos y el 2 abrimos", "atendemos hasta las 16": ahí ya dice cuál abre.
  if (!CIERRA.test(o) || /(?<!\bno )\b(?:abrimos|abre|abrir|atendemos|atendiendo|hasta las|a las \d{1,2})\b/.test(o)) return [];
  const dichos = new Set<string>();
  for (const m of o.matchAll(NUMEROS)) {
    for (const d of [m[1], m[2], m[3]]) if (d) dichos.add(`${m[4] === 'enero' ? '01' : '12'}-${d.padStart(2, '0')}`);
  }
  for (const m of o.matchAll(CON_BARRA)) dichos.add(`${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`);
  return Array.from({ length: 11 }, (_, i) => masDias(hoy, i)).filter((f) => dichos.has(f.slice(5)) && !esDiaCerrado(f));
};

/** El primer día que da por cerrado sin estarlo, o null. */
export function cierraUnDiaAbierto(texto: string, hoy: string = localToday()): string | null {
  for (const o of oraciones(texto)) {
    const [f] = cierraDeMas(o, hoy);
    if (f) return f;
  }
  return null;
}

/** Último recurso: la oración dice qué día cierra de verdad y cuál abre. */
export function corregirCierraDeMas(texto: string, hoy: string = localToday()): string {
  return oraciones(texto)
    .map((o, k) => {
      const de = k % 2 ? [] : cierraDeMas(o, hoy);
      if (!de.length) return o;
      const cierra = DIAS_CERRADOS.filter((f) => f >= hoy);
      return (
        (cierra.length ? `Cerramos solo el ${cierra.map(diaCorto).join(' y el ')}. ` : '') +
        `El ${de.map(diaCorto).join(' y el ')} abrimos.`
      );
    })
    .join('')
    .trim();
}

/** El día de mañana, si el último mensaje con el alias dijo que el pedido era para mañana. */
export function diaDichoConElAlias(
  charla: { direction: string; text: string; createdAt: string }[],
  alias: string | null | undefined,
  hoy: string,
): string | null {
  const a = alias?.trim().toLowerCase();
  if (!a) return null;
  const m = [...charla].reverse().find((x) => x.direction === 'out' && (x.text ?? '').toLowerCase().includes(a));
  if (!m || Date.now() - Date.parse(m.createdAt) > 12 * 3_600_000) return null;
  const manana = masDias(hoy, 1);
  const o = plano(m.text);
  return nombra(o, manana, hoy) && !/\bhoy\b/.test(o) ? manana : null;
}
