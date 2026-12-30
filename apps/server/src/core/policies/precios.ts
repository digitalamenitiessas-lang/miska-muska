/**
 * MIRA LO QUE EL BOT DICE DE PRECIOS. NO LO CORRIGE.
 *
 * Esto no es una guarda: es un termómetro. La diferencia importa y por eso está
 * escrita acá arriba.
 *
 * La historia: una carta que mandó el bot tenía la cookie red velvet a $4500
 * cuando el catálogo decía $4000, y la conclusión apurada fue "el modelo inventa
 * precios". Después apareció la explicación de verdad: la semilla le reseteaba
 * los precios en cada arranque, el local los cambiaba, y entre un despliegue y
 * otro el catálogo iba y venía. El bot lo había leído bien todas las veces.
 *
 * Con eso arreglado, no queda un solo caso confirmado de precio inventado. Y una
 * guarda que reescribe mensajes tiene su propio riesgo: corregir el número
 * equivocado —un total, una seña, el "por $14.000 te sumo una tableta"— es un
 * daño que hoy no existe. Escribir eso sin un caso real sería cambiar un
 * problema que no tenemos por uno que sí.
 *
 * Así que primero se mide. Esto anota en el log cuando lo que el bot escribió no
 * coincide con el catálogo, y no toca el mensaje. Si en unas semanas el log está
 * vacío, quedó demostrado que no hacía falta. Si se enciende, la guarda se
 * escribe con casos de verdad en la mano en vez de con una teoría.
 */

import type { Product } from '../types/domain.js';

/**
 * Sin mayúsculas ni acentos, para comparar contra lo que escribe el modelo.
 *
 * El rango va con escapes y no con los caracteres pegados: son marcas
 * combinantes, invisibles en el editor, y un copiar y pegar las come sin que
 * nadie lo note. Ya pasó una vez, en un script que por eso midió cero errores
 * donde había dos.
 */
const normalizar = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/**
 * Cuántos caracteres se miran después del nombre para encontrarle el precio.
 *
 * Corto a propósito. En una carta el precio va pegado al nombre ("cookie nutella
 * $5000"); estirarlo empieza a agarrar el precio del renglón siguiente y a
 * inventar diferencias que no existen.
 */
const VENTANA = 20;

const PRECIO = /\$\s?([0-9][0-9.,]*)/;

export interface PrecioDicho {
  producto: string;
  /** Lo que escribió el bot. */
  dijo: number;
  /** Lo que dice el catálogo. */
  catalogo: number;
}

/**
 * Precios que el bot escribió pegados a un producto y no coinciden con el
 * catálogo.
 *
 * Solo mira el número que está INMEDIATAMENTE después del nombre. Un total
 * ("son $12.500 en total"), una seña o el alias no tienen un nombre de producto
 * adelante, así que no entran acá — que es lo que lo hace barato y silencioso.
 */
export function preciosQueNoCoinciden(text: string, products: Product[]): PrecioDicho[] {
  const plano = normalizar(text);
  const encontrados: PrecioDicho[] = [];

  for (const p of products) {
    const nombre = normalizar(p.name);
    if (nombre.length < 4) continue;

    let desde = plano.indexOf(nombre);
    while (desde >= 0) {
      const cerca = plano.slice(desde + nombre.length, desde + nombre.length + VENTANA);
      const m = cerca.match(PRECIO);
      if (m) {
        // "4.500" y "4500" son el mismo número: los puntos son separadores de
        // miles, no decimales. Acá no hay centavos.
        const dijo = Number(m[1].replace(/[.,]/g, ''));
        if (Number.isFinite(dijo) && dijo > 0 && dijo !== p.price) {
          encontrados.push({ producto: p.name, dijo, catalogo: p.price });
        }
      }
      desde = plano.indexOf(nombre, desde + 1);
    }
  }

  return encontrados;
}

/**
 * Productos apagados que el bot igual listó con precio.
 *
 * El precio al lado es lo que distingue ofrecer de negar: "hoy no tenemos cookie
 * de vainilla" es exactamente lo que queremos que diga, y no lleva número.
 * "cookie vainilla con chips $4000" adentro de una carta, sí.
 */
export function agotadosConPrecio(text: string, products: Product[]): string[] {
  const plano = normalizar(text);
  const nombres: string[] = [];

  for (const p of products) {
    if (p.availableToday) continue;
    const nombre = normalizar(p.name);
    if (nombre.length < 4) continue;

    const desde = plano.indexOf(nombre);
    if (desde < 0) continue;
    const cerca = plano.slice(desde + nombre.length, desde + nombre.length + VENTANA);
    if (PRECIO.test(cerca)) nombres.push(p.name);
  }

  return nombres;
}

/*
  ─────────────────────────────────────────────────────────────────────────────
  LA GUARDA QUE SÍ CORRIGE (16 de diciembre).

  El termómetro de arriba se encendió con un caso de verdad, y caro. A Damaris
  el bot le había dicho bien "budín relleno navideño de $20.000", y dos
  mensajes después armó el resumen así:

    - Budín relleno de Nutella y Ferrero $5.000

  Lo mezcló con las porciones de budín. El termómetro lo anotó en el log, el
  mensaje salió igual, la clienta transfirió $20.500 en vez de $35.500 y el
  local tuvo que pedirle la diferencia.

  El miedo de arriba sigue en pie: medido sobre los avisos del 15 y 16 de
  diciembre, casi todos eran falsos — "Pote + Cookie nutella $9.500" (un combo),
  "Cookie nutella sin TACC $6.900" (otro producto), "2 Box Felices Fiestas,
  $90.000 total". Por eso esto NO usa la ventana de 20 caracteres: mira solo el
  renglón que es EXACTAMENTE un producto del catálogo y su precio, que es la
  forma de las cartas y los resúmenes, o el producto seguido de "sale" /
  "cuesta" / "está". Un combo, una cantidad, un total o una variante no tienen
  esa forma y no se tocan.
*/

export interface PrecioMal extends PrecioDicho {
  /** El número tal como lo escribió el bot, "$5.000". */
  escrito: string;
  /** El renglón donde está, cuando el nombre escrito no alcanza para encontrarlo. */
  linea?: number;
}

const limpio = (s: string): string => normalizar(s).replace(/\s+/g, ' ').trim();

/** Productos del catálogo por nombre normalizado. Si dos se llaman igual, van los dos. */
function porNombre(products: Product[]): Map<string, Product[]> {
  const mapa = new Map<string, Product[]>();
  for (const p of products) {
    const n = limpio(p.name);
    if (n.length < 4) continue;
    mapa.set(n, [...(mapa.get(n) ?? []), p]);
  }
  return mapa;
}

const escaparRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Precios mal escritos con una forma que no deja dudas de qué producto son.
 *
 *   "- Budín relleno de Nutella y Ferrero $5.000"
 *   "🍪 Cookie red velvet — $4.500"
 *   "La cookie nutella sale $5.000"
 */
export function preciosMalEnLista(text: string, products: Product[]): PrecioMal[] {
  /*
    La carta del combo de helado es una lista de cookies con el precio del
    COMBO: "🍪 Cookie nutella — $9.500" debajo de "pote de helado + cookie". Es
    la forma exacta de una carta de cookies con otro número, y fue el 90% de los
    avisos falsos medidos en 60 días. Con un combo o una promo en el mensaje no
    se mira nada: dejar pasar uno malo es mejor que romper una carta buena.
  */
  // El 17/12 eso dejó pasar una carta de cookies con cinco precios mal
  // ("Cookie pistacho — $4.500", y sale $5.500) solo porque arriba decía
  // "pote". Ahora con un combo en el mensaje se acepta también el precio de
  // la cookie MÁS el pote, que es lo que lleva una carta de combos; un número
  // que no es ninguno de los dos sigue siendo un error.
  if (/\b(promo|2x1|3x2)\b/i.test(normalizar(text))) return [];
  const conCombo = /\b(pote|helado|combo)\b/i.test(normalizar(text));
  const potes = conCombo
    ? [...new Set(products.filter((p) => /\bpote\b/i.test(normalizar(p.name))).map((p) => p.price))]
    : [];
  const catalogo = porNombre(products);
  const nombres = [...catalogo.keys()].sort((a, b) => b.length - a.length);
  const mal: PrecioMal[] = [];

  const revisar = (nombre: string, escrito: string, linea?: number) => {
    const candidatos = catalogo.get(nombre);
    if (!candidatos) return;
    const dijo = Number(escrito.replace(/[^0-9]/g, ''));
    if (!Number.isFinite(dijo) || dijo <= 0) return;
    if (candidatos.some((p) => p.price === dijo || potes.some((pote) => p.price + pote === dijo))) {
      return;
    }
    const p = candidatos[0];
    mal.push({ producto: p.name, dijo, catalogo: p.price, escrito: escrito.trim(), linea });
  };

  /*
    LA SECCIÓN SIN TACC (22/12). En una carta, debajo de un título "Sin TACC",
    el bot escribe "Cookie red velvet — $4.500" sin repetir "sin TACC" en cada
    renglón. Ese nombre es el de la cookie común, así que el precio de la común
    pasaba como bueno, y la sin TACC sale $6.200. Adentro de esa sección cada
    renglón se compara con la versión sin TACC; si no hay versión sin TACC de
    ese producto, no se mira (no hay con qué comparar).
  */
  let enSinTacc = false;
  const renglones = text.split('\n');
  for (const [i, crudo] of renglones.entries()) {
    const tieneprecio = PRECIO.test(crudo);
    if (!tieneprecio) {
      // Un título o un renglón vacío abre o cierra la sección.
      // "Y las normales (no sin TACC):" es el título de las comunes.
      const t = limpio(crudo);
      enSinTacc =
        /\bsin tacc\b/.test(t) && !/\b(no sin tacc|normal(es)?|comun(es)?|con tacc)\b/.test(t);
    }
    // 1) El renglón es nombre + precio y nada más (viñetas y emojis aparte).
    //    También entre paréntesis: "- Box Requete Feliz ($23.000)", que sale
    //    $25.000 y se escapó el 29/12 por el paréntesis.
    const linea = crudo.replace(/^[^\p{L}\p{N}]+/u, '').replace(/\*/g, '').trim();
    const m = linea.match(
      /^(.*?)\s*[:\-–—]?\s*\(?(\$\s?[0-9][0-9.,]*)\)?[\s\p{Extended_Pictographic}️]*$/u,
    );
    if (m && enSinTacc && !/\bsin tacc\b/.test(limpio(m[1]))) {
      const sinTacc = `${limpio(m[1])} sin tacc`;
      if (catalogo.has(sinTacc)) revisar(sinTacc, m[2], i);
      continue;
    }
    if (m && catalogo.has(limpio(m[1]))) {
      revisar(limpio(m[1]), m[2]);
      continue;
    }

    // 2) "<producto> sale / cuesta / está $N" o "<producto> ($N)" en una oración.
    const plano = limpio(crudo);
    for (const nombre of nombres) {
      const re = new RegExp(
        `(^|[^a-z0-9+])${escaparRegex(nombre)}(?:\\s+(?:sale|cuesta|esta|vale)\\s+(?:a\\s+)?|\\s*\\()(\\$\\s?[0-9][0-9.,]*)`,
        'g',
      );
      for (const hit of plano.matchAll(re)) {
        // Con una cantidad adelante ("2 cookie nutella") ya no es el precio de una.
        const antes = plano.slice(0, (hit.index ?? 0) + hit[1].length).trimEnd();
        if (/(\d|\d\s*x|\bx|\+|\b(?:dos|tres|cuatro|cinco|seis|los|las))$/.test(antes)) continue;
        revisar(nombre, hit[2]);
      }
    }
  }

  // 3) "cookie red velvet, cookie nutella y cookie kinder, todas a $5.500": el
  //    precio vale para cada producto nombrado en la oración (17/12: dos de esas
  //    salen $4.500).
  for (const oracion of text.split(/\n|(?<=[.!?])\s+/)) {
    const plano = limpio(oracion);
    const precio = plano.match(
      /\b(?:tod[oa]s|cada un[oa]|c\/u)\s+(?:a\s+|de\s+)?(\$\s?[0-9][0-9.,]*)|(\$\s?[0-9][0-9.,]*)\s+(?:cada un[oa]|c\/u)\b/,
    );
    if (!precio) continue;
    /*
      Solo la enumeración que va pegada al precio. El 23/12: "es solo el Box
      Popurrí Navideño, o también los dos Box Felices Fiestas de $45.000 cada
      uno": el "cada uno" es de los Felices Fiestas, pero esto le adjudicaba los
      $45.000 también al Popurrí y el último recurso lo "corrigió" a $30.000,
      dejando mal el precio que estaba bien. Lo que va antes de un "o", "o
      también", "pero" o un signo de cierre es otra parte de la oración, y un
      producto que ya trae su propio precio ("el Popurrí de $30.000") tampoco.
    */
    const hasta = precio.index ?? plano.length;
    const tramos = plano.slice(0, hasta).split(/\s(?:o(?:\s+tambien)?|pero|ademas)\s|[;:?¿]/);
    const ultimo = tramos[tramos.length - 1];
    const conPrecioPropio = [...ultimo.matchAll(/\$\s?[0-9][0-9.,]*/g)].pop();
    let resto = conPrecioPropio
      ? ultimo.slice((conPrecioPropio.index ?? 0) + conPrecioPropio[0].length)
      : ultimo;
    for (const nombre of nombres) {
      const re = new RegExp(`(^|[^a-z0-9])${escaparRegex(nombre)}(?![a-z0-9])`);
      if (!re.test(resto)) continue;
      resto = resto.replace(re, '$1 ');
      revisar(nombre, precio[1] ?? precio[2]);
    }
  }

  return mal;
}

/**
 * Pone el precio del catálogo donde el bot escribió otro.
 *
 * Es el último recurso, para cuando ni rehaciendo el mensaje salió bien: cambia
 * el número de ese renglón y nada más. El total lo arregla después
 * `corregirTotal`, que vuelve a sumar los renglones.
 */
export function corregirPreciosMal(text: string, mal: PrecioMal[]): string {
  const lineas = text.split('\n');
  for (const error of mal) {
    const nombre = limpio(error.producto);
    const bien = `$${error.catalogo.toLocaleString('es-AR')}`;
    const i =
      error.linea !== undefined && lineas[error.linea]?.includes(error.escrito)
        ? error.linea
        : lineas.findIndex((l) => limpio(l).includes(nombre) && l.includes(error.escrito));
    if (i >= 0) lineas[i] = lineas[i].replace(error.escrito, bien);
  }
  return lineas.join('\n');
}
