/*
  LA FOTO DEL BOX, AUNQUE EL MODELO NO LA PIDA.

  La publicidad de Navidad manda un mensaje armado: "¿Cuánto cuesta el BOX
  FELICES FIESTAS?". El local pidió que a eso se conteste con la foto del box
  —el flyer trae lo que tiene y el precio, y es lo que vende— y la regla está
  en el conocimiento y en la descripción de `mandar_foto`. Aun así, el 15/12/2026
  el bot habló de un box navideño en 165 charlas y mandó alguna foto en 51: en
  las otras contestó con el precio y la lista en texto. Agus lo reportó al día
  siguiente: "no está mandando las fotos de los box".

  Cuando una regla del prompt se incumple dos de cada tres veces, deja de ser un
  descuido del modelo y pasa a ser trabajo nuestro. Esto la cumple desde afuera:
  si el texto del turno nombra un box navideño y el turno no mandó ninguna foto,
  se agrega la de ese box.

  Con cuidado de no repetir ni molestar:
  - Solo si el turno no trajo fotos. Si el modelo eligió otras, se respeta.
  - Solo la de un box cuya foto no haya salido ya en la charla (el rótulo queda
    en el texto guardado: "[imagen] Box Felices Fiestas").
  - Nada si alguien del local mandó imágenes en la charla: el panel no las
    rotula, así que no hay forma de saber si ya era esa.
  - Nada si la charla ya tiene un pedido: a esa altura la foto llega tarde.

  Y "¿QUÉ SE PUEDE ENCARGAR?" SE CONTESTA CON LAS CUATRO FOTOS (Agus, 26/12):
  "suelen preguntar qué te puedo encargar, qué box navideño te ha quedado, qué
  pan dulce tenés: ¿se les puede mandar eso como opciones en vez de la listita,
  para que vean?". Son los flyers del Felices Fiestas, el Popurrí, el Degustación
  y el de pan dulces y budines. Acá no importa si el modelo mandó una o dos: se
  completa con las que falten.
*/
import type { Product, StoredMessage } from '../types/domain.js';
import { seAgoto } from './rules.js';

/** La categoría del catálogo donde viven los box navideños. */
const CATEGORIA_NAVIDAD = /navidad/i;
/** Cuando el texto nombra un box puntual: no más de dos. */
const MAXIMO = 2;
/** Las opciones para encargar, en el orden en que las mandó Agus. */
const OPCIONES = [/^box felices fiestas/, /^box popurri navide/, /^box degustacion/, /^pan dulce kinder 1 2/];
const HASTA_OPCIONES = '2026-12-31';

const sinTildes = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "Box Papá Noel 🚫🛵" se busca como "box papa noel": sin emojis ni tildes. */
const nombreBuscable = (nombre: string): string =>
  sinTildes(nombre)
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const NOMBRA_UNO =
  /felices fiestas|popurr?i|popourr?i|potpourri|popurry|degustaci|papa noel|requete|kinder|nutella|ferrero|garrapi|interactivo|infantil/;
const DE_OTRA_COSA =
  /desayun|cumple|torta|tarta|sin tacc|celiac|sorrentin|cookie|galleta|galletita|alfajor|helado|curso|reserva|halloween/;
/** Ya está en otra etapa: el retiro, el pago, un pedido hecho. */
const DE_UN_PEDIDO =
  /\b(?:retir\w*|busc\w*|paso|pasar|hora|horario|pague|pagar|transfer\w*|comprobante|alias|mi pedido|hice un|ya (?:pedi|encargue)|encargue|llego|listo|envios?|enviar?|mandan|llevan|direccion)\b/;
const PREGUNTA =
  /\b(?:que|cuales?|cuantos?|cuanto|precios?|info|informacion|ten[eé]s|tienen?|tenias|hay|quedan?|quedo|ofrecen|venden|opciones|catalogo|quiero|quisiera|queria|busco|necesito|mostra\w*|ver)\b/;
const LO_NAVIDENO = /\bbox(?:es)?\b|navide|navidad|\bfiestas\b|ano nuevo|fin de ano/;
const PAN_DULCE = /\bpan(?:es)? (?:dulces?|de navidad)\b|\bbudin(?:es)? (?:rellenos?|navide\w*)\b/;
const QUE_ENCARGO = /\bque\b[^.?\n]{0,40}\b(?:encarg\w*|pedir)\b/;

/** ¿Pregunta en general qué hay para encargar? "todo" → las cuatro; "panes" → solo ese flyer. */
export function preguntaQueHay(mensajes: string[]): 'todo' | 'panes' | null {
  const t = sinTildes(mensajes.join('\n')).replace(/pan(es)? de navidad/g, 'pan dulce').replace(/fel[ií]z (?:ano nuevo|navidad)|felices fiestas(?=\s*!)/g, '');
  if (!t.trim() || NOMBRA_UNO.test(t) || DE_OTRA_COSA.test(t) || DE_UN_PEDIDO.test(t)) return null;
  if (LO_NAVIDENO.test(t) && PREGUNTA.test(t)) return 'todo';
  if (PAN_DULCE.test(t) && PREGUNTA.test(t)) return 'panes';
  if (QUE_ENCARGO.test(t)) return 'todo';
  return null;
}

export interface FotosDeBoxInput {
  /** Las burbujas de texto que va a mandar este turno. */
  textos: string[];
  /** Cuántas fotos trae ya el turno. */
  fotosDelTurno: number;
  /** Las URL de esas fotos: para completar las opciones sin repetir. */
  urlsDelTurno?: string[];
  hoy?: string;
  products: Product[];
  history: StoredMessage[];
  /** Si la charla ya tiene un pedido vigente o se cargó uno en este turno. */
  hayPedido: boolean;
}

/**
 * Las fotos que habría que agregar a las del turno. Si preguntó qué hay, las
 * opciones que falten; si no, las de los box que nombra el texto. Vacío si no
 * corresponde ninguna.
 */
export function fotosDeBoxQueFaltan(input: FotosDeBoxInput): Product[] {
  const { textos, fotosDelTurno, products, history, hayPedido } = input;

  const salientesConImagen = history.filter(
    (m) => m.direction === 'out' && m.contentKind === 'image',
  );
  // Una imagen del local no lleva rótulo: no sabemos qué foto era.
  if (salientesConImagen.some((m) => m.author !== 'bot')) return [];
  const yaSalieron = nombreBuscable(salientesConImagen.map((m) => m.text ?? '').join(' | '));

  const texto = nombreBuscable(textos.join(' '));
  if (!texto) return [];

  const ultimoSaliente = history.map((m) => m.direction).lastIndexOf('out');
  const recien = history.slice(ultimoSaliente + 1).filter((m) => m.direction === 'in');
  const pregunta =
    (input.hoy ?? '') <= HASTA_OPCIONES && recien.every((m) => m.contentKind !== 'image')
      ? preguntaQueHay(recien.map((m) => m.text ?? ''))
      : null;
  // "Precio del box" puede ser un desayuno: si el bot contestó solo de eso, no van.
  const hablaDeDesayunos = /desayuno/.test(texto) && !/navide|felices fiestas|degustacion|pan dulce/.test(texto);
  if (pregunta && !hablaDeDesayunos) {
    const urls = new Set(input.urlsDelTurno ?? []);
    const elegidas = OPCIONES.map((re) => products.find((p) => re.test(nombreBuscable(p.name))))
      // La de un pan dulce es el flyer de todos: sale aunque ese esté agotado.
      .filter((p): p is Product => !!p?.imageUrl && (!seAgoto(p) || /^pan dulce/i.test(p.name)))
      .filter((p) => pregunta === 'todo' || /^pan dulce/.test(nombreBuscable(p.name)))
      .filter((p) => !urls.has(p.imageUrl!))
      .filter((p) => !yaSalieron.includes(/^pan dulce/i.test(p.name) ? 'pan dulce' : nombreBuscable(p.name)));
    return elegidas.slice(0, Math.max(0, OPCIONES.length - fotosDelTurno));
  }
  if (fotosDelTurno > 0 || hayPedido) return [];

  const candidatos = products
    .filter(
      (p) =>
        CATEGORIA_NAVIDAD.test(String(p.category)) &&
        /^box\b/i.test(p.name.trim()) &&
        // "El Popurrí se agotó" lo nombra, y salía su flyer con el precio (24/12).
        !seAgoto(p) &&
        !!p.imageUrl,
    )
    .map((p) => ({ p, nombre: nombreBuscable(p.name), pos: -1 }))
    .filter((c) => c.nombre.length > 4);

  for (const c of candidatos) c.pos = texto.indexOf(c.nombre);

  return candidatos
    .filter((c) => c.pos >= 0 && !yaSalieron.includes(c.nombre))
    .sort((a, b) => a.pos - b.pos)
    .slice(0, MAXIMO)
    .map((c) => c.p);
}

/**
 * La foto del Degustación no trae el precio, a diferencia de los otros flyers.
 * Si sale en el turno y el texto no lo dice, esta es la línea que falta.
 */
export function precioDelDegustacion(
  textos: string[],
  urls: string[],
  products: Product[],
): string | null {
  const p = products.find((x) => /^box degustacion/.test(nombreBuscable(x.name)));
  if (!p?.imageUrl || !p.price || !urls.includes(p.imageUrl)) return null;
  const precio = p.price.toLocaleString('es-AR');
  if (textos.join('\n').replace(/\D/g, '').includes(String(p.price))) return null;
  return `🍰 El Box Degustación sale $${precio} y trae 16 porciones de postres.`;
}
