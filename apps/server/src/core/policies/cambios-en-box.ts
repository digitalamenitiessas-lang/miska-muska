/*
  LOS BOX VIENEN ARMADOS (monitor, 30/12). Florencia preguntó por el Popurrí
  Navideño y el bot le habló del de desayuno, le ofreció "con el pan dulce de
  dulce de leche en lugar de uno de los productos" y después le preguntó cuál
  sacar. Nadie se lo había pedido así y la cocina no lo hace. Si lo pide ella,
  eso va por `consultar_modificacion`; ofrecerlo, nunca.
*/
interface Mensaje {
  direction: string;
  text: string;
}

const plano = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const PIDE_CAMBIO =
  /\b(?:en (?:lugar|vez|reemplazo) de (?:un[oa]?|algun[oa]?|otr[oa])\b|(?:podria|podrias|queres|quieras|quisieras|gustaria|podemos)\b[^.?!\n]{0,45}\b(?:reemplaz|sacar|cambiar(?:le|lo|la)? (?:algo|algun|un|el|la|por)|sustitu))/;
const DE_BOX = /\b(?:box|desayuno|popurri|trae|vienen?)\b/;
/** "Lo reemplazamos por chipá porque no quedó": lo decidió el local, no es una oferta. */
const LO_DIJO_EL_LOCAL = /\b(?:el local|consult|chequ)/;

/** "Querés cambiar el retiro a envío?" no es sobre lo que trae. */
const ES_LA_ENTREGA = /\b(?:retiro|envio|dia|fecha|hora|horario|pedido|sabor|tamano)\b/;
const LO_PIDE =
  /\b(?:reemplaz|cambi|sacar|saca[rn]?le|en (?:lugar|vez) de|agreg|sumar|personaliz|puede (?:ser|ir|venir)|se puede|sin )/;

/** ¿El cambio lo está pidiendo ella? Entonces preguntarle cuál es lo que corresponde. */
export const pideCambio = (charla: Mensaje[]): boolean =>
  charla.filter((m) => m.direction === 'in').slice(-3).some((m) => LO_PIDE.test(plano(m.text ?? '')));

const partes = (t: string): string[] => t.split(/(\n+|(?<=[.!?])\s+)/);
const mala = (cruda: string, todo: string): boolean => {
  const o = plano(cruda);
  return /\?/.test(cruda) && PIDE_CAMBIO.test(o) && !LO_DIJO_EL_LOCAL.test(o) && !ES_LA_ENTREGA.test(o) && DE_BOX.test(todo);
};

/** La pregunta con la que ofrece cambiarle algo a un box, o null. */
export function ofreceCambioEnBox(texto: string): string | null {
  const todo = plano(texto);
  return partes(texto).find((o) => mala(o, todo))?.trim() ?? null;
}

/** Último recurso: esa pregunta dice cómo vienen. */
export function corregirCambioEnBox(texto: string): string {
  const todo = plano(texto);
  let dicho = false;
  return partes(texto)
    .map((o) => {
      if (!mala(o, todo)) return o;
      if (dicho) return '';
      dicho = true;
      return 'Los box vienen armados así, tal cual. Lo querés?';
    })
    .join('')
    .trim();
}

const POPURRI = /\b(?:popurr?i|popourr?i|potpourri|popurry)/;
const ES_NAVIDENO = /navid|pan(?:es)?\s*dulce|budin(?:es)? relleno|fiestas|fin de ano|\b30[.,]?000\b|\b30\s*mil\b/;
const ES_DESAYUNO = /desayun|\b36[.,]?000\b|\b36\s*mil\b|chipa|alfajor/;

/** ¿Ella habla del Popurrí Navideño y el mensaje solo nombra el de desayuno? */
export function confundePopurri(texto: string, charla: Mensaje[]): boolean {
  const t = plano(texto);
  if (!/popurri (?:de |del )?desayuno/.test(t) || /navide/.test(t)) return false;
  const suyos = charla.filter((m) => m.direction === 'in').slice(-6).map((m) => plano(m.text ?? ''));
  if (!suyos.slice(-3).some((x) => POPURRI.test(x))) return false;
  return suyos.some((x) => POPURRI.test(x) && ES_NAVIDENO.test(x)) && !suyos.some((x) => ES_DESAYUNO.test(x));
}
