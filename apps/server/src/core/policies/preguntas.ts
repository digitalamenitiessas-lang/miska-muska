/*
  A UNA PREGUNTA NO SE LA DEJA SIN RESPUESTA.

  `no_contestar` existe para las reacciones, los "gracias" y los cierres. El
  17/12 apareció usado para otra cosa: "ya lo retiro?" quedó sin respuesta
  porque el bot decidió que "el local ya coordinó todo", y en el ensayo de esa
  noche "Son por encargo los box" —el primer mensaje de una clienta— lo tomó
  por "una aclaración interna del equipo". Lo que entra por el chat lo escribe
  siempre un cliente, y si pregunta algo, algo hay que decirle.

  Por eso esto no mira el motivo que da el modelo: mira el mensaje. Una
  pregunta se reconoce por el signo o por cómo arranca.
*/

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Saludos y muletillas que van antes de la pregunta: "hola, buenas tardes, …". */
const SALUDO = /^((hola+|holis|buenas?|buen[oa]s? dia+s*|buenas tardes|buenas noches|che|disculpa|perdon)[\s!,.:]*)+/;

const ARRANCA_PREGUNTANDO =
  /^(son|hay|tienen|tenes|tendran|hacen|venden|cuanto|cuantos|cuantas|como|donde|que|cual|cuales|cuando|puedo|podria|podes|se puede|quisiera|queria|quiero saber|consulta|consulto|una consulta|me pasas|me podes|me dirias|ya (puedo|esta|lo|la|estan)|llegan|envian|mandan|aceptan|abren|cierran)\b/;

/** ¿El mensaje del cliente pregunta algo? */
export function pareceUnaPregunta(texto: string): boolean {
  if (texto.includes('?')) return true;
  return ARRANCA_PREGUNTANDO.test(plano(texto).replace(SALUDO, ''));
}
