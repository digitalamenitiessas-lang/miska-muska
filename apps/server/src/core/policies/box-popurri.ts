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
import type { Product } from '../types/domain.js';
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

/**
 * Con el Popurrí Navideño o el Papá Noel agotados, ¿el mensaje los nombra sin decir que no hay?
 * Lo nombra en una lista, lo ofrece, le pone hora de retiro: todo eso es venderlo.
 */
export function nombraAlgoAgotado(texto: string, products: Product[]): boolean {
  const agotados = products.filter((p) => seAgoto(p));
  const partes = plano(texto).split(/\n+|(?<=[.!?])\s+/);
  const sinDecirlo = (lo: (t: string) => boolean) =>
    partes.some(lo) && !partes.some((t, i) => (lo(t) || lo(partes[i - 1] ?? '')) && NIEGA.test(t));
  return (
    (agotados.some(esPopurri) && sinDecirlo((t) => POPURRI.test(t) && /navide/.test(t))) ||
    (agotados.some((p) => !esPopurri(p)) && sinDecirlo((t) => /\bbox (?:de )?papa noel\b/.test(t)))
  );
}

/**
 * Lo que se contesta cuando piden un box agotado, como lo dijo Agus (audio, 24/12):
 * "ese se agotó, pero te ofrezco los últimos box Felices Fiestas que nos quedan".
 * El Degustación no: "que ofrezca el Felices Fiestas".
 */
export function fraseDeAgotado(cual: string, products: Product[]): string {
  const ff = products.find((p) => p.availableToday && /^box felices fiestas/.test(plano(p.name)));
  if (!ff) return `El ${cual} se agotó 🙈`;
  return (
    `El ${cual} se agotó 🙈 pero te ofrezco los últimos Box Felices Fiestas que nos quedan 🎄 ` +
    `Sale $${ff.price.toLocaleString('es-AR')} y trae 3 mini pan dulces rellenos (Nutella, Kinder y ` +
    'dulce de leche), 2 budines rellenos (dulce de leche y Nutella), 1 shot de frutos rojos, 1 alfajor ' +
    'y 1 cookie de Mantecol. Te guardo uno?'
  );
}

/** ¿Le dice que el Popurrí se agotó sin ofrecerle el Felices Fiestas, o le ofrece el Degustación? */
export function agotadoSinOfrecerFelices(
  texto: string,
  ultimosDeLaClienta: string[],
  products: Product[],
): boolean {
  if (!products.some((p) => p.availableToday && /^box felices fiestas/.test(plano(p.name)))) return false;
  const dijo = plano(ultimosDeLaClienta.join('\n'));
  if (!POPURRI.test(dijo) || /desayuno|degustaci/.test(dijo)) return false;
  const t = plano(texto);
  if (!/se agoto|agotad/.test(t)) return false;
  return !/felices fiestas/.test(t) || /degustaci/.test(t);
}

/** La pregunta, como la escribió el local, con los precios del catálogo. */
export function preguntaPopurri(products: Product[]): string | null {
  const suyos = products.filter(esPopurri);
  const navideno = suyos.find((p) => /navide/.test(plano(p.name)));
  const desayuno = suyos.find((p) => !/navide/.test(plano(p.name)));
  if (!navideno || !desayuno) return null;
  const precio = (p: Product) => `$${p.price.toLocaleString('es-AR')}`;
  // Agotado (24/12): no hay nada que elegir. Se dice y se ofrece el Felices Fiestas.
  if (seAgoto(navideno)) {
    return `${fraseDeAgotado('Box Popurrí Navideño', products)}` +
      (desayuno.availableToday ? '\n\nY si buscabas el Box Popurrí de desayuno, avisame 😊' : '');
  }
  return (
    'Tenemos dos Box Popurrí 😊 Cuál querés?\n\n' +
    `🎄 Box Popurrí Navideño (${precio(navideno)}): 2 mini pan dulces (Nutella y Kinder) + 2 ` +
    'budines rellenos (dulce de leche y Nutella)\n' +
    `☕ Box Popurrí de desayuno (${precio(desayuno)}): budín, cookie, brownie, sandwich, cuadrado de ` +
    'coco, conito y alfajor'
  );
}
