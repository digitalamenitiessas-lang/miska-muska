/*
  LOS ERRORES DEL 31/12 A LA TARDE (monitor).

  1. EL DÍA. Tres clientas dijeron "es para hoy" y `crear_pedido` rebotó porque
     el modelo no puso la fecha: se les volvió a preguntar, dos y tres veces, y
     una venta de $38.500 se cayó. Lo que ella dijo completa el pedido.
  2. EL UBER DE ELLA. "Pasame la dirección a dónde lo querés que lo lleve el
     Uber": el Uber lo pide ella desde su app, esa dirección no la usa nadie.
  3. LA TARJETA. "Con tarjeta naranja sí! Pero en el local", por dos budines y un
     pan dulce: lo navideño se paga 100% por transferencia.
  4. "RECIBIDO!" quince segundos después de pasar el alias, sin ningún comprobante.
  5. "O PARA MAÑANA?" un 31 de diciembre: el 1/1 está cerrado.
  6. LA TARTA DE FRANUI Y LA DE DURAZNO. El local las publicó en historias y el
     bot dijo que solo hace la de frutilla, porque es la única del catálogo.
*/
import type { Product } from '../types/domain.js';
import { DIAS_CERRADOS, proximoDiaAbierto } from './dias-cerrados.js';
import { fechaLegible } from './revisiones.js';

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const oraciones = (texto: string): string[] => texto.split(/\n+|(?<=[.!?])\s+/).filter((o) => o.trim());

interface Mensaje {
  direction: string;
  author?: string;
  text: string | null;
  contentKind?: string;
  createdAt?: string;
}

/* ─────────────── 1. ya dijo que es para hoy ─────────────── */

const OTRO_DIA =
  /\b(?:(?<!(?:a|de|por|en) la )manana|mnn|otro dia|otra fecha|pasado manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|enero|febrero)\b/;
const DIJO_HOY =
  /\b(?:para|es|seria|seria para|todo) (?:hoy|ahora)\b|\bhoy mismo\b|^(?:si,? )?(?:para )?hoy\b[.! ]*$|\b(?:retir|busc|pas|voy|va|vamos|llev|quier|necesit)\w*\b[^.?!]{0,25}\bhoy\b/;
/** "Tenés para hoy?", "hasta qué hora abren hoy": preguntan, no dejan dicho el día. */
const PREGUNTA_SI_HAY =
  /\bpara hoy ?\?|\b(?:tenes|tienen|tendri\w*|hay|queda\w*|se puede|podria\w*|abr\w+|abiert\w+|atiend\w+|hacen|haciendo|saber)\b/;
/** Una dedicatoria ("hoy me toca pasar este día lejos de vos") no habla del pedido. */
const LARGO = 120;
const ES_SI = /^(?:si+|sisi|sip|dale|exacto|claro|perfecto|correcto|ok|okey|asi es)\b(?!.*\bno\b)/;
/** "Es para hoy, verdad?", sin dar a elegir otro día. */
const CONFIRMA_HOY = /\bhoy\b[^?]*\?/;

/** Lo que ella escribió cuando dijo que es para hoy, o null. Solo mira las últimas tres horas. */
export function dijoQueEsParaHoy(charla: Mensaje[], ahora: Date = new Date()): string | null {
  const desde = ahora.getTime() - 3 * 3_600_000;
  const ultimos = charla.slice(-16).filter((m) => !m.createdAt || Date.parse(m.createdAt) >= desde);
  for (let i = ultimos.length - 1; i >= 0; i--) {
    const m = ultimos[i]!;
    if (m.direction !== 'in' || !m.text) continue;
    const t = plano(m.text);
    if (OTRO_DIA.test(t)) return null;
    if (/\bdedicatoria\b/.test(t)) continue;
    const partes = oraciones(m.text).map(plano).filter((o) => o.length <= LARGO);
    if (partes.some((o) => DIJO_HOY.test(o) && !PREGUNTA_SI_HAY.test(o))) return m.text.trim();
    if (ES_SI.test(t)) {
      const antes = ultimos.slice(0, i).reverse().find((x) => x.direction === 'out' && x.text);
      const pregunta = antes && oraciones(antes.text!).map(plano).reverse().find((o) => o.includes('?'));
      if (pregunta && CONFIRMA_HOY.test(pregunta) && !OTRO_DIA.test(pregunta)) return m.text.trim();
    }
  }
  return null;
}

/** ¿Lo que pide es para hoy? Alcanza con que pregunte: "qué tortas tienen en este momento?". */
export function preguntaPorHoy(charla: Mensaje[], ahora: Date = new Date()): boolean {
  if (dijoQueEsParaHoy(charla, ahora)) return true;
  const contestado = charla.map((m) => m.direction).lastIndexOf('out');
  const nuevos = charla.slice(contestado + 1).filter((m) => m.direction === 'in' && m.text).map((m) => plano(m.text!));
  return nuevos.some((t) => /\b(?:hoy|ahora|en este momento)\b/.test(t)) && !nuevos.some((t) => OTRO_DIA.test(t));
}

/* ─────────────── 2. la dirección, cuando el Uber es de ella ─────────────── */

const PIDE_DIRECCION =
  /\b(?:pasame|pasa|decime|dame|mandame|completame|confirmame|necesito|me pasas|me decis|me falta)\b[^.?!]{0,60}\b(?:tu |la )?(?:direccion|domicilio)\b/;
/** "Te paso la dirección", "la dirección del local": esa se la damos nosotros. */
const LA_NUESTRA = /\bte (?:paso|doy|damos|pasamos|mando)\b[^.?!]{0,30}\bdireccion\b|\bdireccion (?:del local|nuestra)\b/;
const MANDA_UBER = /\b(?:mando|envio|pido|mandaria|mandare|voy a (?:mandar|enviar|pedir)|puedo mandar|te mando)\b[^.?!]{0,20}\buber\b/;

/** Le pide la dirección para un Uber que pide ella. Devuelve la oración. */
export function pideDireccionParaSuUber(texto: string, charla: Mensaje[]): string | null {
  const suyos = charla.slice(-10).filter((m) => m.direction === 'in' && m.text).map((m) => plano(m.text!));
  const mandaElla = suyos.some((t) => MANDA_UBER.test(t));
  const quiereCadete = suyos.some((t) => /\bcadete\b/.test(t)) || /\bcadete\b/.test(plano(texto));
  if (quiereCadete) return null;
  return (
    oraciones(texto)
      .find((o) => {
        const t = plano(o);
        return PIDE_DIRECCION.test(t) && !LA_NUESTRA.test(t) && (mandaElla || /\bque lo lleve el uber\b/.test(t));
      })
      ?.trim() ?? null
  );
}

/* ─────────────── 3. tarjeta para lo navideño ─────────────── */

const ES_NAVIDENO =
  /\bpan(?:es)? dulces?\b|\bbudin(?:es)? rellenos?\b|\bnaviden[oa]s?\b|\bdegustacion\b|\bfelices fiestas\b|\bpapa noel\b/;
const ACEPTA_TARJETA =
  /\btarjeta\b[^.?!\n]{0,40}\b(?:si|recargo|en el local)\b|\bsi\b[^.?!\n]{0,20}\bcon tarjeta\b|\b10 ?% de recargo\b/;

/** ¿Le dice que puede pagar con tarjeta algo que es de las fiestas? */
export function ofreceTarjetaParaLoNavideno(texto: string, charla: Mensaje[]): string | null {
  const o = oraciones(texto).find((x) => {
    const t = plano(x);
    return ACEPTA_TARJETA.test(t) && !/\bno (?:se puede|aceptamos|recibimos|tomamos|va)\b/.test(t);
  });
  if (!o) return null;
  const hablan = [texto, ...charla.slice(-6).filter((m) => m.direction === 'in').map((m) => m.text ?? '')];
  return hablan.some((x) => ES_NAVIDENO.test(plano(x))) ? o.trim() : null;
}

/* ─────────────── 4. "Recibido", sin comprobante ─────────────── */

const DA_POR_RECIBIDO = /\brecibido\b[^?]{0,60}\b(?:ya )?nos ponemos a (?:armar|preparar)\b/;
const DICE_QUE_PAGO = /\b(?:transferi|transferido|ya (?:pague|esta|mande|envie)|ahi (?:va|te)|comprobante|listo|pagado|pague)\b/;

/**
 * Acusa recibo de un pago que no llegó: después del último alias no mandó ni una
 * imagen, ni un archivo, ni dijo que transfirió. Si interviene el local, no se toca.
 */
export function recibidoSinComprobante(texto: string, charla: Mensaje[], alias?: string | null): boolean {
  const a = alias?.trim().toLowerCase();
  if (!a || !DA_POR_RECIBIDO.test(plano(texto))) return false;
  let i = charla.length - 1;
  while (i >= 0 && !(charla[i]!.direction === 'out' && (charla[i]!.text ?? '').toLowerCase().includes(a))) i--;
  if (i < 0 || charla[i]!.author === 'human') return false;
  return !charla.slice(i + 1).some(
    (m) =>
      m.author === 'human' && m.direction === 'out' ||
      (m.direction === 'in' &&
        (m.contentKind === 'image' ||
          m.contentKind === 'document' ||
          /^\[(?:imagen|archivo)/.test(m.text ?? '') ||
          DICE_QUE_PAGO.test(plano(m.text ?? '')))),
  );
}

export const FALTA_EL_COMPROBANTE =
  'Cuando hagas la transferencia mandame la captura por acá y lo ponemos a preparar 🙌🏼';

/* ─────────────── 5. "para mañana", y mañana está cerrado ─────────────── */

const MANANA = /(?<!(?:a|de|por|en) la )\bmanana\b/;
const SE_OFRECE =
  /\b(?:encarg\w+|pedir\w*|pedis|retir\w+|pas(?:as|ar|a|alo)|busc\w+|esper\w+|te lo (?:tomamos|hacemos|preparamos|dejamos)|lo queres|la queres|lo necesitas|te gustaria|preparamos)\b|\bo para manana\b/;
const DICE_CERRADO = /\bcerrad|\bno (?:abrimos|atendemos|abre|estamos|hay)\b/;

const mananaDe = (hoy: string): string => {
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** La parte del mensaje que ofrece algo para mañana, si mañana está cerrado. */
export function ofreceMananaCerrado(texto: string, hoy: string): string | null {
  if (!DIAS_CERRADOS.includes(mananaDe(hoy))) return null;
  return (
    texto
      .split(/\n+|(?<=[.!?])\s+|,?\s+pero\s+|;/i)
      .find((c) => {
        const t = plano(c);
        return MANANA.test(t) && SE_OFRECE.test(t) && !DICE_CERRADO.test(t);
      })
      ?.trim() ?? null
  );
}

/** Último recurso: en esa parte, "mañana" pasa a ser el próximo día abierto. */
export function corregirMananaCerrado(texto: string, hoy: string): string {
  let r = texto;
  const dia = fechaLegible(proximoDiaAbierto(mananaDe(hoy)));
  for (let n = 0; n < 4; n++) {
    const parte = ofreceMananaCerrado(r, hoy);
    if (!parte) break;
    const nueva = parte.replace(/(?<!(?:a|de|por|en) la )mañana(?! (?:viernes|sábado|domingo|lunes)\b)/i, `el ${dia}`);
    if (nueva === parte) break;
    r = r.replace(parte, nueva);
  }
  return r;
}

/* ─────────────── 6. tartas que no están en el catálogo ─────────────── */

const SABORES: [RegExp, string][] = [
  [/\bfranui\b/, 'Franui'],
  [/\bduraznos?\b/, 'durazno'],
];

/**
 * La tarta por la que pregunta y que no está cargada. `recien`: lo dijo en lo que
 * todavía no se le contestó. Si ya se le contestó y eligió otra cosa, no se insiste.
 */
export function tartaQueNoEstaCargada(
  charla: Mensaje[],
  products: Pick<Product, 'name'>[],
): { nombre: string; recien: boolean } | null {
  const ultimos = charla.slice(-10);
  const contestado = ultimos.map((m) => m.direction).lastIndexOf('out');
  for (let i = ultimos.length - 1; i >= 0; i--) {
    const m = ultimos[i]!;
    if (m.direction !== 'in' || !m.text) continue;
    const t = plano(m.text);
    if (!/\btartas?\b/.test(t)) continue;
    for (const [re, nombre] of SABORES) {
      if (!re.test(t)) continue;
      const cargada = products.some((p) => /\btarta\b/.test(plano(p.name)) && re.test(plano(p.name)));
      return cargada ? null : { nombre, recien: i > contestado };
    }
  }
  return null;
}

/** ¿Dice que lo consulta con el local? */
export const consultaLaTarta = (texto: string): boolean =>
  /\b(?:consult\w+|cheque\w+|averigu\w+|pregunto|te confirm\w+)\b/.test(plano(texto));

/** ¿Dice que esa tarta no la hacen? */
export function niegaLaTarta(texto: string): boolean {
  return (
    /\bunica tarta\b|\bsolo (?:hacemos|tenemos) (?:la )?tartas?\b|\btartas\b[^.!?\n]{0,30}\bsolo\b|\btartas? (?:de |del? )?(?:franui|duraznos?) no\b|\bno (?:tenemos|hacemos|manejamos|trabajamos)\b[^.!?\n]{0,30}\b(?:tartas? (?:de )?(?:franui|duraznos?)|duraznos?)\b|\bno una tarta\b/.test(plano(texto))
  );
}
