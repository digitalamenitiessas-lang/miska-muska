/*
  LA PLATA VA A LA CUENTA QUE CORRESPONDE.

  Miska cobra en dos cuentas distintas: una para los pedidos de pastelería y
  otra para las inscripciones a cursos, que es de otra persona. El prompt trae
  las dos con la regla escrita —"una inscripción se cobra SIEMPRE en la de
  cursos, un pedido SIEMPRE en la de pedidos"— y aun así el 7 de octubre a las
  19:18, vendiendo un box del Día de la Madre:

    "Para el Box "te amo má" de $35.000 🫶🏼
     Transfieren al alias miskamuskacursos a nombre de Marcela Urrea Bianchini"

  En esa charla no se nombró un curso ni una vez. Dos minutos después la
  clienta mandó el comprobante: $35.000 a la cuenta equivocada.

  POR QUÉ ES GUARDA Y NO PROSA. El alias es una cadena fija y la pregunta
  "¿esto es un curso?" tiene una respuesta, no una interpretación. Es el mismo
  caso que la suma de los totales: hay UN resultado y se puede calcular acá sin
  preguntarle a nadie. Pedírselo al modelo ya se intentó —está en el prompt— y
  falló.

  SE CORRIGE, NO SE AVISA, y se corrige el alias Y EL TITULAR juntos. Dejar el
  alias bueno con el nombre de la otra persona es peor que el error original:
  la clienta ve que no coinciden, desconfía y pregunta.

  SOLO EN UNA DIRECCIÓN. Se arregla el alias de cursos usado donde no hay
  ningún curso. Al revés —el de pedidos en una inscripción— también sería un
  error, pero para cambiarlo haría falta estar seguro de que es una
  inscripción, y equivocarse ahí mandaría a la cuenta de otra persona una
  venta de pastelería. Mientras no haya un caso real medido, esa mitad no se
  toca: ante la duda, la plata va a la cuenta principal.
*/

/** Las dos cuentas, como vienen de los ajustes. */
export interface Cuentas {
  aliasPedidos: string;
  titularPedidos: string;
  aliasCursos: string;
  titularCursos: string;
}

/*
  Qué cuenta como "acá se habla de un curso". Va amplio a propósito: el costo
  de equivocarse hacia este lado es no corregir un alias —que es el
  comportamiento de hoy—, y hacia el otro es desviar una inscripción real.
*/
const HABLA_DE_CURSOS =
  /\b(curso|cursos|taller|talleres|clase|clases|inscrip|inscribir|cupo|cupos|alumn)/i;

/** ¿En este texto hay alguna señal de que se esté hablando de un curso? */
export function hablaDeCursos(texto: string): boolean {
  return HABLA_DE_CURSOS.test(texto);
}

export interface AliasCorregido {
  /** El alias que se mandaba. */
  mandaba: string;
  /** El que corresponde. */
  corresponde: string;
}

/**
 * Corrige el alias si el mensaje manda al de cursos sin que haya ningún curso.
 *
 * Devuelve el texto igual y `corregido: null` cuando no hay nada que tocar,
 * que es la enorme mayoría de los mensajes.
 */
export function corregirElAlias(
  texto: string,
  cuentas: Cuentas,
  contexto: string,
): { texto: string; corregido: AliasCorregido | null } {
  const cursos = cuentas.aliasCursos?.trim();
  const pedidos = cuentas.aliasPedidos?.trim();
  /*
    Sin las dos cuentas cargadas no hay nada que decidir. Y si son la misma
    —pasa cuando el de cursos quedó vacío y cae al de pedidos— tampoco.
  */
  if (!cursos || !pedidos || cursos.toLowerCase() === pedidos.toLowerCase()) {
    return { texto, corregido: null };
  }

  const loNombra = new RegExp(cursos.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (!loNombra.test(texto)) return { texto, corregido: null };

  // Si en algún lado se habla de un curso, el alias de cursos está bien puesto.
  if (hablaDeCursos(texto) || hablaDeCursos(contexto)) {
    return { texto, corregido: null };
  }

  let salida = texto.replace(new RegExp(loNombra.source, 'gi'), pedidos);

  /*
    El titular va en el mismo viaje. Si solo se cambiara el alias, el mensaje
    diría "miskapedidos a nombre de Marcela Urrea Bianchini", que es un dato
    falso y encima el que la clienta va a mirar cuando abra el homebanking.
  */
  const titularCursos = cuentas.titularCursos?.trim();
  if (titularCursos && cuentas.titularPedidos?.trim()) {
    salida = salida.replace(
      new RegExp(titularCursos.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
      cuentas.titularPedidos.trim(),
    );
  }

  return { texto: salida, corregido: { mandaba: cursos, corresponde: pedidos } };
}

/*
  EL BOT PIDIENDO EL ALIAS EN VEZ DE DARLO.

  El 13 de octubre: "Se retira el sábado 17, sí! Pero el horario exacto te lo
  paso cuando llegue el comprobante ✨ Dale, entonces pasame el alias para que
  transfieras!". "Pasame el alias" lo dice la clienta, no nosotros.

  Y el daño no es sonar raro: el bot NUNCA le pasó el alias. Esa venta se cerró
  porque ella lo tenía de un mensaje anterior; sin eso se quedaba esperando a
  que le mandáramos algo que, en la cabeza del bot, tenía que mandar ella.

  Medido sobre 2.735 mensajes que nombran el alias en 30 días: 6 veces. Dos son
  del mismo día, las dos en charlas de box, y aparecen pegadas a "te confirmo
  el horario cuando llegue el comprobante" — la frase diferida parece arrastrar
  al bot al otro lado del mostrador.

  SE ARREGLA LA FRASE Y SE AGREGA EL ALIAS. Solo dar vuelta "pasame" por "te
  paso" deja un mensaje bien escrito que igual no trae el dato, y la clienta
  tiene que pedirlo otra vez. El alias va como bloque aparte al final y no
  dentro de la frase: metido en el medio rompe el castellano —"te paso el alias
  miskapedidos y la titular para que hagas la transferencia"— y un mensaje mal
  escrito es peor que uno con una vuelta de más.

  NO SE TOCA SI EL MENSAJE YA TRAE EL ALIAS. "Una vez que me lo pasas, te doy
  el alias" y "me pasás por transferencia al alias miskapedidos" están bien
  dichas, y las dos entraban como error hasta que se exigió que la palabra
  "alias" fuera el objeto directo de "pasame".
*/
const PIDE_EL_ALIAS =
  /\b(pasa(?:me|nos)|mand[áa]?(?:me|nos)|me pas[áa]s|nos pas[áa]s|envia(?:me|nos))\s+(el\s+)?alias\b/gi;

/** ¿El mensaje ya trae un alias escrito? Entonces lo está dando. */
const TRAE_UN_ALIAS = (texto: string, c: Cuentas): boolean =>
  [c.aliasPedidos, c.aliasCursos]
    .filter((a) => a?.trim())
    .some((a) => new RegExp(a.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(texto));

export function corregirElAliasAlReves(
  texto: string,
  cuentas: Cuentas,
  contexto = '',
): { texto: string; corregido: boolean } {
  PIDE_EL_ALIAS.lastIndex = 0;
  if (!PIDE_EL_ALIAS.test(texto)) return { texto, corregido: false };
  if (TRAE_UN_ALIAS(texto, cuentas)) return { texto, corregido: false };

  const deCursos = hablaDeCursos(texto) || hablaDeCursos(contexto);
  const alias = deCursos ? cuentas.aliasCursos : cuentas.aliasPedidos;
  const titular = deCursos ? cuentas.titularCursos : cuentas.titularPedidos;
  if (!alias?.trim()) return { texto, corregido: false };

  const derecho = texto.replace(PIDE_EL_ALIAS, (m) =>
    m[0] === m[0].toUpperCase() ? 'Te paso el alias' : 'te paso el alias',
  );

  const bloque = titular?.trim()
    ? `\n\nAlias: ${alias.trim()}\nA nombre de: ${titular.trim()}`
    : `\n\nAlias: ${alias.trim()}`;

  return { texto: `${derecho.trimEnd()}${bloque}`, corregido: true };
}

/*
  UN ALIAS QUE NO EXISTE (22/12).

  "Para confirmarlo te paso el alias: miskamuska / Titular: Mathias Exequiel
  Lovey". El alias de pedidos es miskapedidos; "miskamuska" no es nuestro y la
  clienta transfirió a una cuenta de otra persona. Cuando avisó "me sale a
  nombre de otra persona", el bot le dijo que era normal.

  El alias es un dato fijo: cualquier palabra pegada que empiece con "miska" y
  no sea una de las dos cuentas es un alias inventado (las direcciones web
  —miskamuska.com.ar, @miskamuska— no cuentan). También lo que va justo después
  de "alias:". Se reemplaza por el que corresponde, con su titular.
*/
const PALABRA_MISKA = /(?<![\w./@-])miska[a-z0-9][a-z0-9._-]*(?![\w@-]|\.[a-z])/gi;
const DESPUES_DE_ALIAS = /\balias(?:\s+es)?\s*:\s*\n?\s*([a-z0-9][a-z0-9._-]{3,})/gi;

export function corregirAliasInventado(
  texto: string,
  cuentas: Cuentas,
  contexto = '',
): { texto: string; inventado: string | null } {
  const validos = [cuentas.aliasPedidos, cuentas.aliasCursos]
    .map((a) => a?.trim().toLowerCase())
    .filter(Boolean) as string[];
  if (!cuentas.aliasPedidos?.trim()) return { texto, inventado: null };
  const deCursos = hablaDeCursos(texto) || hablaDeCursos(contexto);
  const bueno = (deCursos && cuentas.aliasCursos?.trim()) || cuentas.aliasPedidos.trim();
  const titularBueno = (deCursos && cuentas.titularCursos?.trim()) || cuentas.titularPedidos?.trim();
  let inventado: string | null = null;
  const cambiar = (tok: string): string => {
    const limpio = tok.replace(/[._-]+$/, '');
    if (/^(alias|cvu|cbu|titular|nombre|transferencia)$/i.test(limpio)) return tok;
    if (/\.(com|ar|net|org)\b/i.test(limpio)) return tok; // una dirección web
    if (validos.includes(limpio.toLowerCase())) return tok;
    inventado ??= limpio;
    return bueno + tok.slice(limpio.length);
  };
  let salida = texto.replace(PALABRA_MISKA, (m) => cambiar(m));
  salida = salida.replace(DESPUES_DE_ALIAS, (todo, tok: string) =>
    todo.slice(0, todo.length - tok.length) + cambiar(tok),
  );
  if (!inventado) return { texto, inventado: null };
  // El titular que vaya con el alias bueno.
  if (titularBueno) {
    const otro = deCursos ? cuentas.titularPedidos?.trim() : cuentas.titularCursos?.trim();
    if (otro) salida = salida.replace(new RegExp(otro.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), titularBueno);
  }
  return { texto: salida, inventado };
}

/*
  "ME SALE A NOMBRE DE OTRA PERSONA". Eso no se contesta con "es normal": el bot
  no ve qué nombre le aparece. Se le repite el alias y el titular correctos, se
  le pide que no transfiera si no coincide, y se avisa al local.
*/
const NOMBRE_NO_COINCIDE =
  /\b(a nombre de otr[ao]|otro nombre|otra persona|otro titular|nombre distinto|distinto nombre|nombre diferente|diferente nombre|no (?:me )?coincide|no es el mismo nombre|me sale (?:a nombre de )?(?:otr|un tal))/i;

export function diceQueElTitularNoCoincide(textoDelCliente: string): boolean {
  return NOMBRE_NO_COINCIDE.test(textoDelCliente);
}

export function respuestaTitularNoCoincide(cuentas: Cuentas, contexto = ''): string {
  const deCursos = hablaDeCursos(contexto);
  const alias = (deCursos && cuentas.aliasCursos?.trim()) || cuentas.aliasPedidos.trim();
  const titular = (deCursos && cuentas.titularCursos?.trim()) || cuentas.titularPedidos?.trim();
  return (
    `El alias correcto es ${alias}` +
    (titular ? ` y te tiene que salir a nombre de ${titular}` : '') +
    '. Si te sale otro nombre, no transfieras todavía: ya lo chequea una persona del local y te escribe 🙏'
  );
}
