/*
  "BOX POPURRÍ" A SECAS SON DOS PRODUCTOS (Agus, 23/12/2026).

  Lorena preguntó "¿Cuánto cuesta el box POPURRI?", el bot le contestó con el de
  desayuno ($36.000), se lo cobró, y ella quería el navideño ($30.000): hubo que
  devolverle la plata. El conocimiento ya decía "SIEMPRE preguntá cuál quiere
  ANTES de pasar precio o tomar el pedido", y no alcanzó.

  Acá se decide si todavía no se sabe cuál quiere. Solo cuando es la clienta la
  que lo trae, sin nada que lo defina: si antes se le mostró uno de los dos, "el
  popurrí" es ese; si mandó una foto, el modelo la ve; y si ya la atiende una
  persona, no se mete.

  Dura lo que duran las fiestas: después, "box popurrí" vuelve a ser uno solo.
*/
import type { Order, Product } from '../types/domain.js';
import { esPanDulce, nombraPanDulce } from './pan-dulce.js';
import { seAgoto } from './rules.js';

const HASTA = '2026-12-31';

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const POPURRI = /\b(?:popurr?i|popourr?i|potpourri|popurry)/;
const LO_DEFINE =
  /navid|desayun|pan(?:es)?\s*dulce|budin|fiestas|fin de ano|regalo empresarial|chipa|brownie|\b3[06][.,]?000\b|\b3[06]\s*mil\b|papa noel/;

const YA_PEDIDO = /\b(?:hice|habia hecho|ya hice|tengo) un (?:pedido|encargo)|\bya (?:lo |la )?(?:pedi|encargue|pague)\b|\bmi pedido\b|uber eats/;

interface Mensaje {
  direction: string;
  author: string;
  text: string;
  contentKind?: string;
}

export const esPopurri = (p: { name: string } | null | undefined): boolean =>
  !!p && /^box/.test(plano(p.name)) && POPURRI.test(plano(p.name));

/** ¿La clienta pidió "box popurrí" y todavía no se sabe cuál de los dos? */
export function popurriSinDefinir(charla: Mensaje[], hoy: string): boolean {
  if (hoy > HASTA) return false;
  const ventana = charla.slice(-14);
  const primera = ventana.findIndex(
    (m) => m.direction === 'in' && POPURRI.test(plano(m.text ?? '')),
  );
  if (primera < 0) return false;
  // Tiene que ser de lo que se está hablando ahora, no de hace diez mensajes.
  const entrantes = ventana.filter((m) => m.direction === 'in');
  if (!entrantes.slice(-3).some((m) => POPURRI.test(plano(m.text ?? '')))) return false;

  if (entrantes.some((m) => LO_DEFINE.test(plano(m.text ?? '')))) return false;
  // Habla de uno que ya pidió ("hice un pedido por Uber Eats de un box popurrí"): no hay nada que elegir.
  if (entrantes.some((m) => YA_PEDIDO.test(plano(m.text ?? '')))) return false;
  if (entrantes.some((m) => m.contentKind && !/^(text|audio)$/.test(m.contentKind))) return false;
  const salientes = ventana.filter((m) => m.direction === 'out');
  if (salientes.some((m) => POPURRI.test(plano(m.text ?? '')))) return false;
  return !ventana.slice(primera).some((m) => m.direction === 'out' && m.author !== 'bot');
}

/** ¿El mensaje muestra los dos? Entonces está preguntando bien. */
export function muestraLosDosPopurri(texto: string): boolean {
  const t = plano(texto);
  return POPURRI.test(t) && /navide/.test(t) && /desayuno/.test(t);
}

const NIEGA = /agotad|se agoto|\bya no\b|\bno (?:nos |te )?(?:hay|queda|quedan|quedo|tenemos)\b|sin stock/;

/** El box, no el saludo ("felices fiestas!") ni la caja en la que viene el Popurrí. */
const esFelicesFiestas = (crudo: string) => {
  const t = crudo.replace(/caja (?:roja )?(?:de )?["“]?felices fiestas/g, '');
  return (
    /\b(?:box|combo|el|del|al|los|un) (?:de )?["“]?felices fiestas/.test(t) ||
    /felices fiestas["”]?(?:[^\n]{0,25}\$|,? (?:o |y )?(?:el )?(?:box )?(?:popurr|degustaci))/.test(t)
  );
};
/** Cómo se nombra cada box navideño. */
const NOMBRA: Array<[RegExp, (t: string) => boolean]> = [
  [/popurri navide/, (t) => new RegExp(`${POPURRI.source}[a-z]*,? (?:de )?navide`).test(t)],
  [/papa noel/, (t) => /\bbox (?:de )?papa noel\b/.test(t)],
  [/felices fiestas/, esFelicesFiestas],
  [/degustacion/, (t) => /\bdegustaci/.test(t)],
  [/box (?:de )?cookies/, (t) => /\bbox (?:de )?cookies\b/.test(t)],
];

/**
 * Los box agotados que el mensaje nombra sin decir que no hay. Lo nombra en una
 * lista, lo ofrece, le pone hora de retiro: todo eso es venderlo. También
 * "hoy no nos queda, pero lo podés encargar".
 */
export function agotadosQueNombra(texto: string, products: Product[]): Product[] {
  // "Se agotó el Felices Fiestas, pero podés encargar el Popurrí": son dos cosas distintas.
  const partes = plano(texto).split(/\n+|(?<=[.!?])\s+|,?\s*\b(?=pero\b|aunque\b)/).filter((t) => t.trim());
  return products.filter((p) => {
    if (!seAgoto(p)) return false;
    const lo = nombraPanDulce(p) ?? NOMBRA.find(([re]) => re.test(plano(p.name)))?.[1];
    if (!lo) return false;
    const nombraOtro = (t: string) => NOMBRA.some(([, es]) => es !== lo && es(t));
    const menciones = partes.flatMap((t, i) => (lo(t) ? [i] : []));
    if (!menciones.length) return false;
    const niega = menciones.some((i) => {
      const sigue = partes[i + 1] ?? '';
      const loEncarga = [partes[i]!, sigue].some((t) => /\bencarg/.test(t) && (lo(t) || !nombraOtro(t)));
      if (/agot/.test(partes[i]!)) return true;
      if (NIEGA.test(partes[i]!)) return !loEncarga;
      return /agot/.test(sigue) && !nombraOtro(sigue);
    });
    return !niega;
  });
}

/** Lo que se ofrece en lugar de un box agotado: el Felices Fiestas (Agus, 24/12) y, sin ese, los otros dos. */
export function reemplazosDeAgotado(products: Product[]): Product[] {
  const buscar = (re: RegExp) => products.find((p) => re.test(plano(p.name)) && !seAgoto(p));
  const ff = buscar(/^box felices fiestas/);
  if (ff) return [ff];
  return [buscar(/^box popurri navide/), buscar(/^box degustacion/)].filter((p): p is Product => !!p);
}

const TRAE: Array<[RegExp, string]> = [
  [
    /felices fiestas/,
    '3 mini pan dulces rellenos (Nutella, Kinder y dulce de leche), 2 budines rellenos (dulce de ' +
      'leche y Nutella), 1 shot de frutos rojos, 1 alfajor y 1 cookie de Mantecol',
  ],
  [/popurri navide/, '2 mini pan dulces rellenos (Nutella y Kinder) y 2 budines rellenos (dulce de leche y Nutella)'],
  [/degustacion/, '16 porciones de postres'],
];

/** "Pan dulces y budines hay en stock, para que ofrezca eso" (Sofi, 30/12). */
function panDulcesYBudines(products: Product[]): string | null {
  const hay = products.filter((p) => p.availableToday && (esPanDulce(p) || /^budin relleno/.test(plano(p.name))));
  if (!hay.length) return null;
  const que = [
    hay.some((p) => esPanDulce(p)) ? 'Pan dulces rellenos' : '',
    hay.some((p) => !esPanDulce(p)) ? 'Budines rellenos' : '',
  ].filter(Boolean).join(' y ').replace('dulces rellenos y Budines', 'dulces y budines');
  return `🍞 ${que}, desde $${Math.min(...hay.map((p) => p.price)).toLocaleString('es-AR')}`;
}

/** Qué ofrecer en lugar de lo agotado, en palabras, para las notas al modelo. */
export function alternativasDe(cuales: Product[], products: Product[]): string {
  const pan = products.filter((p) => p.availableToday && esPanDulce(p)).map((p) => p.name);
  const budines = products.filter((p) => p.availableToday && /^budin relleno/.test(plano(p.name))).map((p) => p.name);
  const soloPan = cuales.length > 0 && cuales.every((p) => esPanDulce(p));
  const box = soloPan ? [] : reemplazosDeAgotado(products).map((p) => p.name);
  return [...box, ...pan, ...budines].join(', ') || 'otra cosa que haya hoy';
}

/** Lo que se contesta cuando piden un box agotado: que no hay más, y qué hay en su lugar. */
export function fraseDeAgotado(cual: string, products: Product[]): string {
  if (/^pan dulce/.test(plano(cual))) {
    const hay = products.filter((p) => p.availableToday && esPanDulce(p));
    if (!hay.length) return `El ${cual} se agotó 🙈 Te cuento qué otras cosas tenemos?`;
    const lista = hay.map((p) => `🍞 ${p.name}: $${p.price.toLocaleString('es-AR')}`);
    return `El ${cual} se agotó 🙈 pero tenemos:\n\n${lista.join('\n')}\n\nCuál te gusta?`;
  }
  const otros = reemplazosDeAgotado(products);
  const sueltos = panDulcesYBudines(products);
  if (!otros.length && !sueltos) return `El ${cual} se agotó 🙈 Te cuento qué otras cosas tenemos?`;
  const lineas = otros.map((p) => {
    const trae = TRAE.find(([re]) => re.test(plano(p.name)))?.[1];
    return `🎄 ${p.name} ($${p.price.toLocaleString('es-AR')})${trae ? `: ${trae}` : ''}`;
  });
  if (sueltos) lineas.push(sueltos);
  return `El ${cual} se agotó 🙈 pero te puedo ofrecer:\n\n${lineas.join('\n')}\n\nTe gusta? Para qué día lo querés?`;
}

/*
  "CUANDO LA GENTE PREGUNTE POR ESO, QUE INSINÚE COMPRAR EL DEGUSTACIÓN, QUE SÍ NOS
  QUEDA, O LOS PAN DULCES Y BUDINES" (Agus, 30/12). A tres clientas les dijo que el
  Felices Fiestas se agotó y no nombró los pan dulces; a una, tampoco el Degustación.
*/
export function sugerirAlternativas(texto: string, antes: string[], products: Product[]): string | null {
  const t = plano(texto);
  const dichoAgotado = t
    .split(/\n+|(?<=[.!?])\s+/)
    .some((o) => /agot|\bno (?:nos )?qued|\bya no hay\b/.test(o) && NOMBRA.some(([re, es]) => es(o) && products.some((p) => re.test(plano(p.name)) && seAgoto(p))));
  // Si ya le está cobrando o tomando otra cosa, no se le vuelve a ofrecer.
  if (!dichoAgotado || /\balias\b|\btotal\b|\bcomprobante\b/.test(t)) return null;
  const previo = plano(antes.join('\n'));
  const dice = (re: RegExp) => re.test(t) || re.test(previo);
  const box = products.find((p) => p.availableToday && /^box degustacion/.test(plano(p.name)));
  const partes = [
    box && !dice(/degustaci/) ? `el ${box.name} ($${box.price.toLocaleString('es-AR')}, 16 porciones de postres)` : '',
  ];
  // Los mini pan dulces y budines que trae el box no son una sugerencia.
  const sueltos = panDulcesYBudines(products)?.replace(/^\S+ /, '');
  const sinLoQueTrae = t.replace(/\b(?:\d+|mini) (?:mini )?(?:pan(?:es)? dulces?|budin(?:es)?)[^\n]*/g, '');
  if (sueltos && !/\bpan(?:es)? dulces?\b|\bbudin/.test(sinLoQueTrae) && !/desde \$|pan(?:es)? dulces? (?:rellenos )?y budin|budines (?:rellenos )?y pan/.test(previo)) {
    partes.push(sueltos[0]!.toLowerCase() + sueltos.slice(1));
  }
  const faltan = partes.filter(Boolean);
  if (!faltan.length) return null;
  return `🎄 También tenemos ${faltan.join(' y ')}.`;
}

/** ¿Ya lo tiene pagado o tomado por el local? A quien lo compró no se le dice que se agotó. */
export const yaLoCompro = (pedidos: Order[], p: Product, hoy: string): boolean =>
  pedidos.some(
    (o) =>
      o.status !== 'cancelado' &&
      (o.paid > 0 || o.status !== 'borrador') &&
      (!o.deliveryDate || o.deliveryDate >= hoy) &&
      o.items.some((i) => i.productId === p.id || plano(i.description ?? '').includes(plano(p.name))),
  );

/** La pregunta, como la escribió el local, con los precios del catálogo. */
export function preguntaPopurri(products: Product[]): string | null {
  const suyos = products.filter(esPopurri);
  const navideno = suyos.find((p) => /navide/.test(plano(p.name)));
  const desayuno = suyos.find((p) => !/navide/.test(plano(p.name)));
  if (!navideno || !desayuno) return null;
  const precio = (p: Product) => `$${p.price.toLocaleString('es-AR')}`;
  if (seAgoto(navideno)) {
    return (
      `El Box Popurrí Navideño se agotó 🙈 El que tenemos es el Box Popurrí de desayuno (${precio(desayuno)}): ` +
      'budín, cookie, brownie, sandwich, cuadrado de coco, conito y alfajor ☕ Te sirve ese?'
    );
  }
  return (
    'Tenemos dos Box Popurrí 😊 Cuál querés?\n\n' +
    `🎄 Box Popurrí Navideño (${precio(navideno)}): 2 mini pan dulces (Nutella y Kinder) + 2 ` +
    'budines rellenos (dulce de leche y Nutella)\n' +
    `☕ Box Popurrí de desayuno (${precio(desayuno)}): budín, cookie, brownie, sandwich, cuadrado de ` +
    'coco, conito y alfajor'
  );
}

/** Agrega el renglón antes de la pregunta con la que cierra, si cierra con una. */
export function ponerAntesDeLaPregunta(burbujas: string[], renglon: string): string[] {
  const parrafos = (burbujas.at(-1) ?? '').split(/\n{2,}/);
  // Solo si el último párrafo es la pregunta sola: "Tenemos el Degustación. Te interesa?" no se corta.
  const cierra = parrafos.length > 1 && parrafos.at(-1)!.length < 90 && !/\$/.test(parrafos.at(-1)!) && /\?[^\p{L}\p{N}]*$/u.test(parrafos.at(-1)!);
  parrafos.splice(cierra ? parrafos.length - 1 : parrafos.length, 0, renglon);
  return [...burbujas.slice(0, -1), parrafos.filter(Boolean).join('\n\n')];
}
