/*
  EL 23/12 LOS BOX NAVIDEÑOS SE RETIRAN DE 14 A 21. NO HAY OTRO HORARIO.

  Está escrito en el conocimiento, y el bot lo sabe: cuando le preguntan, lo
  dice bien. Pero cuando la clienta dice "lo retira mi tía por la mañana", el
  modelo copia lo que leyó. El 18/12 a Ana Pereyra le confirmó "el miércoles 23
  de diciembre a las 10:00 hs", y había por lo menos dos pedidos más del 23
  anotados a la mañana (10:30 y 9 a 12). El local se dio cuenta por el panel.

  Así que se frena en los dos lugares donde el error llega a alguien:
    - el pedido: si un box navideño se retira el 23 a una hora fuera de 14 a 21,
      la hora se reemplaza por la franja y se le avisa al modelo;
    - el mensaje: si nombra el 23 con "a la mañana" o con una hora fuera de la
      franja, no sale así.

  El Box Papá Noel no entra: se retira desde el 15/12 a partir de las 12 hs, y
  el 23 tiene su propio horario de siempre.
*/

/*
  Y EL 24/12 EL LOCAL ABRE SOLO DE 11 A 16 (Agus, 21/12): "el 23 en el mismo
  horario que los otros box. El 24 recién de 11 a 16, porque no vamos a abrir
  todo el día". Vale para todos los box, el Degustación incluido.
*/
export const FRANJA_23 = '14:00 a 21:00';
export const FRANJA_24 = '11:00 a 16:00';
const DESDE = 14;
const HASTA = 21;
const DESDE_24 = 11;
const HASTA_24 = 16;

const sinTildes = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** ¿Es un box que se retira el 23/12 en la franja de 14 a 21? */
export function esBoxDel23(
  p: { name: string; category?: string | null } | null | undefined,
): boolean {
  if (!p) return false;
  const nombre = sinTildes(p.name);
  if (!nombre.startsWith('box')) return false;
  if (/papa noel/.test(nombre)) return false;
  // El Box Popurrí de DESAYUNO no es navideño (Agus, 23/12): tiene el horario de siempre.
  if (/desayuno/.test(`${nombre} ${sinTildes(p.category ?? '')}`)) return false;
  // El Box Degustación entra (21/12): el 23 se retira como los otros, de 14 a 21.
  if (/degustaci/.test(nombre)) return true;
  const categoria = sinTildes(p.category ?? '');
  return /navid|fiestas|popurri/.test(categoria) || /navid|fiestas|popurri/.test(nombre);
}

/*
  EL 30/12 ES COMO EL 23 (Agus, 22/12): "El 30 pueden retirar en el mismo
  horario que el 23. Abriremos en el mismo horario". Todo lo que acá se llama
  "del 23" vale también para el 30: los box se retiran de 14 a 21.
*/
export const esEl23 = (fecha: string | null | undefined): boolean =>
  !!fecha && /-12-(23|30)$/.test(fecha.trim());

export const esEl24 = (fecha: string | null | undefined): boolean =>
  !!fecha && /-12-24$/.test(fecha.trim());

/** La hora anotada para el 24, ¿cae fuera de 11 a 16? Vacía no cuenta. */
export function horaFueraDeFranja24(
  hora: string | null | undefined,
  desde24: number = DESDE_24,
): boolean {
  if (!hora || !hora.trim()) return false;
  const t = sinTildes(hora);
  if (/tarde|noche/.test(t)) return true;
  const horas = [...t.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\b/g)].map(
    (m) => Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0),
  );
  return horas.some((h) => h < desde24 || h > HASTA_24);
}

/**
 * Las horas que nombra un texto como "10:00", "9 a 12", "10hs", "las 20:30".
 * Solo números que se leen como hora: no agarra precios ni el "23" de la fecha.
 */
export function horasNombradas(texto: string): number[] {
  const horas: number[] = [];
  const re =
    /(?:\b(?:a las|las|desde las|tipo|de|entre las|hasta las)\s+)?\b(\d{1,2})(?:[:.](\d{2}))?\s*(hs|hrs|h|horas)?\b/gi;
  for (const m of texto.matchAll(re)) {
    const conPrefijo = /^(a las|las|desde las|tipo|de|entre las|hasta las)\s/i.test(m[0]);
    const conMinutos = m[2] !== undefined;
    const conSufijo = m[3] !== undefined;
    if (!conPrefijo && !conMinutos && !conSufijo) continue;
    const h = Number(m[1]);
    if (h > 24) continue;
    horas.push(h + (conMinutos ? Number(m[2]) / 60 : 0));
  }
  return horas;
}

/** La hora que se anotó en el pedido, ¿cae fuera de 14 a 21? Vacía no cuenta. */
export function horaFueraDeFranja(hora: string | null | undefined): boolean {
  if (!hora || !hora.trim()) return false;
  const t = sinTildes(hora);
  if (/manana|mediodia/.test(t)) return true;
  // En el pedido la hora va sola: "10", "10:00", "9 a 12". Todo número cuenta.
  const horas = [...t.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\b/g)].map(
    (m) => Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0),
  );
  return horas.some((h) => h < DESDE || h > HASTA);
}

/**
 * ¿El mensaje le dice a la clienta que retira el 23 a la mañana o a una hora
 * fuera de la franja? Mira la oración del 23, no el mensaje entero: "abrimos
 * a las 9" en otra línea no tiene que ver con el retiro del box.
 */
export function mensajeConHorarioMal23(texto: string, desde24: number = DESDE_24): boolean {
  /*
    "Se retira el miércoles 23 o el jueves 24 de diciembre, de 14 a 21 hs"
    (21/12 a la noche): una sola franja para los dos días siempre está mal en
    uno de los dos. Solo pasa si la franja cae dentro de las dos (14 a 16).
  */
  for (const o of texto.split(/\n+|(?<=[.!?])\s+/)) {
    if (!LOS_DOS_DIAS.test(o)) continue;
    const horas = horasNombradas(o.replace(/\b2[34]\s*(\/\s*12|de diciembre)/gi, ''));
    if (horas.some((h) => h < DESDE || h > HASTA_24)) return true;
  }
  for (const entera of oracionesDel23(texto)) {
    // El Box Papá Noel tiene otro horario (desde el 15/12, desde las 12): su tramo no cuenta.
    // Lo que dice del 24 tiene su propio horario (11 a 16): no cuenta acá.
    const oracion = entera
      .replace(/pap[aá] noel[^.\n]*/gi, '')
      .replace(/\b(el |jueves )?24\b[^.\n]*/gi, '');
    const t = sinTildes(oracion);
    if (/\b(por|a) la manana\b|\bde manana\b|\bmediodia\b/.test(t)) return true;
    if (
      horasNombradas(oracion.replace(/\b(23|30)\s*(\/\s*12|de diciembre)/gi, '')).some(
        (h) => h < DESDE || h > HASTA,
      )
    ) {
      return true;
    }
  }
  for (const entera of oracionesDel24(texto)) {
    if (LOS_DOS_DIAS.test(entera)) continue;
    const oracion = entera.replace(/\b(el |mi[eé]rcoles )?23\b[^.\n]*/gi, '');
    // "desde las 16 en adelante": el 24 a las 16 se cierra.
    if (/en adelante/i.test(oracion) && horasNombradas(oracion).some((h) => h >= HASTA_24)) {
      return true;
    }
    if (
      horasNombradas(oracion.replace(/\b24\s*(\/\s*12|de diciembre)/gi, '')).some(
        (h) => h < desde24 || h > HASTA_24,
      )
    ) {
      return true;
    }
  }
  return false;
}

/** "el 23 o el 24", "miércoles 23 y jueves 24": los dos días en la misma frase, sin horas en el medio. */
const LOS_DOS_DIAS = /\b23\b[^\d.\n]{0,30}\b24\b/i;

const DEL_24 = /\b24\s*(\/\s*12|de diciembre)|jueves 24/i;

function oracionesDel24(texto: string): string[] {
  return texto.split(/\n+|(?<=[.!?])\s+/).filter((o) => DEL_24.test(o));
}

function oracionesDel23(texto: string): string[] {
  return texto
    .split(/\n+|(?<=[.!?])\s+/)
    .filter((o) => /\b(23|30)\s*(\/\s*12|de diciembre)|mi[eé]rcoles (23|30)\b|\bel 30\b/i.test(o));
}

/** El último recurso: en la oración del 23, la hora equivocada pasa a ser la franja. */
export function corregirHorario23(texto: string, desde24: number = DESDE_24): string {
  const RANGO =
    /\b(a las|desde las|tipo|entre las|de)\s+\d{1,2}(?:[:.]\d{2})?\s*(?:hs|hrs|h|horas)?(?:\s*(?:a|y|hasta)\s*(?:las\s+)?\d{1,2}(?:[:.]\d{2})?\s*(?:hs|hrs|h|horas)?)?(\s*en adelante)?/gi;
  // Lo que se reemplaza conserva el espacio de atrás, y dos franjas iguales seguidas quedan en una.
  const franja = (m: string, nueva: string) => nueva + (/\s$/.test(m) ? ' ' : '');
  const sinRepetir = (l: string) =>
    l.replace(/(de (?:9 a 16|11 a 16|14 a 21) hs)(?:\s*(?:y|,|o)\s*\1)+/g, '$1');
  const fix24 = (l: string) =>
    sinRepetir(
      l.replace(RANGO, (m) =>
        horasNombradas(m).some((h) => h < desde24 || h > HASTA_24) ||
        (/en adelante/i.test(m) && horasNombradas(m).some((h) => h >= HASTA_24))
          ? franja(m, `de ${desde24} a 16 hs`)
          : m,
      ),
    );
  return texto
    .split(/(\n+)/)
    .map((linea) => {
      if (LOS_DOS_DIAS.test(linea)) {
        const horas = horasNombradas(linea.replace(/\b2[34]\s*(\/\s*12|de diciembre)/gi, ''));
        if (!horas.some((h) => h < DESDE || h > HASTA_24)) return linea;
        let ya = false;
        return linea.replace(RANGO, (m, _a, _b, offset: number, todo: string) => {
          if (ya) return '';
          ya = true;
          const coma = todo.slice(0, offset).trimEnd().endsWith(',') ? '' : ', ';
          return coma + franja(m, `el 23 de 14 a 21 hs y el 24 de ${desde24} a 16 hs`);
        });
      }
      if (DEL_24.test(linea) && !/\b23\s*(\/\s*12|de diciembre)|mi[eé]rcoles 23/i.test(linea)) {
        return sinRepetir(
          linea.replace(RANGO, (m) =>
            horasNombradas(m).some((h) => h < desde24 || h > HASTA_24) ||
            (/en adelante/i.test(m) && horasNombradas(m).some((h) => h >= HASTA_24))
              ? franja(m, `de ${desde24} a 16 hs`)
              : m,
          ),
        );
      }
      if (!/\b(23|30)\s*(\/\s*12|de diciembre)|mi[eé]rcoles (23|30)\b|\bel 30\b/i.test(linea)) return linea;
      // Solo el tramo del 23: lo que viene después del 24 tiene su propia franja.
      const corte = linea.search(/\b(el |jueves )?24\b/i);
      const tramo23 = corte > 0 ? linea.slice(0, corte) : linea;
      const resto = corte > 0 ? linea.slice(corte) : '';
      return sinRepetir(tramo23
        .replace(/\b(por|a) la mañana\b|\bde mañana\b|\bal mediod[ií]a\b/gi, 'de 14 a 21 hs')
        .replace(RANGO, (m) =>
          horasNombradas(m).some((h) => h < DESDE || h > HASTA) ? franja(m, 'de 14 a 21 hs') : m,
        ) + fix24(resto));
    })
    .join('');
}

/*
  SI INSISTE, LO DECIDE EL LOCAL.

  Del local (18/12): "si insiste que derive a atención y podemos hacer la
  excepción antes que perder la venta por el horario". Así que el bot dice
  una vez que el 23 es de 14 a 21; si la clienta vuelve a pedir otra hora, no
  se le repite la regla: se le dice que se consulta y se avisa al local. Y si
  alguien del local ya le acordó otra hora en la charla, eso manda.
*/

/** ¿El cliente pide un horario fuera de 14 a 21 ("a la mañana", "tipo 10")? */
export function pideOtroHorario(texto: string): boolean {
  const t = sinTildes(texto);
  if (/\b(a la|por la|de) manana\b|\btemprano\b|\bmediodia\b/.test(t)) return true;
  return horasNombradas(texto).some((h) => h < DESDE || h > HASTA);
}

/**
 * ¿El único box del que se habla es de desayuno (Popurrí de desayuno, Requete
 * Feliz)? Ese no tiene la franja de los navideños (Agus, 23/12).
 */
export function hablaSoloDeBoxDesayuno(textos: string[]): boolean {
  const t = sinTildes(textos.join('\n'));
  if (/navid|felices fiestas|degustaci|papa noel|box (?:de )?cookies/.test(t)) return false;
  return /popurri (?:de )?desayuno|requete feliz|box (?:de )?desayuno/.test(t);
}

interface MensajeDeLaCharla {
  direction: string;
  author: string;
  text: string;
}

/** ¿Alguien del local ya le acordó otra hora para el 23 en esta charla? */
export const huboExcepcionDelLocal = (charla: MensajeDeLaCharla[]): boolean =>
  charla.some(
    (m) =>
      m.direction === 'out' &&
      m.author !== 'bot' &&
      (/excepci/i.test(m.text ?? '') || mensajeConHorarioMal23(m.text ?? '')),
  );

/** ¿El bot ya le dijo que el 23 es de 14 a 21, y la clienta vuelve a pedir otra hora? */
export function insisteConOtroHorario(charla: MensajeDeLaCharla[]): boolean {
  const ultimoCliente = [...charla].reverse().find((m) => m.direction === 'in');
  if (!ultimoCliente || !pideOtroHorario(ultimoCliente.text ?? '')) return false;
  return charla.some(
    (m) =>
      m.direction === 'out' &&
      m.author === 'bot' &&
      /\b14\s*(:00)?\s*(a|y|hasta)\s*(las\s*)?21\b/.test(m.text ?? ''),
  );
}

/*
  "HOY" TAMBIÉN ES EL 23 (monitor, 23/12).

  Las guardas de arriba miran las oraciones que nombran el 23 ("23/12",
  "miércoles 23"). El mismo 23 el bot escribe "hoy": "los box navideños los
  retirás hoy de 14:00 a 21:30" y "el Degustación lo podés retirar hoy de 11 a
  16" salieron así porque ninguna oración decía "23". Antes de mirar, se le
  pone la fecha a "hoy" y a "mañana" (la del día siguiente, no "por la
  mañana"), con una marca que se saca después: el mensaje sale con sus palabras.
*/
const MARCA_DE_FECHA = /⁽\d{1,2}\/12⁾/g;

/** Lo que nombra un box navideño (el Papá Noel tiene su propio horario, no cuenta). */
const NAVIDENO = /felices fiestas|popurr[ií] navide|degustaci|box(?:es)? navide|navide[ñn]os?\b[^.\n]{0,20}\bbox|\bbox\b[^.\n]{0,25}navide/i;

export function conFechaDeHoy(texto: string, hoy: string): string {
  if (hoy.slice(5, 7) !== '12') return texto;
  const dia = Number(hoy.slice(8, 10));
  /*
    Solo donde se habla del retiro de un box navideño: la oración lo nombra, o
    el mensaje es de un box navideño (y no de desayunos o tortas) y la oración
    habla de retirar. "Hoy tenemos desayunos" o "hoy solo nos queda el de 1/2
    kg" no son del retiro del box, y el 23 hay otras cosas con otro horario.
  */
  const mensajeNavideno = NAVIDENO.test(texto) && !/desayuno|torta/i.test(texto);
  const marcar = (oracion: string): string => {
    if (!(NAVIDENO.test(oracion) || (mensajeNavideno && /retir|busc|pas[aá]s|listo|lista/i.test(oracion)))) {
      return oracion;
    }
    let t = oracion.replace(/\bhoy\b/gi, (x) => `${x}⁽${dia}/12⁾`);
    if (dia < 31) {
      t = t.replace(
        /(?<!\b(?:la|de|esta|pasado|por la|a la)\s)\b(ma[ñn]ana)\b/gi,
        (x) => `${x}⁽${dia + 1}/12⁾`,
      );
    }
    return t;
  };
  return texto.split(/(\n+|(?<=[.!?])\s+)/).map((o, k) => (k % 2 ? o : marcar(o))).join('');
}

export const sinFechaDeHoy = (texto: string): string => texto.replace(MARCA_DE_FECHA, '');
