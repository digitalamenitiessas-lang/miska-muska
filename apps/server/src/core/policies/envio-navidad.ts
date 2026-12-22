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
