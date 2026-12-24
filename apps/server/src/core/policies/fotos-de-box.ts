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
*/
import type { Product, StoredMessage } from '../types/domain.js';
import { seAgoto } from './rules.js';

/** La categoría del catálogo donde viven los box navideños. */
const CATEGORIA_NAVIDAD = /navidad/i;
/** No más de dos: son los dos flyers de box que el local pidió mandar juntos. */
const MAXIMO = 2;

const sinTildes = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "Box Papá Noel 🚫🛵" se busca como "box papa noel": sin emojis ni tildes. */
const nombreBuscable = (nombre: string): string =>
  sinTildes(nombre)
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export interface FotosDeBoxInput {
  /** Las burbujas de texto que va a mandar este turno. */
  textos: string[];
  /** Cuántas fotos trae ya el turno. */
  fotosDelTurno: number;
  products: Product[];
  history: StoredMessage[];
  /** Si la charla ya tiene un pedido vigente o se cargó uno en este turno. */
  hayPedido: boolean;
}

/**
 * Las fotos de box navideños que habría que agregar, en el orden en que el
 * texto los nombra. Vacío si no corresponde ninguna.
 */
export function fotosDeBoxQueFaltan(input: FotosDeBoxInput): Product[] {
  const { textos, fotosDelTurno, products, history, hayPedido } = input;
  if (fotosDelTurno > 0 || hayPedido) return [];

  const salientesConImagen = history.filter(
    (m) => m.direction === 'out' && m.contentKind === 'image',
  );
  // Una imagen del local no lleva rótulo: no sabemos qué foto era.
  if (salientesConImagen.some((m) => m.author !== 'bot')) return [];
  const yaSalieron = nombreBuscable(salientesConImagen.map((m) => m.text ?? '').join(' | '));

  const texto = nombreBuscable(textos.join(' '));
  if (!texto) return [];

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
