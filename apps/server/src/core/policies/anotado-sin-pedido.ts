/*
  "QUEDÓ ANOTADO" SIN NADA ANOTADO: LA CHARLA SE MARCA.

  El caso que lo ordenó, el 16/12:

    11:10  CLIENTE  "La tarjeta la solicito por acá?"
    11:10  bot      "Sí, pasame la tarjeta acá así la anotamos en el pedido 🫶🏻"
    11:11  CLIENTE  (el texto de la tarjeta, con "pintar el corazón de rojo")
    11:11  bot      "Quedó anotada la dedicatoria con el corazón rojo y las
                     estrellitas amarillas ❤️✨"

  No había pedido: el cliente lo iba a hacer por Uber Eats. La dedicatoria
  quedó solo en el chat, el cliente se fue tranquilo y en el local nadie se
  enteró. El local lo dijo así: "no saltó alerta".

  Ya existía un control que veía la frase —"DIJO QUE QUEDÓ RESERVADO SIN
  COBRAR"— pero solo la anotaba en el log, y su detector es ancho a propósito
  ("te lo anoto a nombre de…?" cuenta), así que como alerta hubiera sonado
  todo el día. Este es angosto: solo la AFIRMACIÓN, en pasado, de que algo ya
  quedó anotado. Y solo cuando en la charla no hay ningún pedido vigente ni se
  cargó uno en el turno: si hay pedido, "quedó anotado" casi siempre es cierto.

  NO reescribe el mensaje ni saca al bot: enciende el cartel para que alguien
  mire qué prometió anotar. Medido sobre 30 días de mensajes reales: 11 avisos
  en 10 charlas, unos tres por semana, y la mayoría eran promesas sin
  respaldo ("ya está anotado por acá, en un ratito lo armamos", una torta
  "anotada" para el sábado sin pedido cargado).
*/

function plano(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ');
}

/*
  Solo pasado o resultado. "Te lo anoto a nombre de X?" y "me confirmás y ya lo
  anotamos" quedan afuera a propósito: son preguntas o futuro, y salen en casi
  todos los pedidos que se están armando.
*/
const AFIRMA_ANOTADO: RegExp[] = [
  /\b(quedo|queda|quedaron|quedan|ya esta|esta|estan) (todo )?anotad[oa]s?\b/,
  /\b(te |se )?(lo|la|los|las) anote\b/,
  /\b(lo|la|los|las) (deje|dejamos) anotad[oa]s?\b/,
];

/*
  Lo que se deja afuera, y por qué. Salió de pasar el detector por 30 días de
  mensajes reales, donde la primera versión marcaba 44:

  - El mensaje habla del PAGO (alias, transferencia, comprobante, captura,
    seña). Es el circuito normal de un pedido que se está cerrando: el pedido
    se carga cuando llega el comprobante, y ese tiene su propio aviso. Era la
    mitad de las falsas alarmas.
  - Búsquedas de personal: "tus datos quedan anotados para futuras
    búsquedas" es la respuesta de siempre a un CV, y es cierta.
  - Condición en la MISMA oración ("cuando hagas la transferencia… y ya queda
    anotada"), o la oración es una pregunta.
*/
const HABLA_DEL_PAGO = /\b(alias|transferi|transferencia|comprobante|captura|sena|miskapedidos)/;
const ES_BUSQUEDA_DE_PERSONAL =
  /\b(busquedas?|cv|curriculum|ser parte del equipo|sumarte|tus? trabajos?|tu solicitud)\b/;
const CONDICION = /\b(cuando|apenas|recien|una vez que|ni bien)\b/;

/** La frase que afirma que algo quedó anotado, o null si no la hay. */
export function afirmaQueQuedoAnotado(texto: string): string | null {
  const p = plano(texto);
  if (HABLA_DEL_PAGO.test(p) || ES_BUSQUEDA_DE_PERSONAL.test(p)) return null;
  // Oraciones con su signo final, que dice si es pregunta.
  const oraciones = p.match(/[^.!?\n]+[.!?\n]*/g) ?? [];
  for (const oracion of oraciones) {
    if (oracion.includes('?')) continue;
    if (!AFIRMA_ANOTADO.some((re) => re.test(oracion))) continue;
    if (CONDICION.test(oracion)) continue;
    return oracion.trim();
  }
  return null;
}

export function motivoDeAnotadoSinPedido(texto: string): string {
  const frase = texto.replace(/\s+/g, ' ').trim().slice(0, 140);
  return (
    '[anotado sin pedido] El bot le dijo que algo quedó anotado, pero en esta charla no hay ' +
    `ningún pedido cargado: "${frase}". Fijate qué hay que anotar y dónde.`
  );
}
