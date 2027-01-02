/**
 * El cerebro: un turno de conversación vía OpenRouter, con uso de herramientas.
 *
 * OpenRouter habla el dialecto de OpenAI (`/chat/completions`) para todos los
 * modelos que rutea, así que este archivo no depende de ningún SDK: es `fetch`
 * contra un endpoint. Cambiar de `anthropic/claude-sonnet-5` a `openai/gpt-...`
 * o a `google/gemini-...` es cambiar un string en el panel.
 *
 * Decisiones y por qué:
 *
 * - Bucle manual de herramientas. Necesito acumular métricas por turno (tokens,
 *   costo real, latencia) y recolectar los "efectos" de las herramientas
 *   (escaló, creó pedido) para que el pipeline los aplique después.
 *
 * - Los DOS mensajes de sistema van al principio, el estable primero. El estable
 *   (personalidad, forma y reglas, ~4900 tokens) lleva `cache_control` y se lee de caché
 *   en cada turno. El volátil (fecha, disponibilidad de hoy) va inmediatamente
 *   después: cambia siempre, así que invalida lo que venga detrás, pero no lo que
 *   está delante. Podría ganar algo más de caché poniéndolo al final de la
 *   conversación, pero eso depende de cómo cada proveedor traduzca un `system` a
 *   mitad del array, y acá se rutean 367 modelos distintos. La corrección vale
 *   más que ese ahorro marginal.
 *
 * - `reasoning.effort` en vez de apagar el razonamiento. Si un modelo no lo
 *   soporta, OpenRouter lo descarta; y si además lo rechaza, se desactiva solo.
 */

import { config } from '../../config.js';
import { log } from '../events/bus.js';
import { normalizeBubbles, suenaAEspana } from '../policies/writing.js';
import { malasPalabras, sacarMalasPalabras } from '../policies/groserias.js';
import { aclararQueVaConCookie, corregirPoteSolo, ofreceElPoteSolo } from '../policies/pote-con-cookie.js';
import { corregirTotal } from '../policies/totales.js';
import { corregirPreciosMal, preciosMalEnLista } from '../policies/precios.js';
import { preciosSueltosMal } from '../policies/precio-suelto.js';
import { corregirTortasDeHoy, estadoDeTortas, ofreceTortasDeHoy } from '../policies/tortas-de-hoy.js';
import { corregirPreciosDeGrupo, preciosDeGrupoMal } from '../policies/precios-por-grupo.js';
import { corregirPreciosDeTamano, preciosDeTamanoMal } from '../policies/precios-por-tamano.js';
import { niegaLoQueHay } from '../policies/niega-lo-que-hay.js';
import {
  DESDE_24_POPURRI,
  MANANA_POPURRI,
  conFranjaDelPopurri,
  conStockDelDia,
  esPopurriNavideno,
  hablaSoloDelPopurri,
  ofrecePopurriHoy,
  sacarPopurriHoy,
} from '../policies/popurri-manana.js';
import { niegaTamanoQueHay, ofreceApagados, sacarApagados } from '../policies/apagados.js';
import {
  conFechaDeHoy,
  corregirHorario23,
  esBoxDel23,
  hablaSoloDeBoxDesayuno,
  esEl23,
  horaFueraDeFranja,
  huboExcepcionDelLocal,
  insisteConOtroHorario,
  mensajeConHorarioMal23,
  sinFechaDeHoy,
} from '../policies/retiro-navidad.js';
import {
  diceQueNoHayCombos,
  fechaQueDijoLaClienta,
  listaDeBox,
  preguntaLaHora,
  sacarNoHayCombos,
  vaAPedirPorApp,
} from '../policies/lo-que-dijo-la-clienta.js';
import { corregirAntesDeTiempo, ofreceAntesDeTiempo } from '../policies/antes-de-tiempo.js';
import { corregirCadeteEnDomingo, ofreceCadeteEnDomingo } from '../policies/domingo-sin-cadete.js';
import { corregirMerendar, niegaMerendar } from '../policies/merendar.js';
import { aclararDulceDeLeche, ofreceConDulceDeLeche } from '../policies/sin-dulce-de-leche.js';
import {
  aclararDiasPanDulce,
  corregirDiaPanDulce,
  corregirPanDulceDeHoy,
  marcarPanDulceAgotado,
  corregirPreciosPanDulce,
  estadoPanDulce,
  panDulceCualquierDia,
  panDulceDeHoyMal,
  sacarCualquierOtraFecha,
} from '../policies/pan-dulce.js';
import {
  RETIRO_ANIO_NUEVO,
  fraseAnioNuevo,
  corregirAnioNuevo,
  eligioEl31,
  loQuiereParaAnioNuevo,
  niegaElPopurri,
  ofreceFechaPasada,
  retiroMalDeAnioNuevo,
  rigeAnioNuevo,
} from '../policies/anio-nuevo.js';
import { elComprobanteEntroRecien } from '../policies/cookies.js';
import { agotadosQueNombra, fraseDeAgotado, muestraLosDosPopurri, ponerAntesDeLaPregunta, popurriSinDefinir, preguntaPopurri, sugerirAlternativas, yaLoCompro } from '../policies/box-popurri.js';
import { corregirHoraEspecial, hablaDeBoxNavideno, horaFueraDelEspecial, horarioEspecial } from '../policies/horario-especial.js';
import { confundePopurri, corregirCambioEnBox, ofreceCambioEnBox, pideCambio } from '../policies/cambios-en-box.js';
import {
  cierraUnDiaAbierto,
  corregirCierraDeMas,
  corregirDiaCerrado,
  diaCorto,
  ofreceDiaCerrado,
  proximoDiaAbierto,
} from '../policies/dias-cerrados.js';
import {
  corregirHorarioDegustacion,
  hablaSoloDeDegustacion,
  mensajeConDegustacionMal,
} from '../policies/box-degustacion.js';
import {
  ofreceEnvioDeNavidad,
  RESPUESTA_NAVIDAD_SIN_CADETE,
  RESPUESTA_SIN_ENVIO_PROPIO,
  contradiceLaModalidad,
  ofreceEnvioSinAclarar,
  sacarEnvioPropio,
  sacarEnvioDeNavidad,
} from '../policies/envio-navidad.js';
import { pareceUnaPregunta } from '../policies/preguntas.js';
import { aliasDeCursos, faltaLaFruta, seAgoto, necesitaLasOcasionales, seEncargaConAnticipacion } from '../policies/rules.js';
import { corregirDatosDePago, datosDePagoMal } from '../policies/pagos.js';
import type { BotSettings, Product, QuickReply, StoredMessage } from '../types/domain.js';
import {
  buildDailyContext,
  buildStablePrompt,
  queDiaEsHoy,
  SPLIT_MARKER,
  type DailyContextInput,
} from './persona.js';
import { executeTool, TOOL_DEFINITIONS, type ToolContext } from './tools.js';
import {
  calendario,
  diceQueConsulta,
  corregirDiaDeLaSemana,
  diceQueSeArmaYa,
  fechaLegible,
  fechasMal,
  diceQueNoHayPedido,
  leHaceEncargarDeNuevo,
  preguntaPorSuPedido,
  hablaDeAlergia,
  preguntaElPrecio,
  tienePrecio,
} from '../policies/revisiones.js';
import { localMinutes, localToday } from '../store/db.js';
import {
  TEXTO_ENVIO_A_CONFIRMAR,
  cantidadDeBoxQueDijo,
  daPorHechoElEnvio,
  elLocalYaVioElEnvio,
  olvidaLosNavidenos,
  preciosSinTaccMal,
  repreguntaElDia,
  sinLosDeSinTacc,
} from '../policies/errores-del-31.js';
import { cadeteParaOtraCosa } from '../policies/cadete.js';
import { cierraElMediodia, corregirMediodia } from '../policies/carrito.js';
import { elLocalHabloDelEnvio } from '../policies/envios.js';
import {
  FALTA_EL_COMPROBANTE,
  corregirMananaCerrado,
  consultaLaTarta,
  dijoQueEsParaHoy,
  niegaLaTarta,
  ofreceMananaCerrado,
  ofreceTarjetaParaLoNavideno,
  pideDireccionParaSuUber,
  preguntaPorHoy,
  recibidoSinComprobante,
  tartaQueNoEstaCargada,
} from '../policies/errores-del-31-tarde.js';

const MAX_TOOL_ROUNDS = 6;
const MAX_TOKENS = 2048;
/** Un turno de chat no debería tardar más que esto ni en el peor caso. */
const REQUEST_TIMEOUT_MS = 90_000;

// ---------------------------------------------------------------------------
// Forma de la API (compatible con OpenAI)
// ---------------------------------------------------------------------------

interface TextPart {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | TextPart[] | null;
  name?: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface Choice {
  finish_reason: 'stop' | 'tool_calls' | 'length' | 'content_filter' | 'error' | null;
  native_finish_reason?: string;
  message: {
    role: 'assistant';
    content: string | null;
    tool_calls?: ToolCall[];
    refusal?: string | null;
    reasoning?: string | null;
  };
}

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  cost?: number;
  prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  completion_tokens_details?: { reasoning_tokens?: number };
}

interface Completion {
  id?: string;
  model?: string;
  choices?: Choice[];
  usage?: Usage;
  error?: { message?: string; code?: number | string; metadata?: unknown };
}

// ---------------------------------------------------------------------------

export interface BrainTurn {
  /** Burbujas de texto a enviar, ya separadas. */
  bubbles: string[];
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /**
   * Tokens que hubo que ESCRIBIR en el caché, que se pagan más caro que los
   * normales.
   *
   * El caché de Anthropic vence a los cinco minutos. Cada hueco de tráfico más
   * largo que eso obliga a reescribir el prefijo entero —hoy unos 45.000
   * tokens— en la vuelta siguiente. Sin medirlo no se puede saber si conviene
   * pedir el caché de una hora, que se escribe más caro pero muchas menos
   * veces.
   */
  cacheWriteTokens: number;
  /** Costo real en dólares que informa OpenRouter. */
  costUsd: number;
  /**
   * Cuántas veces se llamó al modelo en este turno.
   *
   * Cada vuelta reenvía el prompt entero, así que el costo es, en la práctica,
   * el tamaño del prefijo por este número. Hasta ahora se estimaba dividiendo
   * los tokens de entrada por lo que mide una vuelta, que alcanza para saber
   * dónde mirar pero no para decidir.
   */
  rounds: number;
  /** Modelo que efectivamente respondió (OpenRouter puede haber ruteado a otro). */
  model: string | null;
  toolCalls: Array<{ name: string; input: unknown; ok: boolean }>;
  /** Etiqueta para analítica: la última herramienta relevante, o 'chat'. */
  intent: string;
  refused: boolean;
  /**
   * El modelo decidió no decir nada, y está bien.
   *
   * Es distinto de un turno vacío. Un turno vacío es una falla: cuenta para la
   * racha y termina mandando la charla a atención humana. Esto es una decisión,
   * y no cuenta para nada.
   */
  callado: boolean;
  error?: string;
}

/** Se apaga solo si el modelo elegido rechaza el parámetro `reasoning`. */
let reasoningEnabled = true;

/** Solo los modelos de Anthropic aprovechan `cache_control` explícito. */
function supportsExplicitCaching(model: string): boolean {
  return model.startsWith('anthropic/');
}

/** Convierte el historial guardado en turnos de la API. */
/** Ver el porqué al final de `toApiMessages()`. */
const CIERRE_SIN_CLIENTE =
  '[nota del sistema] Lo último que hay en el chat lo escribió el local, no el cliente. ' +
  'Seguí vos la conversación desde acá.';

/** Exportada para `scripts/probar-cierre-del-chat.mts`. */
/** El día de un mensaje en Tucumán, como 'AAAA-MM-DD'. */
function diaDe(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Tucuman' });
}

/**
 * Cómo se anuncia un día en el historial: "hoy", "ayer", o la fecha.
 *
 * SIN ESTO EL MODELO LEE SU PROPIO "HOY" DE AYER. Pasó tal cual: el 6 a la
 * noche el bot le dijo a una clienta "el Box de Cookies Edición Limitada HOY no
 * nos queda". Al otro día el local lo prendió a las 11:46, ella volvió a
 * preguntar a las 18:05, y el bot contestó "ese hoy no nos queda" — leyendo su
 * mensaje del día anterior, que en el historial venía sin ninguna fecha. Una
 * persona del local lo tuvo que corregir: "perdón, acaban de salir".
 *
 * Le pasó solo a ella. A las otras seis clientas que preguntaron ese mismo día
 * el bot les dijo bien que sí había: la lista del día estaba perfecta. Lo que
 * fallaba era que no podía distinguir su memoria de la realidad de hoy.
 */
function rotuloDeDia(dia: string, hoy: string): string {
  if (dia === hoy) return 'hoy';
  const ayer = new Date(`${hoy}T12:00:00Z`);
  ayer.setUTCDate(ayer.getUTCDate() - 1);
  if (dia === ayer.toISOString().slice(0, 10)) return 'ayer';
  const [a, m, d] = dia.split('-');
  return `el ${Number(d)}/${Number(m)}/${a}`;
}

/** Lo que la clienta marcó al responder: "este quiero" sobre una foto no dice nada sin la foto. */
export function rotuloDeCita(m: Pick<StoredMessage, 'direction' | 'payload'>): string {
  if (m.direction !== 'in') return '';
  const cita = (m.payload as { cita?: { de?: string; texto?: string } } | null)?.cita;
  if (!cita?.texto) return '';
  return `[responde marcando ${cita.de === 'clienta' ? 'su propio mensaje' : 'este mensaje nuestro'}: "${cita.texto}"] `;
}

export function toApiMessages(history: StoredMessage[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Tucuman' });
  let diaAnterior: string | null = null;
  for (const m of history) {
    if (m.author === 'system' || m.contentKind === 'typing') continue;
    const role = m.direction === 'in' ? 'user' : 'assistant';
    const text = m.text.trim();
    if (!text) continue;
    /*
      El marcador de día va PEGADO al primer mensaje de cada día, y no como un
      mensaje aparte, por dos razones: un mensaje suelto rompería la alternancia
      de roles que algunos proveedores exigen, y además se fusionaría con el
      texto de al lado igual que se fusionan los turnos consecutivos.
    */
    const dia = diaDe(m.createdAt);
    const marca = dia !== diaAnterior ? `[${rotuloDeDia(dia, hoy)}]\n` : '';
    diaAnterior = dia;
    const prefix =
      marca +
      (m.direction === 'out' && m.author === 'human' ? '[operador del local] ' : '') +
      rotuloDeCita(m);
    const last = messages.at(-1);
    if (last?.role === role && typeof last.content === 'string') {
      // Unir turnos consecutivos del mismo rol deja el historial más limpio y
      // ahorra tokens. Algunos proveedores además rechazan roles repetidos.
      last.content = `${last.content}\n${prefix}${text}`;
    } else {
      messages.push({ role, content: `${prefix}${text}` });
    }
  }
  while (messages.length && messages[0].role !== 'user') messages.shift();
  /*
    La charla tiene que TERMINAR con un mensaje del cliente, y no siempre pasa:
    cuando el local contesta una consulta, la respuesta viaja en el contexto del
    sistema y no en el chat, así que el historial termina en el "dejame
    consultarlo" del bot. Lo mismo con cualquier turno forzado.

    Dejarlo así rompe de dos maneras distintas. OpenRouter rutea el modelo entre
    Anthropic, Google Vertex y Azure: los dos últimos devuelven 400 ("does not
    support assistant message prefill"), y era el ~11 % de los turnos que se
    caían todos los días sin explicación. Anthropic no falla, pero hace algo
    peor en silencio: toma ese último mensaje como prefill y CONTINÚA la frase
    del bot en vez de escribir una nueva.

    La nota cierra la lista con un turno del usuario y de paso le dice al modelo
    qué está mirando. El corchete es la misma convención que `[operador del
    local]` de acá arriba.
  */
  if (messages.at(-1)?.role === 'assistant') {
    messages.push({ role: 'user', content: CIERRE_SIN_CLIENTE });
  }
  return messages;
}

function splitBubbles(text: string): string[] {
  return text
    .split(SPLIT_MARKER)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 3);
}

/** Los modelos a veces devuelven JSON inválido en los argumentos. */
function parseArguments(raw: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (!raw?.trim()) return { ok: true, value: {} };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, value: parsed as Record<string, unknown> };
    }
    return { ok: false, error: 'Los argumentos no son un objeto JSON.' };
  } catch (err) {
    return { ok: false, error: `Argumentos con JSON inválido: ${(err as Error).message}` };
  }
}

export interface RunTurnInput {
  settings: BotSettings;
  history: StoredMessage[];
  dailyContext: DailyContextInput;
  toolContext: ToolContext;
}

export async function runTurn(input: RunTurnInput): Promise<BrainTurn> {
  const started = Date.now();
  const turn: BrainTurn = {
    bubbles: [],
    callado: false,
    latencyMs: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0,
    rounds: 0,
    model: null,
    toolCalls: [],
    intent: 'chat',
    refused: false,
  };

  const { settings, history, toolContext } = input;
  // El 23/12 el Popurrí Navideño no tiene stock (Agus): ver policies/popurri-manana.ts.
  const dailyContext = { ...input.dailyContext, products: conStockDelDia(input.dailyContext.products) };
  toolContext.excepcionHorario23 = huboExcepcionDelLocal(history);
  // La fecha que la clienta escribió con día y mes: el pedido no sale con otra sin avisar.
  toolContext.fechaQueDijo = fechaQueDijoLaClienta(history, localToday());
  // "Es para hoy" y el modelo cargaba sin fecha: rebotaba y se lo volvía a preguntar (31/12).
  toolContext.diaQueDijo = dijoQueEsParaHoy(history)
    ? localToday()
    : (toolContext.fechaQueDijo?.fecha ?? null);
  // Cuántos box dijo que quería (31/12): el pedido no sale por uno sin avisar.
  toolContext.cantidadQueDijo = cantidadDeBoxQueDijo(history);
  toolContext.envioConfirmado = elLocalYaVioElEnvio(history, settings.transferAlias);
  const preguntaCualPopurri = popurriSinDefinir(history, localToday())
    ? preguntaPopurri(dailyContext.products)
    : null;
  toolContext.popurriSinDefinir = preguntaCualPopurri !== null;
  toolContext.paraAnioNuevo =
    rigeAnioNuevo(localToday()) &&
    localToday() <= RETIRO_ANIO_NUEVO &&
    loQuiereParaAnioNuevo(history) &&
    !eligioEl31(history);
  const model = settings.model || config.openrouter.model;

  if (config.dryRun || !config.openrouter.apiKey) {
    turn.bubbles = [
      'Estoy en modo prueba (sin OPENROUTER_API_KEY), así que no puedo pensar la respuesta ' +
        'todavía. Configurá la clave y volvé a escribirme 🙌🏼',
    ];
    turn.latencyMs = Date.now() - started;
    turn.intent = 'dry-run';
    return turn;
  }

  const conversation = toApiMessages(history);
  if (!conversation.length) {
    turn.error = 'No hay historial para responder.';
    return turn;
  }

  /*
    El catalogo entra en el bloque CACHEADO, no en el contexto del dia.

    Se construye solo con nombre, precio y categoria: nada que cambie durante
    el dia. Que hay hoy y que no lo sigue diciendo el contexto del dia, que va
    fresco porque tiene que estar al minuto.
  */
  const stable: TextPart = {
    type: 'text',
    /*
      Las reglas ocasionales —cursos, reservas, modificaciones, audios— solo si
      esta charla las toca. Son 12.385 caracteres que el 81% de los turnos no
      usa nunca, y el modelo chico obedece peor cuanto más reglamento carga.

      Se mira el historial ENTERO y no el último mensaje: una vez que entran,
      se quedan. Si entraran y salieran en el medio de una charla, el prefijo
      cacheado cambiaría a cada rato y se pagaría el prompt completo de nuevo
      en cada vuelta.
    */
    text: buildStablePrompt(
      settings,
      dailyContext.products,
      dailyContext.quickReplies,
      necesitaLasOcasionales(history),
    ),
  };
  if (supportsExplicitCaching(model)) stable.cache_control = { type: 'ephemeral' };

  const messages: ChatMessage[] = [
    { role: 'system', content: [stable] },
    { role: 'system', content: buildDailyContext(dailyContext) },
    ...conversation,
  ];

  /** El mensaje con un precio mal se rehace una sola vez; ver más abajo. */
  let precioRehecho = false;
  let apagadoRehecho = false;
    let tortasHoyRehecho = false;
  let horario23Rehecho = false;
  let degustacionRehecho = false;
  let acordadoRehecho = false;
  let popurriHoyRehecho = false;
  let popurriAgotadoRehecho = false;
  let combosRehecho = false;
  let tamanoRehecho = false;
  let negadoRehecho = false;
  let appRehecho = false;
  let diaCerradoRehecho = false;
  let popurriRehecho = false;
  let anioNuevoRehecho = false;
  let groseriaRehecha = false;
  let poteRehecho = false;
  let panDulceHoyRehecho = false;
  let antesDeTiempoRehecho = false;
  let datoMalRehecho = false;
  let envioNavidadRehecho = false;
  let envioPropioRehecho = false;
  let pagoRehecho = false;
  let revisionRehecha = false;
  /** Lo mismo para el alias pasado sin un pedido cargado. */
  let aliasRehecho = false;
  let envioAliasRehecho = false;
  /** Una respuesta vacía o cortada se pide de nuevo una vez, con más margen. */
  let vacioReintentado = false;
  /** Una hora después del cierre de un día con horario especial se rehace una vez. */
  let horaEspecialRehecha = false;
  /** Callarse ante una pregunta se rechaza una vez. */
  let calladoRechazado = false;
  let maxTokens = MAX_TOKENS;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    let completion: Completion;
    try {
      completion = await callOpenRouter({ model, messages, settings, maxTokens });
    } catch (err) {
      const message = (err as Error).message ?? String(err);
      log('error', 'Falló la llamada a OpenRouter', message);
      // Un corte de red suelto se reintenta una vez, como la respuesta vacía.
      if (!vacioReintentado && /fetch failed|abort|ECONN|ETIMEDOUT|socket/i.test(message)) {
        vacioReintentado = true;
        continue;
      }
      turn.error = message;
      turn.latencyMs = Date.now() - started;
      return turn;
    }

    const usage = completion.usage ?? {};
    turn.inputTokens += usage.prompt_tokens ?? 0;
    turn.outputTokens += usage.completion_tokens ?? 0;
    turn.cacheReadTokens += usage.prompt_tokens_details?.cached_tokens ?? 0;
    turn.cacheWriteTokens += usage.prompt_tokens_details?.cache_write_tokens ?? 0;
    turn.costUsd += usage.cost ?? 0;
    turn.rounds += 1;
    turn.model = completion.model ?? model;

    if (completion.error) {
      turn.error = `OpenRouter: ${completion.error.message ?? 'error sin detalle'}`;
      turn.latencyMs = Date.now() - started;
      return turn;
    }

    const choice = completion.choices?.[0];
    if (!choice) {
      turn.error = 'OpenRouter devolvió una respuesta sin opciones.';
      turn.latencyMs = Date.now() - started;
      return turn;
    }

    // Verificar el motivo de corte ANTES de leer el contenido.
    if (choice.finish_reason === 'content_filter' || choice.message.refusal) {
      turn.refused = true;
      turn.error = choice.message.refusal ?? 'El modelo declinó la solicitud.';
      turn.latencyMs = Date.now() - started;
      return turn;
    }
    if (choice.finish_reason === 'error') {
      turn.error = `El proveedor cortó el turno (${choice.native_finish_reason ?? 'error'}).`;
      turn.latencyMs = Date.now() - started;
      return turn;
    }

    const toolCalls = choice.message.tool_calls ?? [];

    /*
      LA ÚNICA FORMA LEGÍTIMA DE NO DECIR NADA.

      Hasta que existió esto, el modelo estaba acorralado: el prompt le dice que
      una reacción con un emoji "casi nunca necesita respuesta", pero si no
      escribía nada lo registrábamos como "el modelo respondió vacío", que suma a
      la racha de errores y puede escalar la charla con un motivo que no es real.

      Sin salida, hacía lo único que le quedaba: escribir que no iba a contestar.
      Y eso le llega al cliente. Pasó, textual: alguien mandó un CV, el bot
      agradeció, y el mensaje siguiente que recibió fue
      "*(sin respuesta adicional, la conversación quedó cerrada con el
      agradecimiento)*".

      Se corta acá y no se ejecuta como una herramienta más, para no gastar otra
      llamada al modelo en un turno cuyo resultado ya está decidido. Solo si viene
      SOLA: si el modelo pidió además otra herramienta, es que sí tenía algo que
      hacer, y esto se ignora.
    */
    /*
      Ver `pareceUnaPregunta` en policies/preguntas.ts: si lo último del chat
      es un cliente preguntando, callarse no es una opción. Se le devuelve la
      decisión una vez, como un resultado de la herramienta.
    */
    const ultimoDelChat = [...history]
      .reverse()
      .find((m) => m.author !== 'system' && m.contentKind !== 'typing');
    if (
      toolCalls.length === 1 &&
      toolCalls[0].function.name === 'no_contestar' &&
      !calladoRechazado &&
      round < MAX_TOOL_ROUNDS - 1 &&
      ultimoDelChat?.direction === 'in' &&
      ultimoDelChat.contentKind === 'text' &&
      // "Precio de la tarta de durazno por fi": avisaba al local y a ella no le decía nada.
      (pareceUnaPregunta(ultimoDelChat.text) || tartaQueNoEstaCargada(history, dailyContext.products)?.recien)
    ) {
      calladoRechazado = true;
      log(
        'warn',
        `QUISO CALLARSE ANTE UNA PREGUNTA (${toolContext.conversation.id}): ` +
          `"${ultimoDelChat.text.slice(0, 100)}"`,
      );
      messages.push({ role: 'assistant', content: choice.message.content ?? null, tool_calls: toolCalls });
      messages.push({
        role: 'tool',
        tool_call_id: toolCalls[0].id,
        name: 'no_contestar',
        content:
          'NO. Lo último del chat lo escribió un CLIENTE y es una pregunta: todo lo que entra ' +
          'por acá lo escribe un cliente, nunca el equipo. Contestale la pregunta, directo. ' +
          'Si no sabés la respuesta, decile que lo chequeás y escalá. Esto es una nota del ' +
          'sistema, el cliente no la ve: no pidas disculpas, no digas "tenés razón" ni ' +
          'menciones que ibas a no contestar.',
      });
      continue;
    }

    if (toolCalls.length === 1 && toolCalls[0].function.name === 'no_contestar') {
      turn.callado = true;
      turn.intent = 'callado';
      turn.toolCalls.push({
        name: 'no_contestar',
        input: toolCalls[0].function.arguments,
        ok: true,
      });
      turn.latencyMs = Date.now() - started;
      return turn;
    }

    if (!toolCalls.length) {
      let text = choice.message.content?.trim() ?? '';
      /*
        UNA RESPUESTA CORTADA NO SALE CORTADA.

        El 22/12 a las 08:09 a una clienta le llegó "Mañana (miércoles 23)
        podés pasar a re", y nada más: el modelo se quedó sin tokens a mitad de
        la frase. El reintento de abajo solo miraba las respuestas vacías, y
        esta traía algo de texto. Ahora se pide de nuevo con el doble de margen;
        si vuelve a cortarse, se manda hasta la última frase completa.
      */
      if (choice.finish_reason === 'length' && text) {
        if (!vacioReintentado && round < MAX_TOOL_ROUNDS - 1) {
          vacioReintentado = true;
          maxTokens = MAX_TOKENS * 2;
          log('warn', `RESPUESTA CORTADA, SE PIDE DE NUEVO (${toolContext.conversation.id}).`);
          continue;
        }
        const fin = Math.max(
          ...['.', '!', '?', '\n'].map((c) => text.lastIndexOf(c)),
        );
        text = fin > 0 ? text.slice(0, fin + 1).trim() : '';
        log('warn', `RESPUESTA CORTADA DOS VECES, SE RECORTA (${toolContext.conversation.id}).`);
      }
      // Embudo único del texto que escribe el modelo. No se engancha en
      // `egress.deliver()` porque por ahí también pasa lo que tipea una persona
      // del local, y corregirle la escritura a un operador sería un bug.
      const normalized = normalizeBubbles(splitBubbles(text));
      turn.bubbles = normalized.bubbles;
      if (normalized.fixes.length) {
        // Si esto aparece seguido, el prompt no está alcanzando. Es información
        // que hoy no existía en ningún lado.
        log('info', 'La guarda de escritura corrigió el turno', normalized.fixes);
      }
      // "Ay, boluda" (29/12). Ver policies/groserias.ts.
      const deLaClienta = history.filter((m) => m.direction === 'in').map((m) => m.text ?? '').join('\n');
      const groserias = malasPalabras(turn.bubbles.join('\n'), deLaClienta);
      if (groserias.length && !groseriaRehecha && round < MAX_TOOL_ROUNDS - 1) {
        groseriaRehecha = true;
        log('warn', `MALA PALABRA (${groserias.join(', ')}), SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: dice "${groserias.join('", "')}". Es una clienta, no una ` +
            'amiga: nunca uses insultos ni malas palabras, ni en chiste ni con cariño. Escribilo de nuevo, ' +
            'cálido y con respeto. Para el cliente es tu primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (groserias.length) {
        log('warn', `MALA PALABRA OTRA VEZ, SE SACA (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => sacarMalasPalabras(b, deLaClienta)).filter(Boolean);
      }
      // El pote de helado no va solo (29/12). Ver policies/pote-con-cookie.ts.
      const poteSolo = ofreceElPoteSolo(turn.bubbles.join('\n'));
      if (poteSolo && !poteRehecho && round < MAX_TOOL_ROUNDS - 1) {
        poteRehecho = true;
        log('warn', `OFRECE EL POTE SOLO, SE REHACE (${toolContext.conversation.id}): ${poteSolo.slice(0, 90)}`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            '[nota del sistema] Ese mensaje NO se mandó: ofrece el pote de helado solo, y va SIEMPRE con al menos ' +
            'una cookie. Escribilo de nuevo con el total de pote + cookie ya sumado, sin decir que el pote se puede ' +
            'llevar solo. Para el cliente es tu primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (poteSolo) {
        log('warn', `OFRECE EL POTE SOLO OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirPoteSolo(b, dailyContext.products)).filter(Boolean);
      }
      const poteSinAclarar = turn.bubbles.join('\n');
      if (aclararQueVaConCookie(poteSinAclarar, dailyContext.products) !== poteSinAclarar) {
        log('info', `Se aclara que el pote va con cookie (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => aclararQueVaConCookie(b, dailyContext.products));
      }
      /*
        Termómetro del acento. Solo anota: ver `suenaAEspana`, que explica por qué
        esto no se corrige. Si aparece seguido, el prompt no alcanzó.
      */
      const espana = suenaAEspana(turn.bubbles.join(' '));
      if (espana.length) log('warn', `SE LE ESCAPÓ EL ACENTO: ${espana.join(', ')}`);

      /*
        UN PRECIO MAL NO SALE. Ver `preciosMalEnLista` en policies/precios.ts:
        el 16/12 el bot le pasó a una clienta el budín relleno de $20.000 a
        $5.000, la clienta transfirió eso y el local tuvo que pedirle la
        diferencia.

        Primero se le devuelve el borrador al modelo para que lo rehaga entero:
        así el total, la seña y lo que diga alrededor salen coherentes. Si aun
        así vuelve mal, se cambia el número del renglón por el del catálogo y
        `corregirTotal`, justo abajo, rehace la suma.
      */
      const preciosMal = preciosMalEnLista(turn.bubbles.join('\n'), dailyContext.products);
      for (const s of preciosSueltosMal(turn.bubbles.join('\n'), dailyContext.products)) {
        if (!preciosMal.some((m) => m.producto === s.producto)) preciosMal.push(s);
      }
      // La versión sin TACC tiene otro precio (31/12). Ver policies/errores-del-31.ts.
      const deSinTacc = preciosSinTaccMal(turn.bubbles.join('\n'), dailyContext.products);
      preciosMal.splice(
        0,
        preciosMal.length,
        ...sinLosDeSinTacc(preciosMal, turn.bubbles.join('\n'), dailyContext.products),
        ...deSinTacc,
      );
      // Los dos tamaños en el mismo renglón (29/12). Ver policies/precios-por-tamano.ts.
      const deTamano = preciosDeTamanoMal(turn.bubbles.join('\n'), dailyContext.products);
      // Varios sabores con un solo precio (30/12). Ver policies/precios-por-grupo.ts.
      const deGrupo = preciosDeGrupoMal(turn.bubbles.join('\n'), dailyContext.products);
      if ((preciosMal.length || deTamano.length || deGrupo.length) && !precioRehecho && round < MAX_TOOL_ROUNDS - 1) {
        precioRehecho = true;
        const lista = [...preciosMal, ...deTamano, ...deGrupo]
          .map((m) => `${m.producto}: escribiste $${m.dijo}, el catálogo dice $${m.catalogo}`)
          .join('; ');
        log('warn', `PRECIO MAL, SE REHACE EL MENSAJE: ${lista}.`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: tiene precios equivocados (${lista}). ` +
            'Escribilo de nuevo entero con el precio del catálogo y el total vuelto a sumar. ' +
            'Para el cliente es tu primer mensaje: no pidas disculpas ni menciones esta corrección. ' +
            'No vuelvas a llamar herramientas: lo que hiciste con ellas ya quedó hecho.',
        });
        continue;
      }
      if (deGrupo.length) {
        log('warn', `PRECIO DE GRUPO MAL OTRA VEZ, SE ACLARA (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirPreciosDeGrupo(b, dailyContext.products));
      }
      if (deTamano.length) {
        log('warn', `PRECIO DE TAMAÑO MAL OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirPreciosDeTamano(b, dailyContext.products));
      }
      /*
        LO APAGADO NO SE OFRECE (23/12). Ver policies/apagados.ts. "Hoy no nos
        queda, pero tenemos chocolate blanco con nutella y oreo... a $14.000",
        con las tres tabletas apagadas. Se rehace una vez; si vuelve, se sacan
        esos renglones y se dice que hoy no hay.
      */
      // Las tortas enteras son por encargo: "hoy tenemos" con todas apagadas no sale.
      const laPideParaHoy = preguntaPorHoy(history);
      const tortasHoy = ofreceTortasDeHoy(turn.bubbles.join('\n'), dailyContext.products, laPideParaHoy);
      if (tortasHoy && !tortasHoyRehecho && round < MAX_TOOL_ROUNDS - 1) {
        tortasHoyRehecho = true;
        log('warn', `OFRECE TORTAS PARA HOY Y NO HAY, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó por esta parte: "${tortasHoy.slice(0, 160)}". ` +
            `${estadoDeTortas(dailyContext.products)} Escribilo de nuevo con eso, fijándote también en el ` +
            'tamaño: para hoy ofrecé solo esas, y las demás por encargo, para otro día. Para el cliente es tu primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (tortasHoy) {
        log('warn', `OFRECE TORTAS PARA HOY OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirTortasDeHoy(b, dailyContext.products, laPideParaHoy));
      }
      const apagados = ofreceApagados(turn.bubbles.join('\n'), dailyContext.products);
      if (apagados.length && !apagadoRehecho && round < MAX_TOOL_ROUNDS - 1) {
        apagadoRehecho = true;
        const nombres = [...new Set(apagados.map((a) => a.producto.name))].join(', ');
        log('warn', `OFRECE ALGO APAGADO (${nombres}), SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: ofrecía ${nombres}, que hoy está APAGADO ` +
            (/frutilla/i.test(nombres)
              ? '(no hay frutillas por temporada, tampoco para otro día; podés ofrecer algo con ' +
                'frutos rojos o alguna de las otras tortas por encargo) '
              : '') +
            '(no hay) y no se toma por encargo. No lo ofrezcas ni le pongas precio. Si la clienta ' +
            'pregunta por eso, decile que hoy no hay; si querés ofrecer otra cosa, que sea algo que ' +
            'figure disponible hoy en el catálogo, con su precio. Escribilo de nuevo. Para el cliente ' +
            'es tu primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (apagados.length) {
        log('warn', `OFRECE ALGO APAGADO OTRA VEZ, SE SACA (${toolContext.conversation.id}).`);
        // Una carta pierde el renglón; un mensaje que solo ofrecía lo de frutilla
        // ("es una belleza, la podés retirar el martes") no se arregla sacando una oración.
        const enTexto = turn.bubbles.join('\n');
        const soloFrutilla =
          apagados.every((a) => faltaLaFruta(a.producto)) && (enTexto.match(/\$\s?\d/g) ?? []).length < 3;
        turn.bubbles = soloFrutilla
          ? [
              'Por ahora no tenemos nada con frutillas 🙈 no es temporada. Si querés, te puedo ' +
                'ofrecer algo con frutos rojos o cualquiera de nuestras otras tortas por encargo 🍰',
            ]
          : turn.bubbles.map((b) => sacarApagados(b, dailyContext.products)).filter(Boolean);
      }
      /*
        Y AL REVÉS: "hoy solo nos queda el de 1/2 kg" con el de 1/4 prendido
        (monitor, 23/12). Se rehace una vez; si vuelve, solo se anota.
      */
      const tamanosNegados = niegaTamanoQueHay(turn.bubbles.join('\n'), dailyContext.products);
      if (tamanosNegados.length && !tamanoRehecho && round < MAX_TOOL_ROUNDS - 1) {
        tamanoRehecho = true;
        const cuales = tamanosNegados
          .map((p) => `${p.name} ($${p.price.toLocaleString('es-AR')})`)
          .join(', ');
        log('warn', `DIJO QUE NO HAY ${cuales} Y SÍ HAY, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: dijiste que no hay ${cuales}, y en el ` +
            'catálogo figura DISPONIBLE hoy. Escribilo de nuevo ofreciéndolo con su precio. Para el ' +
            'cliente es tu primer mensaje: no menciones esta nota.',
        });
        continue;
      }
      if (tamanosNegados.length) {
        log('warn', `DIJO QUE NO HAY UN TAMAÑO QUE SÍ HAY, OTRA VEZ (${toolContext.conversation.id}).`);
      }
      /*
        "HOY NO NOS QUEDA" DE ALGO PRENDIDO (monitor, 29/12). Se rehace una vez;
        si vuelve se anota, porque el producto puede estar deducido de la charla.
        Ver policies/niega-lo-que-hay.ts.
      */
      const negados = niegaLoQueHay(
        turn.bubbles.join('\n'),
        history.map((m) => ({ deLaClienta: m.direction === 'in', texto: m.text ?? '' })),
        dailyContext.products,
      );
      if (negados.length && !negadoRehecho && round < MAX_TOOL_ROUNDS - 1) {
        negadoRehecho = true;
        const cuales = negados
          .map((n) => `${n.producto.name} ($${n.producto.price.toLocaleString('es-AR')})`)
          .join(', ');
        log('warn', `DIJO QUE HOY NO HAY ${cuales} Y SÍ HAY, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            '[nota del sistema] Ese mensaje NO se mandó: ' +
            (negados.every((n) => n.nombrado)
              ? `dijiste que hoy no hay ${cuales}, y en el catálogo figura DISPONIBLE HOY. `
              : `dijiste que hoy no hay. Si hablabas de ${cuales}, está DISPONIBLE HOY en el catálogo. `) +
            'Mirá la lista de disponibles y escribilo de nuevo: si está, decile que sí hay para hoy y seguí con el ' +
            'pedido; si hablabas de otra cosa que de verdad no está, nombrala. Para el cliente es tu primer ' +
            'mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (negados.length) {
        log('warn', `DIJO QUE HOY NO HAY ALGO QUE SÍ HAY, OTRA VEZ (${toolContext.conversation.id}).`);
      }
      /*
        "BOX POPURRÍ" A SECAS (Agus, 23/12): hay dos, y se pregunta cuál antes de
        dar un precio. Se rehace una vez; si vuelve, sale la pregunta del local.
        Ver policies/box-popurri.ts.
      */
      const eligioPopurri =
        preguntaCualPopurri !== null &&
        turn.bubbles.length > 0 &&
        !muestraLosDosPopurri(turn.bubbles.join('\n'));
      if (eligioPopurri && !popurriRehecho && round < MAX_TOOL_ROUNDS - 1) {
        popurriRehecho = true;
        log('warn', `DIO POR SENTADO CUÁL POPURRÍ, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            '[nota del sistema] Ese mensaje NO se mandó: pidió "box popurrí" y hay DOS distintos. ' +
            'No elijas vos. Preguntale cuál quiere mostrando los dos, y contestá también lo demás ' +
            'que haya preguntado, si hay algo. Usá este texto:\n' +
            `${preguntaCualPopurri}\n` +
            'Para el cliente es tu primer mensaje: no menciones esta nota.',
        });
        continue;
      }
      if (eligioPopurri) {
        log('warn', `DIO POR SENTADO CUÁL POPURRÍ OTRA VEZ, SALE LA PREGUNTA (${toolContext.conversation.id}).`);
        turn.bubbles = [preguntaCualPopurri!];
      }
      /*
        EL BOX PAPÁ NOEL SE AGOTÓ (Agus, 24/12) Y EL FELICES FIESTAS TAMBIÉN (30/12).
        Si el mensaje lo nombra sin decir que no hay, se rehace; si vuelve, sale la
        frase del local. A quien ya lo compró no se le toca. Ver policies/box-popurri.ts.
      */
      const comprados = [...dailyContext.openOrders, ...(dailyContext.ultimosPedidos ?? [])];
      const panMarcado = marcarPanDulceAgotado(turn.bubbles.join('\n\u0000\n'), dailyContext.products);
      if (panMarcado) {
        log('warn', `PAN DULCE AGOTADO EN LA LISTA, SE MARCA (${toolContext.conversation.id}).`);
        turn.bubbles = panMarcado.split('\n\u0000\n');
      }
      const agotados = agotadosQueNombra(turn.bubbles.join('\n'), dailyContext.products).filter(
        (p) =>
          !yaLoCompro(comprados, p, localToday()) &&
          // Ya mandó el comprobante: lo resuelve el pipeline, que se lo pasa al local.
          !(elComprobanteEntroRecien(history) && comprados.some((o) => o.items.some((i) => i.productId === p.id))),
      );
      if (agotados.length && !popurriAgotadoRehecho && round < MAX_TOOL_ROUNDS - 1) {
        popurriAgotadoRehecho = true;
        log('warn', `OFRECE UN BOX AGOTADO, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: nombraba el ${agotados.map((p) => p.name).join(' y el ')} como si ` +
            'hubiera, y SE AGOTÓ (ni para hoy ni para encargar, aunque antes en la charla se lo hayas ofrecido). ' +
            'No pases el alias por eso ni digas que se puede encargar. Sacalo de las opciones. Si la clienta lo ' +
            `pidió, usá este texto: "${fraseDeAgotado(agotados[0]!.name, dailyContext.products)}". Contestá también lo ` +
            'demás que haya preguntado. Para el cliente es tu primer mensaje: no menciones esta nota.',
        });
        continue;
      }
      if (agotados.length) {
        log('warn', `OFRECE UN BOX AGOTADO OTRA VEZ, SALE LA FRASE DEL LOCAL (${toolContext.conversation.id}).`);
        turn.bubbles = [fraseDeAgotado(agotados[0]!.name, dailyContext.products)];
      }
      // "Que insinúe comprar el Degustación o los pan dulces y budines" (Agus, 30/12).
      const desde = Date.now() - 12 * 3_600_000;
      const sugerencia = sugerirAlternativas(
        turn.bubbles.join('\n'),
        history.filter((m) => m.direction === 'out' && Date.parse(m.createdAt) > desde).map((m) => m.text ?? ''),
        dailyContext.products,
      );
      if (sugerencia) {
        log('info', `BOX AGOTADO SIN ALTERNATIVAS, SE AGREGAN (${toolContext.conversation.id}).`);
        turn.bubbles = ponerAntesDeLaPregunta(turn.bubbles, sugerencia);
      }
      /*
        PASÓ LA NAVIDAD (Agus, 26/12): el 23 y el 24 no se ofrecen más, para año
        nuevo se retira el 30 de 14 a 21, y el Popurrí Navideño volvió por
        encargo. Se rehace una vez; si vuelve, se corrige la oración. Ver
        policies/anio-nuevo.ts.
      */
      const textoFiestas = turn.bubbles.join('\n');
      const fechaPasada = ofreceFechaPasada(textoFiestas, localToday());
      const mal31 =
        dailyContext.products.some((p) => p.soloManana) &&
        hablaSoloDelPopurri(textoFiestas, history.slice(-10).map((m) => m.text ?? ''))
          ? null
          : retiroMalDeAnioNuevo(textoFiestas, localToday());
      const sinPopurri = niegaElPopurri(textoFiestas, dailyContext.products, localToday());
      const fiestasMal = fechaPasada ?? mal31 ?? sinPopurri;
      if (fiestasMal && !anioNuevoRehecho && round < MAX_TOOL_ROUNDS - 1) {
        anioNuevoRehecho = true;
        log('warn', `FECHAS DE LAS FIESTAS MAL ("${fiestasMal.slice(0, 90)}"), SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó por esta parte: "${fiestasMal.slice(0, 140)}". ` +
            `La Navidad ya pasó: no nombres el 23 ni el 24${localToday() > RETIRO_ANIO_NUEVO ? ' ni el 30, que fue ayer,' : ''} ni digas "para Navidad". ` +
            'Un box navideño apagado ' +
            'en el catálogo está agotado; los encendidos y los budines rellenos se encargan para el día que ' +
            `necesite. ${estadoPanDulce(dailyContext.products, localToday())} Lo que es PARA AÑO NUEVO se retira ${fraseAnioNuevo(localToday())}. Escribilo de nuevo con eso, sin sacar lo demás (si decía cómo es el envío, dejalo). ` +
            'Para el cliente es tu primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (fiestasMal) {
        log('warn', `FECHAS DE LAS FIESTAS MAL OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirAnioNuevo(b, dailyContext.products, localToday()));
      }
      // Los pan dulces se encargan solo para el 29, 30 o 31 (Agus, 24/12).
      if (panDulceCualquierDia(turn.bubbles.join('\n'), localToday())) {
        log('warn', `PAN DULCE PARA CUALQUIER DÍA, SE CORRIGE A 29/30/31 (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirDiaPanDulce(b, localToday()));
      }
      // "El 30, el 31 o cualquier otra fecha" (29/12). Ver policies/pan-dulce.ts.
      const sinOtraFecha = sacarCualquierOtraFecha(turn.bubbles.join('\n\u0000\n'), localToday());
      if (sinOtraFecha) {
        log('warn', `PAN DULCE PARA CUALQUIER OTRA FECHA, SE SACA (${toolContext.conversation.id}).`);
        turn.bubbles = sinOtraFecha.split('\n\u0000\n');
      }
      // "A partir del martes 29" cuando ya es 29, o "retiralo hoy" con todos apagados (29/12).
      const panHoyMal = panDulceDeHoyMal(turn.bubbles.join('\n'), dailyContext.products, localToday());
      if (panHoyMal && !panDulceHoyRehecho && round < MAX_TOOL_ROUNDS - 1) {
        panDulceHoyRehecho = true;
        log('warn', `PAN DULCE DE HOY MAL DICHO, SE REHACE (${toolContext.conversation.id}): ${panHoyMal.slice(0, 90)}`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó por esta parte: "${panHoyMal.slice(0, 140)}". ` +
            `${estadoPanDulce(dailyContext.products, localToday())} ` +
            'Escribilo de nuevo con eso, sin decir "a partir del martes 29". Para el cliente es tu ' +
            'primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (panHoyMal) {
        log('warn', `PAN DULCE DE HOY MAL DICHO OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirPanDulceDeHoy(b, dailyContext.products, localToday())).filter(Boolean);
      }
      // Los tres días y "año nuevo, el 30" juntos se contradicen (Agus, 26/12). Ver policies/pan-dulce.ts.
      const diasClaros = aclararDiasPanDulce(
        turn.bubbles,
        localToday(),
        loQuiereParaAnioNuevo(history) && !eligioEl31(history),
      );
      if (diasClaros) {
        log('warn', `DÍAS DE LOS PAN DULCES, SE ACLARAN (${toolContext.conversation.id}).`);
        turn.bubbles = diasClaros;
      }
      // Un solo precio para los tres sabores (27/12). Ver policies/pan-dulce.ts.
      const conPrecios = corregirPreciosPanDulce(turn.bubbles.join('\n\u0000\n'), dailyContext.products);
      if (conPrecios) {
        log('warn', `PRECIO DE LOS PAN DULCES, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = conPrecios.split('\n\u0000\n');
      }
      // Un día antes de que haya, o antes del que dio el local (27/12). Ver policies/antes-de-tiempo.ts.
      const antesDeTiempo = ofreceAntesDeTiempo(turn.bubbles.join('\n'), history, localToday());
      if (antesDeTiempo && !antesDeTiempoRehecho && round < MAX_TOOL_ROUNDS - 1) {
        antesDeTiempoRehecho = true;
        log('warn', `OFRECE ANTES DE TIEMPO (${antesDeTiempo.dijo}), SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó por esta parte: "${antesDeTiempo.oracion.slice(0, 140)}". ` +
            (antesDeTiempo.panDulce
              ? 'Pan dulce hay recién a partir del martes 29: antes no se puede retirar ni encargar. '
              : `El local ya dijo en esta charla que se puede a partir del ${diaCorto(antesDeTiempo.desde)}: no ofrezcas un día anterior. `) +
            'Escribilo de nuevo con eso. Si el cliente no puede ese día, decíselo con amabilidad y no le ' +
            'prometas otra cosa. Para el cliente es tu primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (antesDeTiempo) {
        log('warn', `OFRECE ANTES DE TIEMPO OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirAntesDeTiempo(b, history, localToday()));
      }
      /*
        TRES DATOS DEL LOCAL MAL DICHOS (27/12): el cadete un domingo, "no hay
        lugar para merendar" y ofrecer con dulce de leche a quien pidió sin. Ver
        policies/domingo-sin-cadete.ts, merendar.ts y sin-dulce-de-leche.ts.
      */
      const textoDatos = turn.bubbles.join('\n');
      const cadeteDomingo = ofreceCadeteEnDomingo(textoDatos, history, localToday());
      const sinMerienda = niegaMerendar(textoDatos);
      const conDulce = ofreceConDulceDeLeche(textoDatos, history);
      if ((cadeteDomingo || sinMerienda || conDulce.length) && !datoMalRehecho && round < MAX_TOOL_ROUNDS - 1) {
        datoMalRehecho = true;
        const notas = [
          cadeteDomingo &&
            `Hoy es DOMINGO y no hay cadete ni para desayunos o box: "${cadeteDomingo.slice(0, 120)}" está mal. Para hoy: manda un Uber a buscarlo (lo paga él) o lo retira en el local.`,
          sinMerienda &&
            `"${sinMerienda.slice(0, 120)}" es falso: SÍ se puede merendar en el local, las mesas son por orden de llegada y no se reservan. Invitalo a venir.`,
          conDulce.length > 0 &&
            `Pidió algo SIN dulce de leche y le ofreciste ${conDulce.join(', ')}, que lo llevan. Sacalos. Tampoco van los box ni desayunos que los traen.`,
        ].filter(Boolean);
        log('warn', `DATO MAL DICHO, SE REHACE (${toolContext.conversation.id}): ${notas.join(' ').slice(0, 200)}`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó. ${notas.join(' ')} Escribilo de nuevo con eso bien. ` +
            'Para el cliente es tu primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (cadeteDomingo || sinMerienda || conDulce.length) {
        log('warn', `DATO MAL DICHO OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles
          .map((b) => corregirMerendar(corregirCadeteEnDomingo(b, history, localToday())))
          .filter(Boolean);
        if (conDulce.length && turn.bubbles.length) {
          turn.bubbles[turn.bubbles.length - 1] = aclararDulceDeLeche(turn.bubbles.at(-1)!, conDulce);
        }
      }
      /*
        EL 25/12 Y EL 1/1 ESTÁ CERRADO (Agus, 23/12). Si el mensaje ofrece algo
        para esos días se rehace; si vuelve, esa oración dice que está cerrado.
        Ver policies/dias-cerrados.ts.
      */
      const diaCerrado = ofreceDiaCerrado(turn.bubbles.join('\n'));
      if (diaCerrado && !diaCerradoRehecho && round < MAX_TOOL_ROUNDS - 1) {
        diaCerradoRehecho = true;
        log('warn', `OFRECE UN DÍA CERRADO (${diaCerrado}), SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: ofrecía algo para el ${diaCorto(diaCerrado)}, y ` +
            'ese día el local está CERRADO: no hay retiros, ni envíos, ni pedidos, ni reservas. ' +
            'Escribilo de nuevo diciendo que ese día está cerrado y ofreciendo el día anterior o el ' +
            `${diaCorto(proximoDiaAbierto(diaCerrado))}. Para el cliente es tu primer mensaje: no ` +
            'menciones esta nota.',
        });
        continue;
      }
      if (diaCerrado) {
        log('warn', `OFRECE UN DÍA CERRADO OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirDiaCerrado(b)).filter(Boolean);
      }
      /*
        EL 31/12 ABREN DE 8 A 16 Y SE RETIRA DE 11 A 16 (Agus, 26/12). El horario de siempre, con las
        21:30, está en toda la ficha y le gana al del día: se rehace, y si vuelve
        se corrige solo. Ver policies/horario-especial.ts.
      */
      const boxHoy = hablaDeBoxNavideno(turn.bubbles.join('\n'), history.slice(-10).map((m) => m.text ?? ''));
      const fueraEspecial = toolContext.excepcionHorario23
        ? null
        : horaFueraDelEspecial(turn.bubbles.join('\n'), localToday(), boxHoy);
      if (fueraEspecial && !horaEspecialRehecha && round < MAX_TOOL_ROUNDS - 1) {
        horaEspecialRehecha = true;
        log('warn', `HORA FUERA DEL HORARIO ESPECIAL (${fueraEspecial}), SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: el ${diaCorto(fueraEspecial)} el local abre ` +
            `${horarioEspecial(fueraEspecial)!.texto}, de corrido, y lo que se encarga ` +
            `para ese día (y los box navideños, aunque los pidan hoy) se retira ${horarioEspecial(fueraEspecial)!.retiro.texto}. Diste otra hora. ` +
            'Escribilo de nuevo con el que corresponda. Para el cliente es tu primer mensaje: no menciones esta nota.',
        });
        continue;
      }
      if (fueraEspecial) {
        log('warn', `HORA FUERA DEL HORARIO ESPECIAL OTRA VEZ, SE CORRIGE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirHoraEspecial(b, localToday(), boxHoy)).filter(Boolean);
      }
      /*
        "COMBOS NO MANEJAMOS" (monitor, 23/12). Para la gente un combo es un box:
        "3 combos de las galletas de $22.000 la cajita" era el Box cookies, y "el
        combo de los 3 pan de navidad y budines" el Felices Fiestas. Se rehace
        con la lista de box; si vuelve, la frase pasa a "nuestros combos son los
        box". Ver policies/lo-que-dijo-la-clienta.ts.
      */
      const combos = diceQueNoHayCombos(turn.bubbles.join('\n'));
      if (combos && !combosRehecho && round < MAX_TOOL_ROUNDS - 1) {
        combosRehecho = true;
        log('warn', `DIJO QUE NO HAY COMBOS, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            '[nota del sistema] Ese mensaje NO se mandó: le dijiste que no hay combos. Cuando una ' +
            'clienta dice "combo", "cajita" o "kit" casi siempre habla de uno de nuestros BOX (y el pote ' +
            'de helado + cookie también es un combo): ' +
            `${listaDeBox(dailyContext.products.filter((p) => !seAgoto(p)), seEncargaConAnticipacion) || 'los box del catálogo'}. ` +
            'Fijate por el precio que nombra, lo que dice que trae o la foto cuál es, y ofrecéselo con ' +
            'su precio. Si no queda claro cuál, preguntale cuál de esos es. No digas que no hay ' +
            'combos. Para el cliente es tu primer mensaje: no menciones esta nota.',
        });
        continue;
      }
      if (combos) {
        log('warn', `DIJO QUE NO HAY COMBOS OTRA VEZ, SE CAMBIA LA FRASE (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map(sacarNoHayCombos);
      }
      /*
        UBER EATS NO PASA POR ACÁ (monitor, 23/12): "te mando un Uber Eats y te
        dejo la indicación sin TACC en las instrucciones" y el bot le preguntó a
        qué hora pasaba a buscarlo. Ver policies/lo-que-dijo-la-clienta.ts.
      */
      const pedidoDelCliente = [...history].reverse().find((m) => m.direction === 'in')?.text ?? '';
      if (
        vaAPedirPorApp(pedidoDelCliente) &&
        preguntaLaHora(turn.bubbles.join('\n')) &&
        !appRehecho &&
        round < MAX_TOOL_ROUNDS - 1
      ) {
        appRehecho = true;
        log('warn', `VA A PEDIR POR UBER EATS Y LE PREGUNTÓ LA HORA, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            '[nota del sistema] Ese mensaje NO se mandó: la clienta dijo que va a pedir por Uber Eats ' +
            '(o otra app), y eso se maneja todo en la app, sin pasar por este chat. No le preguntes a ' +
            'qué hora pasa ni le tomes el pedido acá. Si quiere sumar algo especial (sin TACC, una ' +
            'tarjeta, una aclaración), seguí la regla de PEDIDO POR UBER EATS CON ALGO ESPECIAL: no ' +
            'digas cómo funciona la app, ofrecele hacer el pedido por acá o pasáselo a una persona del ' +
            'local con escalar_a_humano. Para el cliente es tu primer mensaje: no menciones esta nota.',
        });
        continue;
      }
      /*
        EL 23/12 LOS BOX SE RETIRAN DE 14 A 21. Ver policies/retiro-navidad.ts.

        El 18/12 a Ana Pereyra le confirmó "el miércoles 23 de diciembre a las
        10:00 hs", copiando el "por la mañana" de la clienta. Solo cuando la
        charla es de un box navideño: un pedido común para el 23 tiene el
        horario de siempre.
      */
      const textoDelTurno = turn.bubbles.join('\n');
      const pedidosDelTurno = [...dailyContext.openOrders, toolContext.effects.createdOrder];
      const recientes = [textoDelTurno, ...history.slice(-10).map((m) => m.text ?? '')];
      const soloDegustacion = hablaSoloDeDegustacion(recientes);
      const hablaDeBox23 =
        // El box de desayuno no tiene la franja de los navideños (Agus, 23/12).
        !hablaSoloDeBoxDesayuno(recientes) &&
        (/\bbox\b/i.test(textoDelTurno) ||
        // El 30 también los pan dulces y los budines rellenos (Agus, 26/12).
        (rigeAnioNuevo(localToday()) && recientes.some((t) => /pan(es)? dulce|bud[ií]n(es)? rellen/i.test(t))) ||
        history.slice(-10).some((m) => /\bbox\b/i.test(m.text ?? '')) ||
        pedidosDelTurno.some((o) =>
          o?.items.some((i) =>
            esBoxDel23(dailyContext.products.find((p) => p.id === i.productId)),
          ),
        ));
      // Si alguien del local ya le acordó otra hora, eso manda. Si la clienta
      // insiste después de que se le dijo 14 a 21, lo decide el local (pedido
      // de Agus, 18/12): se avisa y el bot dice que lo consulta.
      /*
        UN PEDIDO QUE YA TIENE HORA PARA EL 23 NO SE CONTRADICE (monitor, 23/12).
        Ana María tenía 5 box para el 23 a las 10:30, acordado con el local, y
        el bot le dijo "los retirás hoy de 14:00 a 21:30". Si la clienta ya tiene
        un pedido de box para el 23 con otra hora, esa hora la puso el local: la
        franja no se le impone, y si el mensaje se la da igual, se rehace.
      */
      const acordado23 = pedidosDelTurno.find(
        (o) =>
          o &&
          esEl23(o.deliveryDate) &&
          horaFueraDeFranja(o.deliveryTime) &&
          o.items.some((i) => esBoxDel23(dailyContext.products.find((p) => p.id === i.productId))),
      );
      const excepcion23 = toolContext.excepcionHorario23 === true || !!acordado23;
      const hoy23 = localToday();
      const insiste23 = hablaDeBox23 && !excepcion23 && insisteConOtroHorario(history);
      if (insiste23 && !toolContext.effects.escalate) {
        const pidio = [...history].reverse().find((m) => m.direction === 'in')?.text ?? '';
        toolContext.effects.escalate = {
          reason: 'horario_23',
          summary:
            `Insiste con retirar el pedido del ${rigeAnioNuevo(hoy23) ? 30 : 23} fuera de 14 a 21 ("${pidio.slice(0, 120)}"). ` +
            'El bot le dijo que lo consulta. Si le hacen la excepción, decíselo vos en el chat; ' +
            'si no, confirmale de 14 a 21.',
          soloAvisar: true,
        };
        log('warn', `INSISTE CON OTRO HORARIO PARA EL 23, SE AVISA AL LOCAL (${toolContext.conversation.id}).`);
      }
      /*
        DEL POPURRÍ NAVIDEÑO HOY NO QUEDA (Agus, 23/12 19:42): se toma para mañana
        de 9 a 16. Quien ya lo tenía pedido para hoy lo retira hoy igual.
      */
      const anteriores = history.slice(-10).map((m) => m.text ?? '');
      const popurriDeHoy = pedidosDelTurno.some(
        (o) =>
          o &&
          o.deliveryDate === hoy23 &&
          o.items.some((i) =>
            esPopurriNavideno(
              dailyContext.products.find((p) => p.id === i.productId) ?? { name: i.description },
            ),
          ),
      );
      const popurriHoy = popurriDeHoy || !dailyContext.products.some((p) => p.soloManana) ? null : ofrecePopurriHoy(textoDelTurno, anteriores, hoy23);
      if (popurriHoy && !popurriHoyRehecho && round < MAX_TOOL_ROUNDS - 1) {
        popurriHoyRehecho = true;
        log('warn', `POPURRÍ NAVIDEÑO PARA HOY SIN STOCK ("${popurriHoy.slice(0, 80)}"), SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: ofrecía el Box Popurrí Navideño para hoy ("${popurriHoy.slice(0, 120)}"). ` +
            `De ese box hoy ya no hay stock, pero sí lo tomás para ${MANANA_POPURRI}, ` +
            'y se cobra como siempre, sin consultar a nadie. Escribilo de nuevo diciendo las dos cosas. Los ' +
            'otros box que figuran disponibles hoy se pueden ofrecer para hoy. Para el cliente es tu primer ' +
            'mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (popurriHoy) {
        log('warn', `POPURRÍ NAVIDEÑO PARA HOY OTRA VEZ, SE CORRIGE EL MENSAJE (${toolContext.conversation.id}).`);
        turn.bubbles = [sacarPopurriHoy(textoDelTurno, anteriores, hoy23)];
      }
      // El 24 el Popurrí se retira desde las 9; los otros box, desde las 11.
      const soloPopurri = hablaSoloDelPopurri(textoDelTurno, anteriores);
      if (soloPopurri && !rigeAnioNuevo(hoy23)) turn.bubbles = turn.bubbles.map(conFranjaDelPopurri);
      const desde24 = soloPopurri ? DESDE_24_POPURRI : 11;
      const horario23Mal =
        hablaDeBox23 &&
        !excepcion23 &&
        mensajeConHorarioMal23(conFechaDeHoy(turn.bubbles.join('\n'), hoy23), desde24);
      const repiteLaRegla =
        insiste23 && !/consult|chequ|averig|te confirm|le pregunt/i.test(textoDelTurno);
      if ((horario23Mal || repiteLaRegla) && !horario23Rehecho && round < MAX_TOOL_ROUNDS - 1) {
        horario23Rehecho = true;
        log('warn', `HORARIO DEL 23 MAL EN EL MENSAJE, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content: insiste23
            ? '[nota del sistema] Ese mensaje NO se mandó. La clienta insiste con otro horario ' +
              `para retirar el ${rigeAnioNuevo(hoy23) ? 30 : 23}, y eso lo decide el local: ya les avisé, pueden hacer una ` +
              'excepción. Decile en una o dos líneas, con buena onda, que lo consultás con el ' +
              'local y en un rato le confirman. NO le confirmes ninguna hora y no le repitas ' +
              'que es de 14 a 21. Para el cliente es tu primer mensaje: no menciones esta nota.'
            : rigeAnioNuevo(hoy23)
            ? '[nota del sistema] Ese mensaje NO se mandó: el miércoles 30/12 los box, los pan dulces y los ' +
              'budines rellenos se retiran SOLO de 14 a 21 hs, y le diste otro horario para ese día. Escribilo ' +
              'de nuevo, aunque el cliente haya pedido otra hora: aclarale con buena onda que el 30 es de 14 a ' +
              '21. No le preguntes a qué hora viene. Para el cliente es tu primer mensaje: no pidas disculpas ' +
              'ni menciones esta corrección.'
            : '[nota del sistema] Ese mensaje NO se mandó: los box (el 30/12 es igual que el 23) y los navideños (Degustación ' +
              'incluido) se retiran el 23/12 SOLO de 14 a 21 hs, y el 24/12 SOLO de 11 a 16 hs (el Popurrí Navideño, de 9 a 16) ' +
              'y le diste otro horario. Escribilo ' +
              'de nuevo con el horario del día que eligió, aunque el cliente haya pedido otra ' +
              'hora: aclarale con buena onda que ese día es en ese horario. No le preguntes a ' +
              'qué hora viene: con la franja alcanza. Para el cliente es tu primer mensaje: no ' +
              'pidas disculpas ni menciones esta corrección.',
        });
        continue;
      }
      if (horario23Mal) {
        log('warn', `HORARIO DEL 23 MAL OTRA VEZ, SE CORRIGE A 14 A 21 (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => sinFechaDeHoy(corregirHorario23(conFechaDeHoy(b, hoy23), desde24)));
      }
      if (
        acordado23 &&
        !toolContext.excepcionHorario23 &&
        /\b14\s*(?::00)?\s*(?:hs\s*)?(?:a|y|hasta)\s*(?:las\s*)?21\b/.test(textoDelTurno) &&
        !acordadoRehecho &&
        round < MAX_TOOL_ROUNDS - 1
      ) {
        acordadoRehecho = true;
        log('warn', `PEDIDO DEL 23 CON HORA ACORDADA Y EL MENSAJE DA 14 A 21, SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó. Esta clienta ya tiene el pedido #${acordado23.number} ` +
            `para el ${acordado23.deliveryDate} a las ${acordado23.deliveryTime}, y esa hora la acordó el local. ` +
            'No le digas que es de 14 a 21: decile que su pedido está para esa hora. Si pregunta por ' +
            'otra cosa del horario, decile que lo consultás con el local. Para el cliente es tu primer ' +
            'mensaje: no menciones esta nota.',
        });
        continue;
      }
      /*
        LO DE NAVIDAD NO LO LLEVA NUESTRO CADETE (Sofi, 22/12): se retira en el
        local o lo busca un Uber que manda el cliente, con su nombre y apellido
        y sabiendo qué retira. Si el mensaje ofrece llevarlo nosotros o habla
        del costo del envío a la zona, se rehace una vez; si vuelve, se sacan
        esas oraciones y va la frase del local. Ver policies/envio-navidad.ts.
      */
      const contextoEnvio = [
        ...history.slice(-6).map((m) => m.text ?? ''),
        ...pedidosDelTurno.flatMap((o) => o?.items.map((i) => i.description) ?? []),
      ].join('\n');
      const envioNavidad = ofreceEnvioDeNavidad(turn.bubbles.join('\n'), contextoEnvio);
      if (envioNavidad && !envioNavidadRehecho && round < MAX_TOOL_ROUNDS - 1) {
        envioNavidadRehecho = true;
        log('warn', `ENVÍO CON CADETE PARA ALGO DE NAVIDAD ("${envioNavidad.slice(0, 80)}"), SE REHACE (${toolContext.conversation.id}).`);
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            '[nota del sistema] Ese mensaje NO se mandó: ofrecía llevarlo nosotros o hablaba del ' +
            `costo del envío ("${envioNavidad.slice(0, 120)}"). Lo de Navidad (box navideños, Box ` +
            'Degustación, Box Papá Noel, Box cookies, pan dulces y budines rellenos) NO tiene envío ' +
            'con cadete nuestro: no tenemos cadetería propia para eso. Las opciones son retirarlo en ' +
            'el local (Marcos Paz 473) o que mande un Uber a buscarlo, y quien retire tiene que venir ' +
            'sí o sí con el nombre y apellido de quien encargó y saber qué retira. No hables de costo ' +
            'de envío ni de zona, y no digas "hacemos envíos". Escribilo de nuevo con eso, siguiendo ' +
            'con lo que venías (precio, datos, alias). Si en la charla también hay un desayuno, el ' +
            'desayuno sí puede ir con nuestro cadete. Para el cliente es tu primer mensaje: no pidas ' +
            'disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (envioNavidad) {
        log('warn', `ENVÍO DE NAVIDAD OTRA VEZ, SE SACA DEL MENSAJE (${toolContext.conversation.id}).`);
        const todo = `${turn.bubbles.join('\n')}\n${contextoEnvio}`;
        let yaDicho = false;
        turn.bubbles = turn.bubbles
          .map((b) => {
            if (!ofreceEnvioDeNavidad(b, todo)) return b;
            const limpio = sacarEnvioDeNavidad(b, todo);
            if (!yaDicho) {
              yaDicho = true;
              return limpio;
            }
            return limpio.replace(RESPUESTA_NAVIDAD_SIN_CADETE, '').trim();
          })
          .filter(Boolean);
      }
      /*
        LA CHARLA DE LUCIANO OVEJERO (22/12): "Sí, hacemos envíos a Tucumán"
        antes de saber qué quería, y "confirmamos el envío y te avisamos cuánto
        sale" con el pedido cargado para que lo busque un Uber. Ver
        `contradiceLaModalidad` y `ofreceEnvioSinAclarar` en policies/envio-navidad.ts.
      */
      const modalidades = pedidosDelTurno.map((o) => o?.deliveryMode);
      const textoEnvio = turn.bubbles.join('\n');
      const contradice = envioNavidad ? null : contradiceLaModalidad(textoEnvio, modalidades);
      const sinAclarar =
        envioNavidad || contradice ? null : ofreceEnvioSinAclarar(textoEnvio, contextoEnvio);
      const envioMal = contradice ?? sinAclarar;
      if (envioMal && !envioPropioRehecho && round < MAX_TOOL_ROUNDS - 1) {
        envioPropioRehecho = true;
        log(
          'warn',
          `${contradice ? 'ENVÍO QUE CONTRADICE EL PEDIDO' : 'HACEMOS ENVÍOS SIN ACLARAR'} ` +
            `("${envioMal.slice(0, 80)}"), SE REHACE (${toolContext.conversation.id}).`,
        );
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content: contradice
            ? '[nota del sistema] Ese mensaje NO se mandó: el pedido está cargado para que lo ' +
              `${modalidades.includes('uber-cliente') ? 'busque un Uber que manda el cliente' : 'retire en el local'}, ` +
              `y le hablaste de nuestro envío ("${envioMal.slice(0, 120)}"). No hay envío nuestro ` +
              'en este pedido: no le hables de costo de envío, de zona ni de cadete. Escribilo de ' +
              'nuevo siguiendo con lo que venías (total, alias, datos). Si es Uber, cuando esté listo ' +
              'lo pide desde su app y se lo entregamos al chofer. Para el cliente es tu primer ' +
              'mensaje: no pidas disculpas ni menciones esta nota.'
            : '[nota del sistema] Ese mensaje NO se mandó: dijiste "hacemos envíos" a secas. ' +
              'Nuestro cadete lleva SOLO desayunos y box de regalo (lo de Navidad tampoco). Para ' +
              'todo lo demás, el cliente manda un Uber a retirarlo o pasa por el local. Si todavía ' +
              'no sabés qué quiere, explicale eso corto y preguntale qué quiere pedir. Para el ' +
              'cliente es tu primer mensaje: no pidas disculpas ni menciones esta nota.',
        });
        continue;
      }
      if (envioMal) {
        log('warn', `ENVÍO PROPIO MAL OTRA VEZ, SE SACA DEL MENSAJE (${toolContext.conversation.id}).`);
        const malas = (o: string): boolean =>
          contradice ? !!contradiceLaModalidad(o, modalidades) : !!ofreceEnvioSinAclarar(o, contextoEnvio);
        let yaDicho = false;
        turn.bubbles = turn.bubbles
          .map((b) => {
            if (!malas(b)) return b;
            const limpio = sacarEnvioPropio(b, malas);
            if (!yaDicho) {
              yaDicho = true;
              return limpio;
            }
            return limpio.replace(RESPUESTA_SIN_ENVIO_PROPIO, '').trim();
          })
          .filter(Boolean);
      }
      /*
        EL BOX DEGUSTACIÓN: SOLO EL 23 O EL 24, DE 11 A 16 HS (local, 18/12).
        Si el mensaje le da otro día u otra hora, se rehace una vez; si vuelve
        mal, la hora se corrige a 11 a 16. Ver policies/box-degustacion.ts.
      */
      const hablaDeDegustacion = recientes.some((t) => /degustaci/i.test(t));
      const degustacionMal = hablaDeDegustacion
        ? mensajeConDegustacionMal(turn.bubbles.join('\n'), soloDegustacion, hoy23)
        : [];
      if (degustacionMal.length && !degustacionRehecho && round < MAX_TOOL_ROUNDS - 1) {
        degustacionRehecho = true;
        log(
          'warn',
          `BOX DEGUSTACIÓN MAL EN EL MENSAJE (${degustacionMal.join('; ')}), SE REHACE (${toolContext.conversation.id}).`,
        );
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            '[nota del sistema] Ese mensaje NO se mandó: el Box Degustación se retira SOLO el ' +
            'miércoles 23 (de 14 a 21 hs) o el jueves 24 (de 11 a 16 hs), y le diste otro día u otra ' +
            `hora (${degustacionMal.join('; ')}). Escribilo de nuevo con eso, aunque el cliente ` +
            'haya pedido otra cosa: aclarale con buena onda que ese box es solo el 23 (de 14 a 21) o ' +
            'el 24 (de 11 a 16). Para el cliente es tu primer mensaje: no pidas disculpas ni menciones esta ' +
            'corrección.',
        });
        continue;
      }
      if (degustacionMal.length) {
        log('warn', `BOX DEGUSTACIÓN MAL OTRA VEZ, SE CORRIGE LA HORA (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) => corregirHorarioDegustacion(b, soloDegustacion));
      }
      /*
        LOS DATOS DE PAGO SALEN EXACTOS O NO SALEN.

        En los ensayos del 18/12, a una clienta que encargaba un Box Felices
        Fiestas el bot le pasó la cuenta de cursos (la de Marcela) en vez de
        la de pedidos, y una vez hasta inventó un alias que no existe
        ("miskacursos"). En 60 días de charlas reales no pasó, pero si pasa la
        plata va a otra cuenta o a ninguna. Ver policies/pagos.ts.

        Se rehace una vez con la cuenta que corresponde; si vuelve mal, se
        cambia el alias y el titular por los correctos.
      */
      const cursos = aliasDeCursos(settings);
      const hablaDeCursos =
        turn.toolCalls.some((c) => /curso/.test(c.name)) ||
        history
          .slice(-20)
          .some((m) =>
            /\b(curso|cursos|clase|clases|taller|masterclass|inscrib|inscripci)/i.test(m.text ?? ''),
          );
      const cuentaBien = hablaDeCursos
        ? cursos
        : { alias: settings.transferAlias?.trim() ?? '', titular: settings.transferHolder };
      const pagoMal = cuentaBien.alias
        ? datosDePagoMal(turn.bubbles.join('\n'), {
            correcta: cuentaBien,
            // En una charla de cursos el alias de pedidos puede aparecer bien
            // ("ese es para pedidos, para el curso es...").
            permitidas: hablaDeCursos
              ? [{ alias: settings.transferAlias, titular: settings.transferHolder }]
              : [],
            otras: hablaDeCursos
              ? []
              : [cursos].filter((c) => c.alias.toLowerCase() !== cuentaBien.alias.toLowerCase()),
          })
        : [];
      if (pagoMal.length && !pagoRehecho && round < MAX_TOOL_ROUNDS - 1) {
        pagoRehecho = true;
        log(
          'warn',
          `DATOS DE PAGO MAL, SE REHACE (${toolContext.conversation.id}): ${pagoMal.join(', ')}.`,
        );
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            `[nota del sistema] Ese mensaje NO se mandó: los datos de pago están mal ` +
            `(${pagoMal.join(', ')}). ${hablaDeCursos ? 'Para cursos' : 'Para pedidos'} el ` +
            `alias es ${cuentaBien.alias} y el titular ${cuentaBien.titular}, copiados tal cual. ` +
            (hablaDeCursos
              ? ''
              : 'Si todavía no cargaste el pedido, llamá a crear_pedido y seguí lo que te devuelva. ') +
            'Para el cliente es tu primer mensaje: no menciones esta corrección.',
        });
        continue;
      }
      if (pagoMal.length) {
        log('warn', `DATOS DE PAGO MAL OTRA VEZ, SE CORRIGEN (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles.map((b) =>
          corregirDatosDePago(b, { correcta: cuentaBien, malos: pagoMal }),
        );
      }
      /*
        REVISIONES DEL MENSAJE. Ver policies/revisiones.ts: salen de revisar las
        395 charlas del 16 al 18/12. Todo lo que falla va en UNA nota y se
        rehace una sola vez; si vuelve mal, sale y queda en el log.
      */
      const ultimoDelCliente =
        [...history].reverse().find((m) => m.direction === 'in')?.text ?? '';
      const hoy = localToday();
      const pedidoDelTurno =
        toolContext.effects.createdOrder ?? dailyContext.openOrders.find((o) => o.deliveryDate);
      const textoFinal = turn.bubbles.join('\n');
      const problemas: string[] = [];
      if (
        preguntaElPrecio(ultimoDelCliente) &&
        // El precio de esa tarta lo dice el local: ver más abajo.
        !tartaQueNoEstaCargada(history, dailyContext.products)?.recien &&
        !tienePrecio(textoFinal) &&
        !toolContext.effects.photos?.length
      ) {
        problemas.push(
          'el cliente preguntó el precio y no lo diste: decilo con el número del catálogo, ' +
            'aunque hoy no esté disponible (se dice igual y se ofrece encargarlo). Si no está ' +
            'claro de qué producto habla, preguntale cuál nombrando las opciones con su precio',
        );
      }
      if (
        diceQueSeArmaYa(textoFinal) &&
        pedidoDelTurno?.deliveryDate &&
        pedidoDelTurno.deliveryDate > hoy
      ) {
        problemas.push(
          `el pedido es para el ${fechaLegible(pedidoDelTurno.deliveryDate)}, no para hoy: no ` +
            'digas que ya lo armamos ni que demora unos minutos. Decí que quedó encargado ' +
            'para ese día (con la hora o franja si la hay)',
        );
      }
      /*
        NO LE CAMBIA EL DÍA A UN PEDIDO CARGADO.

        El 22/12 a Rochi, con el Box Popurrí Navideño cargado para ese mismo
        día (lo había pedido así, y el local se lo confirmó), el bot le dijo
        "el Box Popurrí Navideño para el 23 de diciembre se retira entre las 14
        y las 21 hs": leyó "box navideño" y puso el 23. Si el pedido tiene
        fecha y el mensaje nombra el 23 o el 24 sin que la clienta los haya
        nombrado, se rehace con la fecha del pedido.
      */
      if (pedidoDelTurno?.deliveryDate) {
        const loQueDijoElla = history
          .filter((m) => m.direction === 'in')
          .slice(-6)
          .map((m) => m.text ?? '')
          .join('\n');
        for (const dia of ['23', '24']) {
          const nombraDia = new RegExp(
            `\\b${dia}\\s*(\\/\\s*12|de diciembre)|(mi[eé]rcoles|jueves) ${dia}\\b`,
            'i',
          );
          if (
            !pedidoDelTurno.deliveryDate.endsWith(`-12-${dia}`) &&
            nombraDia.test(textoFinal) &&
            !new RegExp(`\\b${dia}\\b`).test(loQueDijoElla)
          ) {
            problemas.push(
              `su pedido está cargado para el ${fechaLegible(pedidoDelTurno.deliveryDate)}` +
                `${pedidoDelTurno.deliveryTime ? ` (${pedidoDelTurno.deliveryTime})` : ''}, y le ` +
                `nombraste el ${dia} de diciembre sin que ella lo pidiera. No le cambies el día: ` +
                'hablale del día de su pedido',
            );
            break;
          }
        }
      }
      const fechas = fechasMal(textoFinal, hoy);
      if (fechas.length) {
        problemas.push(
          `hay fechas mal (${fechas.join('; ')}). Calendario: ${calendario(hoy)}`,
        );
      }
      // Cerrado de más, cambios en los box y el Popurrí equivocado (monitor, 30/12).
      const cierraMal = cierraUnDiaAbierto(textoFinal, hoy);
      if (cierraMal) {
        problemas.push(
          `el ${diaCorto(cierraMal)} el local ABRE: el único día cerrado es el que figura en DÍAS ` +
            'CERRADOS. No digas que ese día está cerrado, y si lo pidió para ese día, seguí con eso',
        );
      }
      // Los errores del 31/12. Ver policies/errores-del-31.ts.
      const diaDeNuevo = repreguntaElDia(textoFinal, history);
      if (diaDeNuevo) {
        problemas.push(
          `le preguntás el día ("${diaDeNuevo.slice(0, 90)}") y ella ya dijo que es PARA HOY. No se lo ` +
            'vuelvas a preguntar: seguí con lo que falte (los datos, o el total y el alias)',
        );
      }
      // De 13 a 16 atiende el carrito (2/1). Ver policies/carrito.ts.
      const mediodia = cierraElMediodia(textoFinal, hoy);
      if (mediodia) {
        problemas.push(
          `diste por cerrado el mediodía ("${mediodia.slice(0, 90)}"): de lunes a sábado, de 13 a 16, se ` +
            'atiende por el CARRITO DE ADELANTE, y ahí se compra y se retira. Decíselo: puede pasar en ese horario',
        );
      }
      const cadeteDeMas = elLocalHabloDelEnvio(history) ? null : cadeteParaOtraCosa(textoFinal, history);
      if (cadeteDeMas) {
        problemas.push(
          `ofreciste nuestro cadete ("${cadeteDeMas.slice(0, 90)}") y es SOLO para desayunos y box de regalo. Para ` +
            'esto las opciones son retirarlo en el local o que mande un Uber (lo pide y lo paga en la app). No ' +
            'nombres nuestro cadete ni prometas averiguar el costo de un envío. Si todavía no dijo qué quiere, ' +
            'aclarale eso: desayunos y box de regalo los llevamos nosotros, lo demás se retira o va con su Uber',
        );
      }
      // Los de la tarde. Ver policies/errores-del-31-tarde.ts.
      const mananaCerrado = ofreceMananaCerrado(textoFinal, hoy);
      if (mananaCerrado) {
        problemas.push(
          `ofrecés algo para mañana ("${mananaCerrado.slice(0, 90)}") y mañana el local está CERRADO. ` +
            `Ofrecé el ${diaCorto(proximoDiaAbierto(hoy))} en su lugar`,
        );
      }
      const pideDireccion = pideDireccionParaSuUber(textoFinal, history);
      if (pideDireccion) {
        problemas.push(
          `le pedís su dirección ("${pideDireccion.slice(0, 90)}") y el Uber lo pide ELLA desde su app: esa ` +
            'dirección no la necesitamos. No la pidas; seguí con lo que falte del pedido',
        );
      }
      const conTarjeta = ofreceTarjetaParaLoNavideno(textoFinal, history);
      if (conTarjeta) {
        problemas.push(
          'le dijiste que puede pagar con tarjeta, y todo lo navideño (box, pan dulces, budines rellenos) se ' +
            'paga SOLO por transferencia, el 100%. Decíselo así; si insiste con tarjeta, que lo vea el local',
        );
      }
      const sinComprobante = recibidoSinComprobante(textoFinal, history, settings.transferAlias);
      if (sinComprobante) {
        problemas.push(
          'dijiste "Recibido" y que ya lo armamos, y todavía NO mandó ningún comprobante: recién le pasaste el ' +
            'alias. Decile que apenas transfiera te mande la captura',
        );
      }
      const tarta = tartaQueNoEstaCargada(history, dailyContext.products);
      const laNiega = tarta !== null && niegaLaTarta(textoFinal);
      if (tarta && (tarta.recien || laNiega)) {
        if (!toolContext.effects.escalate) {
          toolContext.effects.escalate = {
            reason: 'tarta_sin_cargar',
            summary:
              `Pregunta por la tarta de ${tarta.nombre}, que no está cargada en el catálogo: ` +
              `"${ultimoDelCliente.slice(0, 140)}". Contestale vos si hay y cuánto sale.`,
            soloAvisar: true,
          };
        }
        if (laNiega || !consultaLaTarta(textoFinal)) {
          problemas.push(
            `pregunta por la TARTA de ${tarta.nombre}: el local a veces la hace y vos no tenés ni el precio ni si hay. ` +
              'No digas que no la tenemos ni que solo hacemos la de frutilla, y no inventes el precio. Decile ' +
              'que lo consultás con el local y en un ratito le confirman' +
              (tarta.nombre === 'Franui' ? '. Podés sumar, en una línea, que también está la Torta Franui' : ''),
          );
        }
      }
      const olvidados = olvidaLosNavidenos(textoFinal, history, dailyContext.products, hoy, localMinutes());
      if (olvidados) {
        problemas.push(
          'preguntó por el box sin decir cuál, en plenas fiestas, y le ofreciste solo los de desayuno. ' +
            `Ofrecele PRIMERO los navideños: ${olvidados.map((p) => `${p.name} $${p.price.toLocaleString('es-AR')}`).join(', ')} ` +
            '(se retiran hoy de 11 a 16 hs), y después, en una línea, que también hay box de desayuno',
        );
      }
      const envioHecho = elLocalYaVioElEnvio(history, settings.transferAlias) ? null : daPorHechoElEnvio(textoFinal);
      if (envioHecho) {
        problemas.push(
          `le aseguraste el envío ("${envioHecho.slice(0, 90)}") y eso lo confirma el local. Decile que ` +
            'chequeás si hay cadete para ese día y cuánto sale hasta su dirección, y seguí con lo que falte',
        );
      }
      const cambiaElBox = !pideCambio(history) && ofreceCambioEnBox(textoFinal) !== null;
      if (cambiaElBox) {
        problemas.push(
          'le ofreciste cambiar algo de un box, y los box vienen armados: no propongas cambios ni ' +
            'preguntes qué producto sacar. Contestale lo que preguntó del box tal como viene',
        );
      }
      if (confundePopurri(textoFinal, history)) {
        problemas.push(
          'ella habla del Box Popurrí NAVIDEÑO (el de los pan dulces y budines) y le contestaste con ' +
            'el de desayuno. Hablale del Navideño, con lo que dice el catálogo de hoy',
        );
      }
      /*
        "BOX INTERACTIVO" ES EL BOX PAPÁ NOEL. La publicidad lo llama así y manda
        "¿Cuánto cuesta el box interactivo?". El 19/12 llegaron nueve en un rato y
        el bot les contestó "no tenemos un box interactivo" con una lista de otros
        box. Pedido de Agus: que conteste el Box Papá Noel y mande la foto.
      */
      // Solo mientras todavía no se le contestó con el Box Papá Noel: si ya se le
      // contestó y la charla siguió (pasa los datos), no hay que volver a empezar.
      const yaSeLeDijoPapaNoel = history.some(
        (m) => m.direction === 'out' && /pap[aá] noel/i.test(m.text ?? ''),
      );
      const preguntaInteractivo =
        !yaSeLeDijoPapaNoel &&
        // Agotado (24/12), su foto no se manda.
        !dailyContext.products.some((p) => /pap[aá] noel/i.test(p.name) && seAgoto(p)) &&
        history.slice(-4).some((m) => m.direction === 'in' && /interactiv/i.test(m.text ?? ''));
      const mandoFotoPapaNoel = (toolContext.effects.photos ?? []).some((p) =>
        /pap[aá] noel/i.test(p.alt ?? ''),
      );
      if (
        preguntaInteractivo &&
        (!/pap[aá] noel/i.test(textoFinal) ||
          /no (tenemos|tengo|hay|hacemos|encontr)[^.\n]*interactiv/i.test(textoFinal) ||
          !mandoFotoPapaNoel)
      ) {
        problemas.push(
          'preguntó por el "box interactivo": es el Box Papá Noel (la publicidad lo llama así). ' +
            'Mandá su foto con mandar_foto y decí en un mensaje corto qué trae y el precio. No ' +
            'digas que no tenemos un box interactivo ni le muestres otros box para que elija',
        );
      }
      /*
        LA HORA DE RETIRO DE UN BOX NO SE PREGUNTA (Agus, 21/12): "a todos les
        pregunta a qué hora lo quieren retirar y eso a nosotros no nos importa.
        Que pida los datos para cargar el pedido y que conteste que se puede
        retirar en el horario". El horario lo dice el bot; la clienta no elige
        una hora.
      */
      if (
        hablaDeBox23 &&
        hoy <= '2026-12-31' &&
        /\b(a )?qu[eé] hora\b|\bcu[aá]l hora\b|\bhora te (queda|viene|sirve)|\bhorario te (queda|viene|sirve)|\bqu[eé] horario\b/i.test(
          textoFinal,
        )
      ) {
        problemas.push(
          'le preguntaste a qué hora lo retira, y eso no se pregunta: el local no necesita una ' +
            'hora exacta. Decile el horario en que puede pasar ese día (el jueves 31 de 11 a 16 hs) y seguí: pedí los datos que falten, o si ya están, cargá el ' +
            'pedido y pasá el alias',
        );
      }
      if (hablaDeAlergia(ultimoDelCliente)) {
        if (!toolContext.effects.escalate) {
          toolContext.effects.escalate = {
            reason: 'alergia',
            summary:
              `Pregunta por una alergia: "${ultimoDelCliente.slice(0, 140)}". ` +
              'Contestale vos qué productos son seguros: el bot no lo puede asegurar.',
            soloAvisar: true,
          };
        }
        if (!diceQueConsulta(textoFinal)) {
          problemas.push(
            'es una pregunta de ALERGIA: no afirmes que un producto no tiene algo ni que es ' +
              'apto. Decile que lo consultás con el local para estar seguros y que en un rato ' +
              'le confirman',
          );
        }
      }
      if (
        diceQueNoHayPedido(textoFinal) ||
        (preguntaPorSuPedido(ultimoDelCliente) && leHaceEncargarDeNuevo(textoFinal))
      ) {
        if (!toolContext.effects.escalate) {
          toolContext.effects.escalate = {
            reason: 'consulta_pedido',
            summary:
              `Pregunta por su pedido y el bot no lo encontró: "${ultimoDelCliente.slice(0, 140)}". ` +
              'Puede estar cargado por afuera: fijate y contestale vos.',
            soloAvisar: true,
          };
        }
        problemas.push(
          'no le digas que no hay pedido ni que no lo encontrás: puede estar cargado por ' +
            'afuera y el cliente se preocupa. Decile que lo chequeás con el local y que en ' +
            'un ratito le confirman',
        );
      }
      if (problemas.length && !revisionRehecha && round < MAX_TOOL_ROUNDS - 1) {
        revisionRehecha = true;
        log(
          'warn',
          `REVISIÓN, SE REHACE (${toolContext.conversation.id}): ${problemas
            .map((p) => p.slice(0, 60))
            .join(' | ')}`,
        );
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content:
            '[nota del sistema] Ese mensaje NO se mandó. ' +
            problemas.map((p, i) => `${i + 1}) ${p}.`).join(' ') +
            ' Escribilo de nuevo entero. Para el cliente es tu primer mensaje: no pidas ' +
            'disculpas ni menciones esta corrección. No vuelvas a llamar herramientas.',
        });
        continue;
      }
      if (problemas.length) {
        log('warn', `REVISIÓN OTRA VEZ MAL, SALE IGUAL (${toolContext.conversation.id}).`);
        turn.bubbles = turn.bubbles
          .map((b) => corregirCierraDeMas(corregirDiaDeLaSemana(b, hoy), hoy))
          .map((b) => (cambiaElBox ? corregirCambioEnBox(b) : b))
          .map((b) => corregirMananaCerrado(b, hoy))
          .map((b) => corregirMediodia(b, hoy))
          .map((b) => (recibidoSinComprobante(b, history, settings.transferAlias) ? FALTA_EL_COMPROBANTE : b))
          .filter(Boolean);
      }
      /*
        EL ALIAS NO SALE SIN UN PEDIDO CARGADO.

        El 17/12 una clienta de Mendoza encargó un Box Requete Feliz para su
        hermana, con nuestro cadete, para dentro de un rato. El bot juntó los
        datos y pasó el alias sin llamar nunca a `crear_pedido`, y por eso no
        corrió ninguna de las guardas que viven ahí: la de "un desayuno para
        hoy lo confirma el local antes de cobrar" y la del costo del envío. La
        clienta transfirió, después le cobraron $9.000 de envío que nadie le
        había dicho, y hubo que devolverle la plata.

        Medido en 14 días: de 377 mensajes del bot con el alias, 197 salieron
        sin ningún pedido cargado. Se le devuelve el borrador una vez para que
        cargue el pedido; si `crear_pedido` dice que falta algo o que no se
        cobra todavía, lo que sale es eso y no el alias.
      */
      const alias = settings.transferAlias?.trim().toLowerCase();
      const sinPedido =
        !dailyContext.openOrders.length && !toolContext.effects.createdOrder;
      if (
        alias &&
        sinPedido &&
        !aliasRehecho &&
        round < MAX_TOOL_ROUNDS - 1 &&
        turn.bubbles.join('\n').toLowerCase().includes(alias)
      ) {
        aliasRehecho = true;
        const yaLoLlamo = turn.toolCalls.some((c) => c.name === 'crear_pedido');
        log(
          'warn',
          `ALIAS SIN PEDIDO, SE REHACE (${toolContext.conversation.id})` +
            `${yaLoLlamo ? ': crear_pedido no lo cargó' : ''}.`,
        );
        messages.push({ role: 'assistant', content: text });
        messages.push({
          role: 'user',
          content: yaLoLlamo
            ? '[nota del sistema] Ese mensaje NO se mandó: tiene el alias y el pedido no quedó ' +
              'cargado. Hacé lo que te devolvió crear_pedido —pedir lo que falta, o decir que ' +
              'lo chequeás— y NO pases el alias. Para el cliente es tu primer mensaje.'
            : '[nota del sistema] Ese mensaje NO se mandó: pasaste el alias sin cargar el ' +
              'pedido. Llamá ahora a crear_pedido con lo que ya te dio el cliente y seguí lo ' +
              'que te devuelva: si falta un dato, pedilo; si te dice que no cobres todavía, ' +
              'no pases el alias. Para el cliente es tu primer mensaje: no menciones esto.',
        });
        continue;
      }
      /*
        CON NUESTRO CADETE, EL ALIAS VA CUANDO EL LOCAL CONFIRMÓ EL ENVÍO (31/12).
        Era así solo para hoy; Lucia encargó para el 2 y le pasó el alias en el
        mismo mensaje en que le prometía el envío a Yerba Buena.
      */
      const conCadete = [toolContext.effects.createdOrder, ...dailyContext.openOrders].some(
        (o) => o?.deliveryMode === 'cadete-miska' && o.paid < o.total,
      );
      if (
        alias &&
        conCadete &&
        turn.bubbles.join('\n').toLowerCase().includes(alias) &&
        !elLocalYaVioElEnvio(history, alias)
      ) {
        log('warn', `ALIAS CON EL ENVÍO SIN CONFIRMAR (${toolContext.conversation.id})${envioAliasRehecho ? ' OTRA VEZ, SE CAMBIA' : ', SE REHACE'}.`);
        if (!envioAliasRehecho && round < MAX_TOOL_ROUNDS - 1) {
          envioAliasRehecho = true;
          messages.push({ role: 'assistant', content: text });
          messages.push({
            role: 'user',
            content:
              '[nota del sistema] Ese mensaje NO se mandó: el pedido va con nuestro cadete y el local ' +
              'todavía no confirmó que haya cadete ni cuánto sale. Escribilo de nuevo SIN el alias ni ' +
              'pedirle la transferencia: decile que chequeás el cadete y el costo del envío, y que apenas ' +
              'te confirman le pasás el total. Para el cliente es tu primer mensaje: no menciones esta nota.',
          });
          continue;
        }
        turn.bubbles = [TEXTO_ENVIO_A_CONFIRMAR];
      }
      if (alias && sinPedido && aliasRehecho && turn.bubbles.join('\n').toLowerCase().includes(alias)) {
        log('warn', `ALIAS SIN PEDIDO OTRA VEZ (${toolContext.conversation.id}): sale igual.`);
      }

      if (preciosMal.length) {
        log(
          'warn',
          `PRECIO MAL OTRA VEZ, SE CORRIGE EL NÚMERO: ` +
            preciosMal.map((m) => `${m.producto} $${m.dijo} → $${m.catalogo}`).join('; '),
        );
        turn.bubbles = turn.bubbles.map((b) => corregirPreciosMal(b, preciosMal));
      }


      /*
        LA SUMA. Del local: "está haciendo mal la suma de los totales".

        Es la única guarda que reescribe un número, y por eso va acá y no en
        la prosa: 4.800 por 2 más 4.100 más 4.100 da 17.800 y no hay una
        segunda lectura posible. Solo actúa cuando leyó el mensaje entero sin
        ambigüedad; ver `revisarCuenta`, que explica cuándo no se cree la
        lectura. Medido sobre 186 mensajes con cuenta de 120
        días: corrige cuatro, y los cuatro estaban mal.
      */
      turn.bubbles = turn.bubbles.map((b) => {
        const { texto, corregido } = corregirTotal(b);
        if (corregido) {
          log(
            'warn',
            `LA SUMA NO DABA: decía $${corregido.dijo} y son $${corregido.da}. Corregido.`,
          );
        }
        return texto;
      });
      /*
        UNA RESPUESTA VACÍA NO PUEDE DEJAR AL CLIENTE SIN CONTESTAR.

        Del 16 al 17/12 pasó siete veces: el modelo se gastó los tokens
        pensando y la respuesta se cortó, o devolvió el texto vacío. El turno
        terminaba en error "racha 1", que no avisa a nadie, y en cuatro de esas
        charlas el cliente no tuvo respuesta nunca: "Son por encargo los box",
        "quería reservar 2 panes de navidad para el miércoles", "Ya puedo
        mandar a retirar?". La de Mariela esperó una hora y cuarenta.

        Se pide otra vez, una sola, con el doble de margen. Si vuelve vacía,
        el pipeline marca la charla para que conteste una persona.
      */
      if (!turn.bubbles.length && !vacioReintentado && round < MAX_TOOL_ROUNDS - 1) {
        vacioReintentado = true;
        maxTokens = MAX_TOKENS * 2;
        log(
          'warn',
          `RESPUESTA ${choice.finish_reason === 'length' ? 'CORTADA' : 'VACÍA'}, SE PIDE DE NUEVO ` +
            `(${toolContext.conversation.id}).`,
        );
        continue;
      }
      if (!turn.bubbles.length) {
        turn.error =
          choice.finish_reason === 'length'
            ? 'La respuesta se cortó por límite de tokens.'
            : 'El modelo respondió vacío.';
      }
      turn.latencyMs = Date.now() - started;
      return turn;
    }

    // Hay herramientas: se ejecutan todas y cada resultado vuelve como un
    // mensaje `role: "tool"` con su tool_call_id.
    messages.push({
      role: 'assistant',
      content: choice.message.content ?? null,
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      const parsed = parseArguments(call.function.arguments);
      if (!parsed.ok) {
        turn.toolCalls.push({ name: call.function.name, input: call.function.arguments, ok: false });
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.function.name,
          content: `${parsed.error} Volvé a llamar la herramienta con JSON válido.`,
        });
        continue;
      }
      const result = await executeTool(call.function.name, parsed.value, toolContext);
      // Lo que crear_pedido corrigió solo (la hora del 23/12) va pegado a su
      // resultado, así el modelo lo dice en vez de confirmar lo que pidió el cliente.
      const conAvisoHorario = (contenido: string): string => {
        const aviso = toolContext.effects.avisoHorario;
        if (!aviso) return contenido;
        toolContext.effects.avisoHorario = undefined;
        return `${contenido}\n\nAVISO: ${aviso}`;
      };
      turn.toolCalls.push({ name: call.function.name, input: parsed.value, ok: result.ok });
      turn.intent = call.function.name;
      /*
        UN RECHAZO NO PUEDE SER MUDO.

        `crear_pedido` tiene nueve caminos de rechazo y ninguno dejaba rastro: ni un log
        ni una fila. Cuando el local dijo "no te hace el pedido al costado" hubo que
        adivinar por qué, y se adivinó mal dos veces. Ahora cada rechazo dice cuál fue.

        Solo `crear_pedido`: es la única herramienta cuyo fracaso cuesta una venta, y
        loguear las nueve a este nivel llenaría el journal de ruido.
      */
      if (call.function.name === 'crear_pedido' && !result.ok) {
        log('warn', `CREAR_PEDIDO RECHAZADO: ${result.error}`);
      }
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        name: call.function.name,
        content: conAvisoHorario(result.ok ? JSON.stringify(result.data) : `ERROR: ${result.error}`),
      });
    }
  }

  turn.error = `El modelo no cerró la respuesta después de ${MAX_TOOL_ROUNDS} rondas de herramientas.`;
  turn.latencyMs = Date.now() - started;
  return turn;
}

// ---------------------------------------------------------------------------
// Transporte
// ---------------------------------------------------------------------------

async function callOpenRouter(args: {
  model: string;
  messages: ChatMessage[];
  settings: BotSettings;
  /*
    Los dos últimos son opcionales para no tocar el camino de siempre: un turno
    normal sigue llamando con tres argumentos y se comporta igual que antes.
    Los usa `extraerPedido`, que necesita clavar la herramienta.
  */
  toolChoice?: 'auto' | { type: 'function'; function: { name: string } };
  maxTokens?: number;
}): Promise<Completion> {
  const { model, messages, settings, toolChoice = 'auto', maxTokens = MAX_TOKENS } = args;

  const body: Record<string, unknown> = {
    model,
    messages,
    tools: TOOL_DEFINITIONS,
    tool_choice: toolChoice,
    max_tokens: maxTokens,
    // Sin esto, `usage.cost` no viene en la respuesta.
    usage: { include: true },
  };

  // Respaldos: si el principal falla o está saturado, OpenRouter prueba estos en
  // orden dentro de la misma llamada.
  if (config.openrouter.fallbackModels.length) {
    body.models = [model, ...config.openrouter.fallbackModels];
  }

  if (reasoningEnabled && settings.effort && settings.effort !== 'none') {
    body.reasoning = { effort: settings.effort };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(`${config.openrouter.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.openrouter.apiKey}`,
        'content-type': 'application/json',
        // Atribución del tráfico en los rankings de OpenRouter. Opcional.
        'HTTP-Referer': config.openrouter.appUrl,
        'X-Title': config.openrouter.appTitle,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const text = await res.text();
    let json: Completion;
    try {
      json = JSON.parse(text) as Completion;
    } catch {
      throw new Error(`Respuesta no-JSON de OpenRouter (HTTP ${res.status}): ${text.slice(0, 200)}`);
    }

    if (!res.ok) {
      const detail = json.error?.message ?? text.slice(0, 300);
      // Algunos modelos rechazan `reasoning`. Se desactiva y se reintenta una vez.
      if (res.status === 400 && reasoningEnabled && /reasoning|effort/i.test(detail)) {
        reasoningEnabled = false;
        log('warn', `El modelo ${model} no acepta \`reasoning\`; sigo sin él.`, detail);
        clearTimeout(timer);
        return callOpenRouter(args);
      }

      /*
        "Provider returned error" no dice nada, y aparece setenta veces por día.

        Ese texto es de OpenRouter, no del proveedor: lo que de verdad pasó está
        en `error.metadata`, con el nombre del proveedor al que ruteó y su error
        crudo. Sin eso no hay forma de saber si es el largo del prompt, un tipo
        de mensaje puntual o un proveedor que está caído, y se termina
        adivinando.

        Va en una línea aparte y no pegado al mensaje del error porque ese
        mensaje viaja al panel y a la racha de fallos: acá interesa dejar rastro
        para leerlo después, no cambiar lo que ve nadie.
      */
      const meta = json.error?.metadata;
      if (meta) {
        const { provider_name: proveedor, raw } = meta as {
          provider_name?: string;
          raw?: unknown;
        };
        log(
          'error',
          `OpenRouter ${res.status} · modelo ${model} · proveedor ${proveedor ?? '?'} · ` +
            // El tamaño del pedido: si el prompt fuera el problema, se ve acá.
            `${Math.round(JSON.stringify(body).length / 1024)} KB en ${messages.length} mensajes · ` +
            `${typeof raw === 'string' ? raw.slice(0, 400) : JSON.stringify(raw ?? meta).slice(0, 400)}`,
        );
      }

      throw new Error(`OpenRouter HTTP ${res.status}: ${detail}`);
    }

    return json;
  } finally {
    clearTimeout(timer);
  }
}

/*
  LEER LA CHARLA Y LLENAR EL FORMULARIO DEL PEDIDO.

  Esto NO es un turno. No le contesta nada al cliente, no manda mensajes y no
  mira si corresponde hablar: lee la conversación y llena `crear_pedido`.

  Existe porque cargar el pedido no puede seguir dependiendo de que el modelo
  se acuerde. Medido: el jueves con el modelo grande cargaba 36 de 51 ventas;
  con el chico bajó a 10 de 47, y el viernes SIETE ventas quedaron cobradas y
  sin registrar en ningún lado. El local lo dijo así: "toma pedidos y confirma
  comprobantes, no te hace el pedido al costado".

  La diferencia con un turno es una sola línea: `tool_choice` clavado en
  `crear_pedido`. El modelo ya no decide SI carga, solo llena el formulario.
  Todo lo demás es igual —el mismo prompt estable cacheado, las mismas
  herramientas— así que cuesta lo que cuesta un turno: unos $0,012.

  Y el piso es el comportamiento de hoy: si el modelo devuelve cualquier cosa,
  los nueve caminos de rechazo de `crear_pedido` siguen enteros y queda el
  cartel que ya existe.
*/
const INSTRUCCION_DE_EXTRACCION =
  '[tarea del sistema] Esto NO es una conversación: nada de lo que devuelvas le llega al ' +
  'cliente, así que no escribas prosa. Acaba de entrar un comprobante de transferencia en ' +
  'esta charla y NO hay ningún pedido cargado. Alguien de este lado —vos o una persona del ' +
  'local— le pasó el alias antes, así que la plata ya está. ' +
  'Tu única tarea es leer la charla y llamar a crear_pedido con lo que se acordó: los ítems ' +
  'con su producto_id del catálogo, las cantidades, el nombre, la modalidad, y la fecha y la ' +
  'franja si las dijeron. Lo que no esté en la charla, no lo mandes: no inventes nada. ' +
  'NO tenés que decidir si corresponde cargarlo, ni si alguien lo tiene que confirmar, ni si ' +
  'es hora de tomar pedidos: de todo eso se ocupa el sistema. ' +
  'Si lo que se cobró NO es un pedido de productos —una seña para reservar una mesa de ' +
  'cumpleaños, el saldo de algo que ya está cargado, un curso— mandá items vacío. Eso avisa ' +
  'al local y no carga nada, que es lo correcto.';

export interface PedidoExtraido {
  args: Record<string, unknown> | null;
  costUsd: number;
  model: string | null;
  latencyMs: number;
  error?: string;
}

/** Lee la charla y devuelve los argumentos de `crear_pedido`, sin ejecutarla. */
export async function extraerPedido(input: {
  settings: BotSettings;
  history: StoredMessage[];
  products: Product[];
  quickReplies: QuickReply[];
}): Promise<PedidoExtraido> {
  const started = Date.now();
  const { settings, history, products, quickReplies } = input;
  const model = settings.model || config.openrouter.model;
  const vacio = (error: string): PedidoExtraido => ({
    args: null,
    costUsd: 0,
    model: null,
    latencyMs: Date.now() - started,
    error,
  });

  if (config.dryRun || !config.openrouter.apiKey) return vacio('sin OPENROUTER_API_KEY');
  const conversation = toApiMessages(history);
  if (!conversation.length) return vacio('no hay historial para leer');

  const stable: TextPart = {
    type: 'text',
    text: buildStablePrompt(settings, products, quickReplies, necesitaLasOcasionales(history)),
  };
  if (supportsExplicitCaching(model)) stable.cache_control = { type: 'ephemeral' };

  let completion: Completion;
  try {
    completion = await callOpenRouter({
      model,
      settings,
      messages: [
        { role: 'system', content: [stable] },
        {
          role: 'system',
          /*
            EL CATÁLOGO CON LOS IDs VA ACÁ Y NO EN EL BLOQUE CACHEADO.

            En un turno normal el modelo consigue el producto_id llamando a
            `buscar_catalogo`. Esta llamada es de una sola vuelta con la
            herramienta clavada, así que no puede buscar nada: sin la lista
            inventa el id y `crear_pedido` lo rechaza. Probándolo contra cinco
            charlas reales, dos de cinco salieron bien y una inventó
            "box-cookies-edicion-limitada".

            Y va en el mensaje de la extracción y no en el prompt estable
            —donde el catálogo ya está, pero sin ids— porque ahí se pagaría en
            CADA turno del día. Acá se paga en los ~25 rescates diarios.
          */
          content: [
            queDiaEsHoy(),
            INSTRUCCION_DE_EXTRACCION,
            'Los producto_id del catálogo, que es de donde tenés que sacarlos:\n' +
              products.map((p) => `${p.id} = ${p.name} ($${p.price})`).join('\n'),
          ].join('\n\n'),
        },
        ...conversation,
      ],
      // Lo único que cambia respecto de un turno: la herramienta no se elige.
      toolChoice: { type: 'function', function: { name: 'crear_pedido' } },
      maxTokens: 800,
    });
  } catch (err) {
    return vacio((err as Error).message ?? String(err));
  }

  const usage = completion.usage ?? {};
  const costUsd = usage.cost ?? 0;
  const usado = completion.model ?? model;
  const call = completion.choices?.[0]?.message.tool_calls?.find(
    (c) => c.function.name === 'crear_pedido',
  );
  if (!call) {
    return {
      ...vacio('el modelo no llamó crear_pedido pese a tool_choice'),
      costUsd,
      model: usado,
    };
  }
  const parsed = parseArguments(call.function.arguments);
  if (!parsed.ok) return { ...vacio(parsed.error), costUsd, model: usado };
  return { args: parsed.value, costUsd, model: usado, latencyMs: Date.now() - started };
}
