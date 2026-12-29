/*
  LO QUE LA CLIENTA DIJO CLARITO NO SE PISA (monitor, 23/12).

  Tres errores del mismo día, los tres de no leer lo que la clienta escribió:

  1. LA FECHA. Santiago mandó el pedido de la web con "Nota: - 23 12 26 retiro
     de sucursal", y el bot lo cargó y lo confirmó para el jueves 24. Si en sus
     últimos mensajes la clienta escribió una sola fecha con día y mes ("23/12",
     "23 12 26", "23 de diciembre") y el pedido sale con otra, la herramienta
     no lo carga la primera vez y le muestra al modelo lo que ella escribió. Si
     después la clienta eligió otra fecha (le preguntaron y dijo "sí"), el
     modelo vuelve a llamar con esa y pasa: por eso es una sola vez.

  2. LOS COMBOS. "Quiero comprar 3 combos de las galletas, que cuesta $22.000
     cada cajita" y "quiero el combo de los 3 pan de navidad y budines como
     muestra su ilustración": las dos veces el bot contestó "combos no
     manejamos". Para la gente un combo es un BOX. Se rehace con la lista de
     box; si vuelve a decirlo, esa frase sale cambiada.

  3. UBER EATS. "Apenas llegue al estudio te mando un Uber Eats... te dejo la
     indicación sin TACC en las instrucciones" y el bot: "¿a qué hora pasás a
     buscarlo?". Lo que se pide por Uber Eats no pasa por este chat (está en el
     conocimiento, con el ejemplo del 16/12), y preguntarle la hora es tomarle
     un pedido que no existe.
*/

const sinTildes = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto',
  'septiembre', 'octubre', 'noviembre', 'diciembre',
];

const iso = (anio: number, mes: number, dia: number): string =>
  `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

/**
 * Las fechas con día y mes que hay en un texto ("23/12", "23-12-26",
 * "23 12 26", "23 de diciembre"), desde hoy en adelante. Un día suelto ("el
 * 24") no cuenta: puede ser un precio, una cantidad o una hora.
 */
export function fechasExplicitas(texto: string, hoy: string): string[] {
  const t = sinTildes(texto);
  const anioHoy = Number(hoy.slice(0, 4));
  const mesHoy = Number(hoy.slice(5, 7));
  const fechas = new Set<string>();
  const sumar = (dia: number, mes: number, anio?: number) => {
    if (!(mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31)) return;
    const a = anio ?? (mes < mesHoy ? anioHoy + 1 : anioHoy);
    const f = iso(a < 100 ? 2000 + a : a, mes, dia);
    // Solo lo que cae en los próximos dos meses: "25 de mayo 545" es una calle.
    const limite = new Date(`${hoy}T12:00:00Z`);
    limite.setUTCDate(limite.getUTCDate() + 60);
    if (f >= hoy && f <= limite.toISOString().slice(0, 10)) fechas.add(f);
  };
  // "23/12", "23-12", "23/12/26", "23-12-2026". Con punto no: "4.500" o "14.30".
  for (const m of t.matchAll(/(?<![\d$])(\d{1,2})\s*[/-]\s*(\d{1,2})(?:\s*[/-]\s*(\d{2}|\d{4}))?(?![\d])/g)) {
    // "1/4", "1/2", "3/4" son tamaños (pan dulce de 1/4 kg), no fechas.
    if (!m[3] && /^[13]\s*\/\s*[24]$/.test(m[0].trim())) continue;
    sumar(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined);
  }
  // "23 12 26" (el formulario de la web): solo con el año, que si no son dos números cualquiera.
  for (const m of t.matchAll(/(?<![\d$.,])(\d{1,2})\s+(\d{1,2})\s+(\d{2}|20\d{2})(?![\d.,])/g)) {
    const anio = Number(m[3]);
    if (anio === anioHoy % 100 || anio === anioHoy || anio === (anioHoy + 1) % 100 || anio === anioHoy + 1) {
      sumar(Number(m[1]), Number(m[2]), anio);
    }
  }
  // "23 de diciembre", "el 2 de enero".
  // Seguido de un número es una calle ("9 de julio 297", "12 de octubre 299").
  for (const m of t.matchAll(/\b(\d{1,2})\s+de\s+([a-z]+)\b(?!\s*\d)/g)) {
    const mes = MESES.indexOf(m[2]) + 1;
    if (mes) sumar(Number(m[1]), mes);
  }
  return [...fechas];
}

interface Mensaje {
  direction: string;
  author?: string;
  text: string | null;
}

/** Algo que suena a cambiar la fecha: después de esto, la fecha escrita antes ya no manda. */
const CAMBIA_FECHA =
  /\b(hoy|manana|pasado|mejor|cambi|otro dia|lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b|\bel \d{1,2}\b/;

/**
 * La fecha que la clienta escribió con día y mes en sus últimos mensajes, si
 * fue una sola y no la cambió después. Con la cita, para mostrársela al modelo.
 */
export function fechaQueDijoLaClienta(
  charla: Mensaje[],
  hoy: string,
): { fecha: string; cita: string } | null {
  const suyos = charla.filter((m) => m.direction === 'in' && m.text).slice(-6);
  for (let i = suyos.length - 1; i >= 0; i--) {
    const texto = suyos[i].text ?? '';
    const fechas = fechasExplicitas(texto, hoy);
    if (!fechas.length) continue;
    if (fechas.length > 1) return null;
    // Lo que escribió después, ¿cambia la fecha?
    if (suyos.slice(i + 1).some((m) => CAMBIA_FECHA.test(sinTildes(m.text ?? '')))) return null;
    const linea =
      texto.split('\n').find((l) => fechasExplicitas(l, hoy).length) ?? texto;
    return { fecha: fechas[0], cita: linea.trim().slice(0, 120) };
  }
  return null;
}

/* ─────────────── combos ─────────────── */

const NO_HAY_COMBOS =
  /\b(?:(?:de momento|por ahora|por el momento)\s+)?(?:no\s+(?:manejamos|vendemos|tenemos|hacemos|armamos|preparamos|ofrecemos|trabajamos(?:\s+con)?)\s+combos(?:\s+como\s+tales)?|combos\s+no\s+(?:manejamos|vendemos|tenemos|hacemos|armamos|preparamos|ofrecemos))\b/i;

/** ¿El mensaje le dice a la clienta que no hay combos? */
export const diceQueNoHayCombos = (texto: string): boolean =>
  NO_HAY_COMBOS.test(sinTildes(texto));

/** Último recurso: esa frase pasa a decir que los combos son los box. */
export function sacarNoHayCombos(texto: string): string {
  return texto.replace(
    /(?:(?:de momento|por ahora|por el momento)\s+)?(?:no\s+(?:manejamos|vendemos|tenemos|hacemos|armamos|preparamos|ofrecemos|trabajamos(?:\s+con)?)\s+combos(?:\s+como\s+tales)?|combos\s+no\s+(?:manejamos|vendemos|tenemos|hacemos|armamos|preparamos|ofrecemos))[^.!?\n]*?(?=[,.!?\n]|$)/i,
    'Nuestros combos son los box 🎁',
  );
}

/** La lista de box para la nota: nombre y precio, solo lo que se puede pedir. */
export function listaDeBox(
  productos: { name: string; price: number; availableToday: boolean; category?: string | null }[],
  seEncarga: (categoria: string) => boolean,
): string {
  return productos
    .filter((p) => /^box\b/i.test(p.name.trim()) && (p.availableToday || seEncarga(p.category ?? '')))
    .map((p) => `${p.name} ($${p.price.toLocaleString('es-AR')})`)
    .join(', ');
}

/* ─────────────── Uber Eats ─────────────── */

/** ¿La clienta dice que va a pedir por Uber Eats (o PedidosYa, Rappi)? */
export const vaAPedirPorApp = (texto: string): boolean =>
  /\buber\s*eats?\b|\bpedidos\s*ya\b|\brappi\b/.test(sinTildes(texto)) &&
  !/\bno\b[^.?!\n]{0,20}\b(uber\s*eats?|pedidos\s*ya|rappi)\b/.test(sinTildes(texto));

/** ¿El mensaje le pregunta a qué hora pasa, viene o retira? */
export const preguntaLaHora = (texto: string): boolean =>
  /\b(a que hora|que hora|en que horario)\b[^?\n]{0,40}\b(pasas|venis|retiras|lo buscas|lo retiras|te paso|pasa|viene|retira)\b/.test(
    sinTildes(texto),
  );
