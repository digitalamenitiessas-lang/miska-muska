/*
  REVISIONES DEL MENSAJE ANTES DE QUE SALGA.

  Salieron de revisar una por una las 395 charlas del 16 al 18/12: 270
  errores del bot. Estos son los que se pueden ver en el texto sin adivinar, y
  que el local vio más:

    - PRECIO QUE NO SE DIO. "¿Cuánto cuesta el BOX FELICES FIESTAS?" (la
      pregunta del anuncio) y el bot contestaba "hoy no hay stock, pero lo
      podés encargar" sin el precio. Pasó en más de veinte charlas.
    - "YA NOS PONEMOS A ARMAR" para un pedido de otro día. La clienta entiende
      que en unos minutos está, y manda a alguien.
    - DÍA Y FECHA QUE NO COINCIDEN. "el domingo 21" (el 21 es lunes), "el
      sábado 20", "desde mañana martes 15" el 16/12.
    - ALERGIAS. A una clienta con una amiga alérgica al chocolate le ofreció la
      Kinder y la doble oreo como "sin chocolate".

  Cada una devuelve qué está mal, para que el cerebro rehaga el mensaje una
  vez con una nota. Ninguna reescribe el texto: lo que falta acá (un precio,
  una fecha) solo lo puede poner bien el modelo con el contexto.
*/

const sinTildes = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/* ---------------------------------------------------------------- precio */

/** ¿El cliente pregunta cuánto sale algo? */
export function preguntaElPrecio(texto: string): boolean {
  const t = sinTildes(texto);
  // El costo del envío no está en el catálogo: lo confirma el local, y decir
  // "alguien te confirma el costo" es la respuesta correcta.
  if (/\b(envio|envios|cadete|delivery|uber|flete|mandar|llevar)\b/.test(t)) return false;
  return /\b(cuanto (sale|salen|cuesta|cuestan|esta|estan|es|vale|valen|seria|sale el|me sale)|cuanto\?|precio|precios|valor|cotiz|que precio)\b/.test(
    t,
  );
}

/** ¿El mensaje tiene algún precio escrito? */
export const tienePrecio = (texto: string): boolean => /\$\s?\d/.test(texto);

/* ------------------------------------------------- cierre de otro día */

const ARMANDO_YA =
  /\bya nos ponemos a armar\b|\bpuede demorar unos minutos\b|\bya lo estamos (armando|preparando)\b/i;

/** ¿Dice que el pedido se arma ya, cuando es para otro día? */
export const diceQueSeArmaYa = (texto: string): boolean => ARMANDO_YA.test(texto);

/* ---------------------------------------------------------------- fechas */

const DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const aFecha = (iso: string): Date => new Date(`${iso}T12:00:00Z`);
const iso = (d: Date): string => d.toISOString().slice(0, 10);

/** "miércoles 23 de diciembre" */
export function fechaLegible(isoFecha: string): string {
  const d = aFecha(isoFecha);
  const dia = DIAS[d.getUTCDay()].replace('miercoles', 'miércoles').replace('sabado', 'sábado');
  return `${dia} ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}

/** Los próximos días, para que el modelo no tenga que calcular el calendario. */
export function calendario(hoy: string, dias = 10): string {
  const base = aFecha(hoy);
  return Array.from({ length: dias }, (_, i) => {
    const d = new Date(base.getTime() + i * 86_400_000);
    return `${i === 0 ? 'hoy ' : i === 1 ? 'mañana ' : ''}${fechaLegible(iso(d))}`;
  }).join(', ');
}

/**
 * Resuelve "21" o "21/12" o "21 de diciembre" a una fecha cerca de hoy: el mes
 * que se dijo, o si no se dijo, el de hoy si el día no pasó hace más de una
 * semana, y si no el que viene.
 */
function resolver(dia: number, mes: number | null, hoy: string): Date | null {
  const h = aFecha(hoy);
  let anio = h.getUTCFullYear();
  let m = mes ?? h.getUTCMonth();
  if (mes === null && dia < h.getUTCDate() - 7) m += 1;
  if (mes !== null && mes < h.getUTCMonth() - 6) anio += 1;
  const d = new Date(Date.UTC(anio, m, dia, 12));
  return d.getUTCDate() === dia ? d : null;
}

/*
  "EL 3 DE ENERO (QUE ES SÁBADO) O EL 4 (DOMINGO)" (monitor, 30/12): el número va
  adelante, y solo se miraba al revés. El 3 es domingo.
*/
const AL_REVES =
  /\bel (\d{1,2})(?:\s+de\s+([a-z]+)|\s*\/\s*(\d{1,2}))?(?:\s*\(\s*(?:que\s+)?(?:(?:es|cae)\s+)?(?:un\s+)?|,?\s+que\s+(?:es|cae)\s+(?:un\s+)?)(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\b/g;
function alReves(t: string): { dicho: string; dia: number; mes: number | null; semana: string; fin: number }[] {
  return [...t.matchAll(AL_REVES)].flatMap((m) => {
    const mesNombre = m[2] ? MESES.indexOf(m[2]) : -1;
    if (m[2] && mesNombre < 0) return [];
    const mes = m[3] ? Number(m[3]) - 1 : mesNombre >= 0 ? mesNombre : null;
    return [{ dicho: m[0], dia: Number(m[1]), mes, semana: m[4]!, fin: m.index + m[0].length }];
  });
}

/** Último recurso para esa forma: el día de la semana que corresponde. */
export function corregirDiaDeLaSemana(texto: string, hoy: string): string {
  // Letra por letra, para que las posiciones sean las del original.
  const t = [...texto].map((c) => sinTildes(c).padEnd(c.length, ' ').slice(0, c.length)).join('');
  let s = texto;
  for (const m of alReves(t).reverse()) {
    const fecha = resolver(m.dia, m.mes, hoy);
    if (!fecha || DIAS[fecha.getUTCDay()] === m.semana) continue;
    s = s.slice(0, m.fin - m.semana.length) + fechaLegible(iso(fecha)).split(' ')[0] + s.slice(m.fin);
  }
  return s;
}

/**
 * Lo que está mal con las fechas del mensaje: un día de la semana que no
 * coincide con el número ("domingo 21" cuando el 21 es lunes), o "mañana" /
 * "hoy" con una fecha que no es mañana ni hoy.
 */
export function fechasMal(texto: string, hoy: string): string[] {
  const t = sinTildes(texto);
  const mal: string[] = [];
  const re =
    /\b(domingo|lunes|martes|miercoles|jueves|viernes|sabado)\s+(\d{1,2})(?:\s+de\s+([a-z]+)|\s*\/\s*(\d{1,2}))?/g;
  for (const m of t.matchAll(re)) {
    const dia = Number(m[2]);
    const mesNombre = m[3] ? MESES.indexOf(m[3]) : -1;
    const mes = m[4] ? Number(m[4]) - 1 : mesNombre >= 0 ? mesNombre : null;
    if (m[3] && mesNombre < 0) continue; // "el sábado 20 de la tarde"? no es un mes
    const fecha = resolver(dia, mes, hoy);
    if (!fecha) continue;
    const real = DIAS[fecha.getUTCDay()];
    if (real !== m[1]) mal.push(`"${m[0]}": el ${dia} es ${fechaLegible(iso(fecha)).split(' ')[0]}`);
  }
  for (const m of alReves(t)) {
    const fecha = resolver(m.dia, m.mes, hoy);
    if (fecha && DIAS[fecha.getUTCDay()] !== m.semana) {
      mal.push(`"${m.dicho}": el ${m.dia} es ${fechaLegible(iso(fecha)).split(' ')[0]}`);
    }
  }
  const relativo =
    /\b(hoy|manana)\s*(?:\(|,)?\s*(?:(?:domingo|lunes|martes|miercoles|jueves|viernes|sabado)\s+)?(\d{1,2})(?:\s*\/\s*(\d{1,2})|\s+de\s+([a-z]+))/g;
  for (const m of t.matchAll(relativo)) {
    const dia = Number(m[2]);
    const mes = m[3] ? Number(m[3]) - 1 : m[4] ? MESES.indexOf(m[4]) : null;
    if (mes === -1) continue;
    const fecha = resolver(dia, mes, hoy);
    if (!fecha) continue;
    const esperado = m[1] === 'hoy' ? hoy : iso(new Date(aFecha(hoy).getTime() + 86_400_000));
    if (iso(fecha) !== esperado) {
      mal.push(`"${m[0]}": ${m[1] === 'hoy' ? 'hoy' : 'mañana'} es ${fechaLegible(esperado)}`);
    }
  }
  return mal;
}

/* -------------------------------------------------------------- alergias */

/** ¿El cliente habla de una alergia o intolerancia? */
export const hablaDeAlergia = (texto: string): boolean =>
  /\b(alergi|alergic|intoleran|anafilax)/.test(sinTildes(texto));

/** ¿El mensaje ya dice que se consulta, en vez de afirmar? */
export const diceQueConsulta = (texto: string): boolean =>
  /\b(consult|chequ|averig|confirm[oa]|pregunt[oa] en|lo veo con)/.test(sinTildes(texto));

/* ------------------------------------------------- "no encuentro tu pedido" */

/*
  El conocimiento lo dice ("muchas veces el pedido puede estar hecho por afuera,
  no le respondas que no encontrás ningún pedido"), y el bot lo hacía igual: el
  ensayo del 18/12 con "¿Ya puedo mandar a retirar?" contestó "No tengo ningún
  pedido cargado en esta charla". La clienta que ya pagó se asusta.
*/

/** ¿El mensaje le dice al cliente que no hay pedido suyo? */
export const diceQueNoHayPedido = (texto: string): boolean =>
  /\bno (?:te )?(?:encuentro|encontre|tengo|veo|figura|aparece|hay|tenemos)\s+(?:ningun|ning[uú]n|un|tu|el)?\s*pedido/.test(
    sinTildes(texto),
  ) || /\bno (?:hay|tengo|encuentro) (?:nada|ningun[oa]?) (?:cargad|a tu nombre)/.test(sinTildes(texto));

/** ¿El cliente pregunta por un pedido que ya hizo (si está listo, si ya lo retira)? */
export const preguntaPorSuPedido = (texto: string): boolean =>
  /\b(mi pedido|ya (?:puedo|pueden|podemos|esta|lo|la) (?:mandar a )?(?:retir|busc|pasar|list)|mandar a (?:retirar|buscar)|esta listo|ya esta mi)/.test(
    sinTildes(texto),
  );

/** ¿El bot le contesta como si no hubiera pedido, pidiéndole que encargue de nuevo? */
export const leHaceEncargarDeNuevo = (texto: string): boolean =>
  /\b(que (?:querias|estabas buscando|queres|necesitas) (?:pedir|encargar)|armamos el pedido|queres encargar algo)/.test(
    sinTildes(texto),
  );
