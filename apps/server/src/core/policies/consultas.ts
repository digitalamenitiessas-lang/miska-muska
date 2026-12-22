/*
  NO SE DICE "SIGO ESPERANDO" SI NO HAY NADA ESPERANDO.

  Pasó un viernes a las nueve de la noche. La clienta quería una torta para ese
  momento, el bot escaló a cocina, y una empleada entró y contestó:

    21:10  PERSONA  "Perdón!! No llegamos porqe en 20 cerramos 🥺"
    21:19  bot      "Estoy en contacto con cocina, dame un momentito más 🙈"
    21:19  bot      "Todavía estoy chequeando! Dame un minuto más que ya tengo respuesta"
    21:19  PERSONA  "Perdón son las respuestas automáticas. No llegamos amor 🥺"

  La empleada tuvo que salir a pedir disculpas por el bot delante de la clienta.

  El mensaje de una persona CIERRA la consulta —eso ya funciona, lo hace
  `sendAsOperator`—, así que a las 21:19 no había ninguna consulta abierta. El
  bot no estaba esperando nada: lo decía porque en el historial venía diciéndolo.

  Y ahí está lo que la hace una guarda y no una línea de prosa: "¿hay una
  consulta abierta?" no es una opinión, es una fila en la base. Si no la hay, el
  mensaje es falso, y punto. Ya existe la regla escrita —"cuando una persona del
  local dice algo, no se lo discute"— y no alcanzó.

  Medido sobre diez días: el bot dijo que seguía esperando después de que una
  persona ya había hablado unas 4 veces por día.
*/

/** Sin tildes y con los espacios planchados, que es como se compara. */
function plano(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/*
  Las formas de decir "seguí esperando". Todas salieron de mensajes reales.

  Quedan afuera los "dejame que lo chequeo" en presente, que son el ARRANQUE de
  una consulta y están bien: el problema no es empezar a consultar, es seguir
  diciendo que se consulta cuando ya contestaron.
*/
const SIGUE_ESPERANDO = [
  /\b(sigo|todavia|aun)\b[^.!?]{0,45}\b(esperando|chequeando|consultando|viendo|sin respuesta)\b/,
  /\bestoy (esperando|en contacto con)\b/,
  /\bestoy (chequeando|consultando|viendo)\b[^.!?]{0,30}\b(todavia|aun|con cocina|con el local)\b/,
  /\bdame (un|unos) (momentito|minutito|segundito|segundos|minutos) mas\b/,
  /\bya (casi )?tengo (la )?respuesta\b/,
];

/**
 * ¿Este mensaje dice que sigue esperando una respuesta?
 *
 * Solo tiene sentido preguntárselo junto con si hay una consulta abierta de
 * verdad: la frase por sí sola es correcta mientras la consulta exista.
 */
export function diceQueSigueEsperando(texto: string): boolean {
  const t = plano(texto);
  /*
    "Estoy esperando que me pases tu apellido" espera al CLIENTE, no a la
    cocina, y está bien dicho. El 17/12 esta guarda lo cambió por "dejame que
    lo confirme con el local", que no tenía nada que ver.
  */
  if (/\besperando (que me (pases|mandes|digas|confirmes|cuentes|envies|elijas)|tu |el comprobante|la captura)/.test(t)) {
    return false;
  }
  return SIGUE_ESPERANDO.some((re) => re.test(t));
}

/**
 * ¿Es una nota del bot para sí mismo, hablando del cliente en tercera persona?
 *
 * El 17/12 salieron cinco, todas reales:
 *   "Entendido, estoy esperando que el cliente me conteste 🫶🏼"
 *   "Entendido 😊 Estoy esperando que el cliente me cuente qué le gustaría pedir…"
 *   "Perfecto, estoy esperando que Normy me diga cuál de los box le interesa 🎄"
 *   "Asesorá, estoy esperando que Aguirre pase la dirección completa…"
 * La guarda de "sigue esperando" las cambiaba por "dejame que lo confirme con
 * el local" y marcaba la charla, así que al cliente le llegaba una disculpa sin
 * sentido. Se reconocen por hablar de "el cliente" o por esperar que alguien
 * con nombre haga algo; al cliente de verdad se le habla de vos.
 */
export function esNotaParaSiMismo(texto: string): boolean {
  const t = plano(texto);
  /*
    "el cliente" solo no alcanza: "un Uber Moto que el cliente pide desde su
    app" es una explicación para el cliente, y está bien. Lo que delata la
    nota es que ESPERA al cliente: "espero la respuesta del cliente".
  */
  if (
    /\b(el|la|al|del) client[ea]s?\b/.test(t) &&
    /\b(espero|esperando|esperamos|atento|aguardo|aguardando)\b/.test(t)
  ) {
    return true;
  }
  /*
    Más formas, de la revisión del 16 al 18/12: "Entendido, espero la respuesta
    de Analia con los datos", "Espero el próximo mensaje de Guadalupe",
    "Estoy listo para continuar", "Querés que atienda un cliente? Pasame el
    mensaje que mandó". Hablan de la clienta en tercera persona, o le hablan
    al local.
  */
  const deAlguien = t.match(
    /\b(?:espero|esperando|aguardo) (?:la |el |tu )?(?:respuesta|proximo mensaje|confirmacion|mensaje|datos) de ([a-z]+)/,
  );
  if (deAlguien && !['vos', 'usted', 'ustedes', 'tu', 'su'].includes(deAlguien[1])) return true;
  if (/\bestoy list[oa] para (continuar|seguir)\b/.test(t)) return true;
  if (/\b(queres|quieres) que (atienda|le responda|le conteste|responda)\b.*\bclient/.test(t)) {
    return true;
  }
  if (/\bpasame el mensaje que (mando|te mando|escribio|mandaron)\b/.test(t)) return true;
  // "Entendido. Espero a que Isabella me pase los datos" (22/12): también "espero a que".
  const m = t.match(/\b(?:esperando|espero|aguardo) (?:a )?que ([a-z]+) (?:me |nos |le )?(diga|pase|conteste|cuente|mande|confirme|elija|responda|escriba)\b/);
  return Boolean(m && !['me', 'te', 'nos', 'vos', 'usted', 'lo', 'la', 'le'].includes(m[1]));
}

/**
 * Lo que se manda en su lugar.
 *
 * No repite la espera —que es lo que estaba mal— y tampoco inventa una
 * respuesta que el bot no tiene. Escala, así que mientras lo dice es verdad.
 */
export const RESPUESTA_SIN_CONSULTA =
  'Perdón, dejame que lo confirme bien con el local y te aviso 🙏🏻';
