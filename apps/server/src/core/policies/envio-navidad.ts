/*
  LO DE NAVIDAD NO LO LLEVAMOS NOSOTROS (Sofi, 22/12).

  "Me está ofreciendo envío para los box. Que diga que no hay envíos con
  cadetería propia porque no tenemos. Lo que sí pueden hacer es mandar un Uber,
  pero sí o sí tienen que decir el nombre, el apellido y lo que retiran."

  El mismo 22/12 el bot escribió, entre otros:
    15:03  "Pan dulce relleno de Nutella y Ferrero 1/2 kg: $35.000 Lo llevaría
            nuestro cadete para que llegue en perfectas condiciones"
    14:53  "Para los pan dulces de hoy: Total $38.000 … confirmamos el envío y
            te avisamos cuánto sale llegar a tu zona"

  Vale para toda la categoría "Navidad y Año Nuevo": box navideños, Degustación,
  Papá Noel, Box cookies, pan dulces y budines rellenos. Los desayunos y los box
  de siempre (Requete Feliz, Popurrí de desayuno) siguen como estaban.

  Cómo se mira: por oración. Una oración que ofrece llevarlo nosotros (o habla
  del costo del envío a la zona) está mal si nombra algo navideño, o si la charla
  es solo de cosas navideñas. Si en el mensaje también hay un desayuno, solo
  cuentan las oraciones que nombran lo navideño: "los desayunos sí los llevamos
  nosotros" está bien dicho.
*/
import { NO_ES_UNA_OFERTA, OFRECE_EL_CADETE, plano } from './cadete.js';

/** Lo que dice el bot cuando le preguntan por envío de algo navideño. */
export const RESPUESTA_NAVIDAD_SIN_CADETE =
  'Para los productos de Navidad no tenemos envío con cadete propio 🙈 Lo podés retirar en el ' +
  'local (Marcos Paz 473) o mandar un Uber a buscarlo: la persona que retire tiene que venir sí ' +
  'o sí con tu nombre y apellido y saber qué retira 🫶🏼';

const NAVIDENO =
  /\b(navide\w*|navidad|felices fiestas|papa noel|degustacion|pan(?:es)? dulces?|mini pan dulces?|budin(?:es)? rellenos?|cookies edicion)\b/;

// Desayunos y box que NO son de Navidad: con esos el cadete sigue valiendo.
const DESAYUNO =
  /\b(desayunos?|requete feliz|popurri (?:de )?desayuno|box popurri(?! navide))\b/;

// Además de las formas del cadete, el envío a domicilio y su costo.
const OFRECE_ENVIO = [
  ...OFRECE_EL_CADETE,
  /\bcosto del envio\b/,
  /\b(?:cuanto sale|monto del|precio del) (?:el )?envio\b/,
  /\bcuanto sale llegar\b/,
  /\benvio (?:a|hasta|para) (?:tu|la|esa|su) (?:zona|direccion|domicilio|casa)\b/,
  /\b(?:con|el|hacemos|tiene|tienen) envios? a domicilio\b/,
  /\ba domicilio\b/,
  /\bconfirmamos el envio\b/,
  /\benvio\b[^.!?]{0,25}\bdepende de (?:la|tu) zona\b/,
  /\bcuando me (?:des|pases) la direccion\b/,
  /\bhacemos envios?\b/,
  /\bcon envio\b/,
  /\benvio (?:a|hasta) [a-z]+(?: [a-z]+)* \d+/,
  /\bte l[oa]s? (?:llevamos|mandamos|enviamos|llevemos)\b/,
  /\bl[oa]s? llevaria\b/,
];

const NO_OFRECE = [
  ...NO_ES_UNA_OFERTA,
  /\bno (?:tiene|tienen|hay) envio/,
  /\bsin envio\b/,
  /\bno (?:lo|la|los|las) (?:podemos )?(?:enviar|llevar|mandar)\b/,
  /\bno (?:podemos|se puede) (?:enviar|llevar|mandar)/,
  /\bsin cadete/,
  /\bno tenemos (?:envio|cadeteria)/,
  /\bse retiran? (?:solo )?(?:en el local|aca|por el local)\b/,
];

// Se corta en el texto original (plano() aplasta los saltos de línea). El bot
// muchas veces cierra la oración con un emoji y sin punto.
const CORTE =
  /(?<=[.!?\n]|\$[\d.]*\d|\p{Extended_Pictographic}\uFE0F?[\u{1F3FB}-\u{1F3FF}]?)\s+(?=[A-ZÁÉÍÓÚÑ¿¡])|\n+/u;
const partir = (t: string): string[] =>
  t.split(CORTE).map((s) => s.trim()).filter(Boolean);

/**
 * ¿El mensaje ofrece llevar algo navideño con nuestro cadete?
 *
 * `contexto` son los últimos mensajes de la charla (y lo que hay en el pedido):
 * muchas veces el mensaje que ofrece el envío no vuelve a nombrar el producto.
 * Devuelve la oración que lo dispara, o `null`.
 */
export function ofreceEnvioDeNavidad(texto: string, contexto = ''): string | null {
  const t = plano(texto);
  const ctx = plano(contexto);
  const mensajeConDesayuno = DESAYUNO.test(t);
  const mensajeConNavidad = NAVIDENO.test(t);
  // Solo navidad: en el mensaje, o (si el mensaje no nombra nada) en la charla.
  const soloNavidad =
    (mensajeConNavidad && !mensajeConDesayuno) ||
    (!mensajeConNavidad && !mensajeConDesayuno && NAVIDENO.test(ctx) && !DESAYUNO.test(ctx));
  for (const original of partir(texto)) {
    const o = plano(original);
    if (NO_OFRECE.some((re) => re.test(o))) continue;
    const cadete = OFRECE_EL_CADETE.some((re) => re.test(o));
    if (!cadete && !OFRECE_ENVIO.some((re) => re.test(o))) continue;
    // "Sí, hacemos envíos: mandá un Uber" habla del Uber, que está bien.
    if (!cadete && /\buber\b/.test(o)) continue;
    if (DESAYUNO.test(o) && !NAVIDENO.test(o)) continue;
    // Si el mensaje habla de un desayuno Y de lo navideño, solo frena el cadete
    // dicho con todas las letras en la oración de lo navideño.
    if (mensajeConDesayuno && mensajeConNavidad) {
      if (cadete && NAVIDENO.test(o) && !DESAYUNO.test(o)) return original;
      continue;
    }
    if (NAVIDENO.test(o) || soloNavidad) return original;
  }
  return null;
}

/**
 * Si el bot insiste, se sacan las oraciones que ofrecen el envío y se agrega la
 * respuesta del local. Mejor un mensaje con una oración menos que una promesa
 * que el local no puede cumplir.
 */
export function sacarEnvioDeNavidad(texto: string, contexto = ''): string {
  const quedan = partir(texto).filter((p) => !ofreceEnvioDeNavidad(p, `${texto}\n${contexto}`));
  const base = quedan.join(' ').trim();
  return base ? `${base}\n\n${RESPUESTA_NAVIDAD_SIN_CADETE}` : RESPUESTA_NAVIDAD_SIN_CADETE;
}

/*
  DOS ERRORES MÁS DE LA MISMA CHARLA (Luciano Ovejero, 22/12), que no son solo
  de Navidad.

  1. "Sí, hacemos envíos a Tucumán 🙌🏼 El costo depende de la zona", antes de
     saber qué quería. Nuestro cadete es solo para desayunos y box de regalo;
     para todo lo demás, el cliente manda un Uber o retira. Decir "hacemos
     envíos" a secas le hace creer que se lo llevamos.

  2. El pedido quedó cargado como "uber-cliente" y el bot le escribió
     "confirmamos el envío y te avisamos cuánto sale llegar a tu zona". El
     mensaje contradecía su propio pedido: el cliente esperó un cadete que no
     iba a salir.
*/

/** Lo que se agrega cuando hay que sacar una promesa de envío que no es nuestra. */
export const RESPUESTA_SIN_ENVIO_PROPIO =
  'Con nuestro cadete llevamos solo desayunos y box de regalo. Para lo demás podés mandar un ' +
  'Uber a retirarlo o pasar por el local (Marcos Paz 473) 🫶🏼';

const HABLA_DE_NUESTRO_ENVIO = [
  ...OFRECE_EL_CADETE,
  /\bcosto del envio\b/,
  /\b(?:cuanto sale|monto del|precio del) (?:el )?envio\b/,
  /\bcuanto sale llegar\b/,
  /\bconfirmamos el envio\b/,
  /\benvio\b[^.!?]{0,25}\bdepende de (?:la|tu) zona\b/,
  /\bcon envio\b/,
  /\bte l[oa]s? (?:llevamos|mandamos|enviamos|llevemos)\b/,
  /\ba domicilio\b/,
];

/**
 * El pedido de esta charla NO va con nuestro cadete (retira o manda un Uber) y
 * el mensaje igual habla de nuestro envío. Devuelve la oración, o `null`.
 */
export function contradiceLaModalidad(
  texto: string,
  modalidades: Array<string | null | undefined>,
): string | null {
  const modos = modalidades.filter(Boolean) as string[];
  if (!modos.length || modos.includes('cadete-miska')) return null;
  for (const original of partir(texto)) {
    const o = plano(original);
    if (NO_OFRECE.some((re) => re.test(o))) continue;
    if (/\buber\b/.test(o)) continue;
    if (HABLA_DE_NUESTRO_ENVIO.some((re) => re.test(o))) return original;
  }
  return null;
}

/**
 * "Hacemos envíos" a secas, sin decir que el cadete es para desayunos y box ni
 * nombrar el Uber, cuando la charla todavía no es de un desayuno.
 */
export function ofreceEnvioSinAclarar(texto: string, contexto = ''): string | null {
  const t = plano(texto);
  if (DESAYUNO.test(t) || /\bbox\b|\buber\b|\bdepende de (?:que|lo que)\b/.test(t)) return null;
  if (DESAYUNO.test(plano(contexto)) || /\bbox de regalo\b/.test(plano(contexto))) return null;
  for (const original of partir(texto)) {
    const o = plano(original);
    if (NO_OFRECE.some((re) => re.test(o))) continue;
    // Solo el "sí, hacemos envíos" de respuesta: "también hacemos envíos en esa
    // franja" (horarios) y "solo hacemos envíos dentro de Tucumán" están bien.
    if (/\bsi,? hacemos envios?\b/.test(o)) return original;
  }
  return null;
}

/** Saca las oraciones que prometen nuestro envío y agrega la aclaración. */
export function sacarEnvioPropio(texto: string, malas: (oracion: string) => boolean): string {
  const quedan = partir(texto).filter((p) => !malas(p));
  const base = quedan.join(' ').trim();
  return base ? `${base}\n\n${RESPUESTA_SIN_ENVIO_PROPIO}` : RESPUESTA_SIN_ENVIO_PROPIO;
}
