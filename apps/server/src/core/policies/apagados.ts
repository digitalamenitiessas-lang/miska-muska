/*
  LO APAGADO NO SE OFRECE (23/12).

  Del local: "Ofrece tabletas aunque estén desactivadas". La clienta preguntó
  por la tableta de franui; el bot le dijo que no quedaba y en la misma frase:

    "pero si te gustan las tabletas, tenemos chocolate blanco con nutella y
     oreo, y chocolate con leche y pistacho — ambas a $14.000"

  Las tres tabletas estaban apagadas. El control que había (`agotadosConPrecio`
  en precios.ts) solo anotaba en el log, y además buscaba el nombre exacto del
  catálogo ("Tableta de chocolate blanco rellena de nutella y oreo"), que el
  bot casi nunca escribe así.

  Acá se busca por las palabras que distinguen al producto ("chocolate",
  "blanco", "nutella", "oreo"), juntas, dentro de una misma parte de la
  oración, con la palabra de cabeza ("tableta") en esa parte. La parte tiene
  que estar ofreciendo (un precio, "tenemos", "hay", "te recomiendo") y no
  negando ("no nos queda", "no hay", "agotado").

  Solo cuenta lo que NO se encarga: una torta o un desayuno apagados se pueden
  encargar para otro día, y ofrecerlos así está bien (ver
  `seEncargaProducto` en rules.ts). Una cookie o una tableta apagadas
  no vuelven por encargo: si hoy no hay, no hay.
*/
import { seEncargaProducto } from './rules.js';
import type { Product } from '../types/domain.js';

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Palabras que no distinguen un producto de otro. */
const RELLENO = new Set([
  'de', 'del', 'con', 'y', 'e', 'la', 'el', 'las', 'los', 'en', 'a', 'al', 'sin',
  'rellena', 'relleno', 'rellenas', 'rellenos', 'tacc', 'x', 'u', 'porciones', 'porcion',
]);

const palabrasDe = (s: string): string[] =>
  plano(s)
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !RELLENO.has(w) && !/^\d+$/.test(w));

/** "cookie" encuentra "cookie" y "cookies"; "tableta", "tabletas". */
const mismaPalabra = (buscada: string, dicha: string): boolean =>
  dicha === buscada || dicha === `${buscada}s` || dicha === `${buscada}es`;

const NIEGA =
  /\bno (nos |la |lo |las |los )?(tenemos|hay|queda|quedan|quedo|quedaron|contamos|esta|estan|tengo|hacemos|sale|salen)\b|\bagotad|\bse agoto\b|\bsin stock\b|\bapagad|\bse (nos )?(termino|terminaron|acabo|acabaron)\b|\bya no\b|\bno disponible|\bno estan? disponible/;

const OFRECE =
  /\$\s?\d|\b(tenemos|hay|queda|quedan|te ofrezco|te recomiendo|te puedo ofrecer|podes llevar|esta disponible|estan disponibles)\b/;

/** Las partes de un mensaje: oraciones, y "pero" corta una oración en dos. */
const partes = (texto: string): string[] =>
  texto
    .split(/\n+|(?<=[.!?])\s+|,?\s+\bpero\b\s+/i)
    .map((p) => plano(p))
    .filter(Boolean);

const PRECIO = /\$\s?([\d.]+)/g;

/**
 * Los productos apagados que no se encargan y que el mensaje ofrece. Devuelve
 * el producto y la parte del mensaje donde lo ofrece.
 */
export function ofreceApagados(
  texto: string,
  products: Product[],
): Array<{ producto: Product; parte: string }> {
  const apagados = products.filter(
    (p) =>
      !p.availableToday &&
      !seEncargaProducto(p) &&
      // Un curso no es stock del día.
      !/curso/.test(plano(`${p.category} ${p.name}`)),
  );
  if (!apagados.length) return [];
  const conSinTacc = new Set(
    products
      .filter((q) => /\btacc\b/.test(plano(q.name)))
      .map((q) => palabrasDe(q.name).join(' ')),
  );
  const hayVersionSinTacc = (p: Product) => conSinTacc.has(palabrasDe(p.name).join(' '));
  const encargables = products.filter((q) => seEncargaProducto(q));
  const hallados: Array<{ producto: Product; parte: string }> = [];

  for (const parte of partes(texto)) {
    if (NIEGA.test(parte) || !OFRECE.test(parte)) continue;
    const dichas = parte.replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter(Boolean);
    const esta = (w: string) => dichas.some((d) => mismaPalabra(w, d));

    /** ¿Están todas estas palabras a pocas palabras una de otra? */
    const juntas = (ws: string[], margen: number, exactas = false): boolean => {
      const pos = ws.map((w, k) =>
        dichas.flatMap((d, i) => ((k > 0 && exactas ? d === w : mismaPalabra(w, d)) ? [i] : [])),
      );
      if (pos.some((x) => !x.length)) return false;
      return pos[0].some((i) => pos.every((x) => x.some((j) => Math.abs(j - i) <= margen)));
    };

    const coincide = (p: Product): boolean => {
      const [cabeza, ...resto] = palabrasDe(p.name);
      if (!cabeza || !esta(cabeza)) return false;
      // "Cookie nutella sin TACC" y "Cookie nutella" son dos productos: la
      // parte tiene que decir TACC para ser la sin TACC, y no decirlo para ser
      // la común si existe una sin TACC.
      const sinTacc = /\btacc\b/.test(plano(p.name));
      if (sinTacc !== esta('tacc') && (sinTacc || hayVersionSinTacc(p))) return false;
      // Cuánto se pueden separar: lo que mide el nombre entero, con sus "de" y "con".
      const margen = plano(p.name).split(/\s+/).length;
      /*
        La cabeza ("tableta", "cookie") tiene que estar en la parte; el resto,
        junto. Con tres palabras o más que distinguen, la cabeza puede estar
        lejos ("si te gustan las tabletas, tenemos chocolate blanco con nutella
        y oreo"). Con menos, todo junto: "budín, cookie, brownie, chipa, coco,
        conito y alfajor" es lo que trae el Box Popurrí, no un alfajor brownie.
      */
      // En un nombre corto el resto va tal cual: "tenemos cookies, brownies,
      // alfajores" nombra categorías, no el "Alfajor brownie".
      return resto.length >= 3 ? juntas(resto, margen) : juntas([cabeza, ...resto], margen, true);
    };

    // Si la parte tiene precios y ninguno es el del producto, habla de otro
    // ("brownie con oreo — $33.000" es la torta, no el cuadrado de $5.500).
    const precios = [...parte.matchAll(PRECIO)].map((m) => Number(m[1].replace(/\./g, '')));

    for (const p of apagados) {
      if (!coincide(p)) continue;
      if (precios.length && !precios.includes(p.price)) continue;
      // Sin precio, si otro producto que se encarga también encaja ("brownie
      // con oreo" es el cuadrado y también la torta), no se sabe cuál es.
      if (!precios.length && encargables.some((q) => q.id !== p.id && coincide(q))) continue;
      if (!hallados.some((h) => h.producto.id === p.id)) hallados.push({ producto: p, parte });
    }
  }
  /*
    UNA LISTA SIN PRECIOS (31/12): "tenemos productos sin TACC: Cookie red velvet
    sin TACC / Alfajor de maicena sin TACC / Brownie con nueces sin TACC", con
    solo la primera prendida. El renglón pelado no dice "tenemos" y pasaba. Solo
    con los sin TACC, que tienen el nombre entero e inconfundible.
  */
  const todo = plano(texto);
  if (/\bsin tacc\b/.test(todo) && /\b(?:tenemos|hay|contamos|opciones|quedan?)\b/.test(todo)) {
    for (const linea of texto.split('\n').map(plano)) {
      if (NIEGA.test(linea) || linea.includes('?')) continue;
      for (const p of apagados) {
        if (!/\btacc\b/.test(plano(p.name)) || hallados.some((h) => h.producto.id === p.id)) continue;
        if (new RegExp(`^[^a-z0-9]*${plano(p.name)}\\b`).test(linea)) hallados.push({ producto: p, parte: linea });
      }
    }
  }
  return hallados;
}

/** El último recurso: se sacan los renglones que ofrecen lo apagado. */
export function sacarApagados(texto: string, products: Product[]): string {
  const malas = ofreceApagados(texto, products);
  if (!malas.length) return texto;
  const nombres = [...new Set(malas.map((m) => m.producto.name))];
  const lineas = texto.split('\n').filter((l) => {
    const p = plano(l);
    // "Te tienta alguna de esas?" se queda sin "esas" cuando se sacan.
    if (/alguna de (esas|estas)|cual (te gusta|preferis)/.test(p)) return false;
    return !malas.some((m) => p.includes(m.parte.slice(0, 40)));
  });
  const aviso = `Hoy no tenemos ${nombres.map((n) => n.toLowerCase()).join(', ')} 🙈`;
  return [...lineas, aviso].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/*
  AL REVÉS: DECIR QUE NO HAY UN TAMAÑO QUE SÍ HAY (monitor, 23/12).

  "El pan dulce de dulce de leche y garrapiñadas lo tenemos en 1/2 kg a
  $32.000 y 1/4 kg a $18.000. Ahora bien, hoy solo nos queda el de 1/2 kg", con
  el de 1/4 prendido. La clienta quería dos de 1/4 y se llevó otro sabor. Pasa
  con lo que viene en tamaños (los pan dulces), así que se mira eso: el sabor
  se reconoce por sus palabras propias ("kinder", "garrapiñadas", "nutella"),
  y si la oración no nombra ninguno vale el último que se nombró antes.
*/
const TAMANO = /(1\/4|un cuarto|cuarto|1\/2|medio)(?:\s*(?:kg|kilo))?/;
const tamanoDe = (s: string): string => (/1\/4|cuarto/.test(s) ? '1/4' : '1/2');
const GENERICAS = new Set(['pan', 'dulce', 'relleno', 'rellena', 'de', 'y', 'con', 'kg']);

export function niegaTamanoQueHay(texto: string, products: Product[]): Product[] {
  // Las familias: mismo nombre sin el tamaño, con más de un tamaño en el catálogo.
  const familias = new Map<string, Product[]>();
  for (const p of products) {
    const m = p.name.match(/\s*\b(1\/4|1\/2)\s*kg\b/i);
    if (!m) continue;
    const base = plano(p.name.replace(m[0], " "));
    familias.set(base, [...(familias.get(base) ?? []), p]);
  }
  const conPalabras = [...familias.entries()]
    .filter(([, ps]) => ps.length > 1)
    .map(([base, ps]) => ({
      ps,
      palabras: base.split(/\s+/).filter((w) => w.length > 3 && !GENERICAS.has(w)),
    }));
  // Solo cuando se habla de pan dulce: "cookie nutella" no es el pan dulce de nutella.
  if (!conPalabras.length || !/\bpan(?:es)? dulces?\b/.test(plano(texto))) return [];

  const negados: Product[] = [];
  let ultima: (typeof conPalabras)[number] | null = null;
  for (const oracion of texto.split(/\n+|(?<=[.!?])\s+/)) {
    const o = plano(oracion);
    const nombradas = conPalabras.filter((f) => f.palabras.some((w) => new RegExp(`\\b${w}\\b`).test(o)));
    const familia = nombradas.length === 1 ? nombradas[0] : nombradas.length ? null : ultima;
    if (nombradas.length === 1) ultima = nombradas[0];
    if (!familia) continue;
    const solo = o.match(new RegExp(`\\bsolo\\s+(?:nos\\s+)?quedan?\\s+(?:el|la|los|las)?\\s*(?:de\\s+)?${TAMANO.source}`));
    // El tamaño que se niega es el que va pegado al "no queda", antes o después,
    // sin pasar un "pero" ni una coma: "el de 1/4 no nos queda, pero tenemos el de 1/2".
    const no =
      o.match(new RegExp(`${TAMANO.source}(?:(?!\\bpero\\b)[^.!?,]){0,40}?\\bno\\s+(?:nos\\s+)?(?:queda|quedan|hay|tenemos)\\b`)) ??
      o.match(new RegExp(`\\bno\\s+(?:nos\\s+)?(?:queda|quedan|hay|tenemos)\\b(?:(?!\\bpero\\b)[^.!?,]){0,40}?${TAMANO.source}`));
    const sinEse = solo
      ? familia.ps.filter((p) => !p.name.includes(tamanoDe(solo[1])))
      : no
        ? familia.ps.filter((p) => p.name.includes(tamanoDe(no[1])))
        : [];
    negados.push(...sinEse.filter((p) => p.availableToday && !negados.includes(p)));
  }
  return negados;
}
