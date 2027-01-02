/**
 * Orquestación: entrada → procesamiento → salida.
 *
 * Dos detalles que cambian mucho la sensación de la conversación:
 *
 *  - DEBOUNCE. La gente escribe "hola" / "queria consultar" / "por una torta" en
 *    tres mensajes seguidos. Responder cada uno es la marca registrada de un
 *    bot. Se espera una ventana corta y se contesta a todo junto.
 *
 *  - MUTEX por conversación. Sin esto, dos mensajes casi simultáneos disparan
 *    dos turnos de modelo en paralelo que se pisan y duplican respuestas.
 *
 * Los dos viven en memoria, y por eso el bot corre en UNA sola instancia. Si
 * alguna vez hay que escalar, el mutex pasa a `pg_advisory_lock` y el debounce a
 * una tabla con `run_after`.
 *
 * `core/` no importa nada de `channels/`: el adapter llega por inyección.
 */

import { diaDichoConElAlias } from '../policies/dias-cerrados.js';
import { fechaLegible } from '../policies/revisiones.js';
import type { ChannelAdapter } from '../types/channel.js';
import type { Repositories } from '../store/repositories.js';
import { bus, log } from '../events/bus.js';
import { config } from '../../config.js';
import type {
  CampaignSku,
  Conversation,
  ConversationMode,
  Order,
  StoredMessage,
} from '../types/domain.js';
import type {
  ChannelId,
  InboundContent,
  InboundMessage,
  OutboundContent,
} from '../types/message.js';
import {
  aliasDeCursos,
  isOutsideBusinessHours,
  nombreDeWhatsApp,
  normalizarNombre,
  seEncargaProducto,
} from '../policies/rules.js';
import { pideElNombre, yaSePidioElNombre } from '../policies/nombres.js';
import { localHour, localToday } from '../store/db.js';
import { agotadosConPrecio, preciosQueNoCoinciden } from '../policies/precios.js';
import { diceQueQuedoReservado, llegoComprobante } from '../policies/comprobantes.js';
import { yaLoDijo } from '../policies/repeticion.js';
import { fotosDeBoxQueFaltan, precioDelDegustacion } from '../policies/fotos-de-box.js';
import { avisaQueLlego, AVISO_DE_LLEGADA, conFotoPegada, RESPUESTA_A_LA_LLEGADA } from '../policies/llegadas.js';
import { preguntaPorUnProducto } from '../policies/foto-de-producto.js';
import { yaDijeronQueEstaListo } from '../policies/listo.js';
import {
  comprometeEncargo,
  cotizaUnEnvioQueNoEsNuestro,
  mandaElUberSinConfirmar,
  RESPUESTA_AL_ENCARGO,
} from '../policies/encargos.js';
import {
  diceQueSigueEsperando,
  esNotaParaSiMismo,
  RESPUESTA_SIN_CONSULTA,
} from '../policies/consultas.js';
import { sacarMalasPalabras } from '../policies/groserias.js';
import { agotadosQueNombra } from '../policies/box-popurri.js';
import {
  daElPedidoPorHecho,
  motivoPedidoViejo,
  pedidoViejoSinStock,
  pagoAlgoAgotado,
  respuestaPedidoViejo,
  type PedidoViejo,
} from '../policies/comprobante-viejo.js';
import { motivoDeLaPromesa, prometeConsultar } from '../policies/promesas.js';
import { afirmaQueQuedoAnotado, motivoDeAnotadoSinPedido } from '../policies/anotado-sin-pedido.js';
import { juntarLosGlobitos } from '../policies/globitos.js';
import {
  corregirAliasInventado,
  corregirElAlias,
  corregirElAliasAlReves,
  diceQueElTitularNoCoincide,
  respuestaTitularNoCoincide,
} from '../policies/alias.js';
import {
  atribuyeAlBoxLoQueNoTiene,
  MOTIVO_BOX_INVENTADO,
  TEXTO_LO_CHEQUEO,
} from '../policies/descripciones.js';
import {
  elComprobanteEntroRecien,
  hablaDelMicroondas,
  tipDeCookies,
  yaMandamosElTip,
} from '../policies/cookies.js';
import { extraerPedido } from '../agent/brain.js';
import {
  contextoDeCadete,
  ofreceCadeteDeMas,
} from '../policies/cadete.js';
import {
  cobraLoQueNoHay,
  ofreceLoQueNoHay,
  TEXTO_STOCK_A_CHEQUEAR,
  vaACobrar,
} from '../policies/stock.js';
import {
  afirmaQueYaSalio,
  comprometeNuestroCadete,
  elLocalHabloDelEnvio,
  prometeEnvioGratis,
  TEXTO_ENVIO_SE_COBRA,
  TEXTO_NO_SE_SI_SALIO,
} from '../policies/envios.js';
import { renderQuickReply } from '../agent/persona.js';
import { runTurn } from '../agent/brain.js';
import { executeTool, type ToolContext } from '../agent/tools.js';
import { ingest } from './ingress.js';
import { route } from './router.js';
import { deliver, typingDelay } from './egress.js';

export type AdapterResolver = (channel: ChannelId) => ChannelAdapter | undefined;

/**
 * Ventana de espera para juntar mensajes seguidos del mismo cliente, cuando
 * todavía no se leyó la configuración.
 *
 * Es solo el respaldo: el valor que manda es `esperaMs` de Ajustes.
 */
const ESPERA_POR_DEFECTO = 4000;

/*
  Adjuntos entrantes que se bajan y se guardan.

  Están los tres que el local necesita mirar: la foto del comprobante, el PDF de
  una transferencia, y el audio de quien prefiere hablar antes que escribir. NO
  están el video ni el sticker, y es a propósito: el sticker no aporta nada y un
  video de 8 MB por mensaje llena la base rápido, que en esta instalación es un
  Postgres chico y compartido. El día que haga falta, se agregan acá.
*/
type AdjuntoGuardable = Extract<InboundContent, { kind: 'image' | 'document' | 'audio' }>;

const seGuarda = (c: InboundContent): c is AdjuntoGuardable =>
  c.kind === 'image' || c.kind === 'document' || c.kind === 'audio';

/*
  Techo por archivo. WhatsApp acepta documentos de hasta 100 MB: sin tope, uno
  solo entra a memoria y después a una columna de Postgres. Ocho megas cubren
  cualquier comprobante y cualquier audio largo.
*/
const MAX_ADJUNTO_BYTES = 8 * 1024 * 1024;

/*
  Techo diario por charla. Un comprobante pesa menos de un mega, así que veinte
  son un día muy cargado de una clienta muy indecisa. Pasado eso, el que manda ya
  no está mandando comprobantes.
*/
const MAX_ADJUNTOS_POR_CHARLA_DIA = 20 * 1024 * 1024;

/*
  Descargas simultáneas. Cada una tiene el archivo entero en memoria mientras
  dura, así que el peor caso de RAM es este número por el tope de arriba.
*/
const MAX_DESCARGAS_A_LA_VEZ = 3;
/** Cuánto espera su turno un adjunto cuando llegan varios juntos. */
const ESPERA_DE_DESCARGA_MS = 2 * 60_000;

/**
 * Cuánto se queda callada una alerta que una persona apagó a mano.
 *
 * Doce horas: cubre el día de trabajo entero (abren 8, cierran 21:30), así que
 * un comprobante que apagaron a la mañana no vuelve a la tarde por lo mismo.
 * Y no cubre el día siguiente, que es cuando una transferencia nueva sí tiene
 * que avisar aunque el texto del motivo sea idéntico.
 */
const SILENCIO_TRAS_APAGARLA_MS = 12 * 60 * 60 * 1000;

/*
  Tipos que se guardan tal cual. Cualquier otra cosa queda como binario a secas.

  El tipo lo declara quien manda el mensaje, no nosotros, y estos archivos se
  sirven desde nuestro dominio. Sin esta lista, alguien puede mandar un archivo
  diciendo que es `text/html` o `image/svg+xml` —un SVG puede traer script— y
  quedarse con una página ejecutable alojada en el dominio del bot. Guardarlo como
  binario lo vuelve inofensivo: el navegador lo baja en vez de abrirlo.
*/
const TIPOS_CONOCIDOS = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
  'application/pdf',
  'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/wav', 'audio/webm',
]);

/** El tipo declarado, si lo conocemos; si no, binario a secas. */
const tipoSeguro = (declarado: string | undefined): string => {
  const limpio = (declarado ?? '').split(';')[0].trim().toLowerCase();
  return TIPOS_CONOCIDOS.has(limpio) ? limpio : 'application/octet-stream';
};

interface SendOptions {
  author: 'bot' | 'human' | 'system';
  intent?: string;
  handler?: string;
  quickReplyKey?: string;
  metrics?: Parameters<typeof deliver>[0]['metrics'];
  humanize?: boolean;
}

/** Media hora entre intentos de rescate en la misma charla. */
const REINTENTO_DE_CARGA_MS = 30 * 60 * 1000;
/** Cuánto vale un alias ya dicho para tomar una foto como comprobante. */
const ALIAS_VIGENTE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Cuánto para atrás mira el arranque. Un reinicio tarda segundos y uno del
 * servidor, un minuto. Más largo volvería sobre charlas que se cerraron solas
 * con un "gracias" al que el bot decidió no contestar.
 */
const RETOMAR_MINUTOS = 10;

export class Pipeline {
  #repos: Repositories;
  #resolve: AdapterResolver;
  #pending = new Map<string, NodeJS.Timeout>();
  #running = new Set<string>();
  /** El proceso se está apagando. Ver `apagar`. */
  #cerrando = false;
  #errorStreak = new Map<string, number>();
  /*
    Último mensaje entrante que un turno ya LEYÓ y contestó, por conversación.
    No necesita limpieza: una entrada vieja solo puede volver a coincidir con el
    mismo id de mensaje, y ese id no vuelve a llegar nunca. Crece como
    #errorStreak y por la misma razón: el bot corre en una sola instancia. Cuando
    haya que escalar, esto se muda a una columna junto con el mutex.
  */
  #answered = new Map<string, string>();
  /*
    Conversaciones que tienen que correr un turno aunque el último entrante ya
    esté contestado: el equipo respondió una consulta y el bot le debe esa
    respuesta al cliente. Es un permiso y no un borrado de la marca porque el
    turno que estaba en vuelo la reescribe al terminar, y ahí el permiso se
    perdía sin que nadie se enterara.
  */
  #forzar = new Set<string>();
  /*
    Cuándo el operador devolvió cada charla al bot. Vive en memoria por la misma
    razón que #answered y #errorStreak: el bot corre en una sola instancia. Se
    compara contra el arranque del turno, para que un turno que ya estaba en
    vuelo no le pise la decisión al operador.
  */
  #devueltaAlBot = new Map<string, number>();

  /*
    Cuándo ESCRIBIÓ una persona del local, que no es lo mismo que cuándo tomó la
    charla. El panel deja escribir sin tomarla —lo dice el propio cuadro de
    texto— y es lo que hacen todo el tiempo: contestan con un mensaje rápido y
    siguen. Ver el descarte del final del turno.
  */
  #contestoUnaPersona = new Map<string, number>();
  /*
    Cuándo una persona TOMÓ cada charla. El espejo de #devueltaAlBot, y hace
    falta por lo mismo: el modo se lee al arrancar el turno, y entre eso y la
    respuesta pasan varios segundos —el modelo, hasta seis rondas de
    herramientas, y el tipeo simulado—. Si en el medio alguien aprieta "Tomar
    yo", el turno viejo termina y contesta igual.

    Del local: "cuando ponemos tomar yo es como que tiene un delay y sigue
    respondiendo, y recién a lo segundo deja de responder". No era un delay: era
    la respuesta que ya estaba en el horno.
  */
  #tomadaPorPersona = new Map<string, number>();
  /** Descargas de adjuntos en vuelo. Ver MAX_DESCARGAS_A_LA_VEZ. */
  #bajando = 0;

  constructor(repos: Repositories, resolveAdapter: AdapterResolver) {
    this.#repos = repos;
    this.#resolve = resolveAdapter;
  }

  /**
   * ¿Ya guardamos el id de la cuenta de WhatsApp en esta vida del proceso?
   *
   * En memoria y no en la base: `handleInbound` corre para CADA mensaje que
   * entra, y leer los ajustes en cada uno para comparar una cadena que no
   * cambia nunca sería un viaje a la base por mensaje.
   */
  #cuentaDeWhatsappGuardada = false;

  /** Punto de entrada único desde cualquier canal. */
  async handleInbound(inbound: InboundMessage): Promise<void> {
    const result = await ingest(this.#repos, inbound);
    if (!result) return;

    /*
      EL ID DE LA CUENTA SE GUARDA SOLO.

      Meta lo manda en cada webhook y hace falta para leer cuánto está
      cobrando. Se guarda la primera vez que se ve y nunca más: así nadie
      tiene que configurarlo, y si algún día cambia la cuenta se actualiza
      con el primer mensaje que entre después.

      Que falle no puede tumbar un mensaje entrante, así que se traga el
      error: es un dato de más.
    */
    const cuenta = inbound.ref.businessAccountId;
    if (cuenta && !this.#cuentaDeWhatsappGuardada) {
      this.#cuentaDeWhatsappGuardada = true;
      void (async () => {
        try {
          const ajustes = await this.#repos.settings.read();
          if (ajustes.whatsappAccountId !== cuenta) {
            await this.#repos.settings.write({ whatsappAccountId: cuenta });
            log('info', `Cuenta de WhatsApp Business guardada: ${cuenta}`);
          }
        } catch (err) {
          log('warn', 'No pude guardar el id de la cuenta de WhatsApp', err);
        }
      })();
    }

    /*
      Un reintento de la plataforma sobre algo que ya teníamos guardado.

      No se vuelve a guardar ni se vuelve a rutear, pero SÍ se reprograma el
      turno. Desde que el webhook contesta 500 cuando algo falla, un reintento
      puede estar tapando un hueco nuestro: el mensaje se guardó y el proceso se
      cayó antes de programar la respuesta, y sin esto quedaba en la bandeja sin
      que el bot lo contestara nunca.

      Programar de más es gratis: el turno se saltea solo si el último entrante
      ya fue contestado, y en ese caso deja un "Turno omitido" en el log.
    */
    if (result.duplicado) {
      const { esperaMs } = await this.#repos.settings.read();
      this.#scheduleAgentTurn(result.conversation.id, esperaMs);
      return;
    }

    const { conversation, stored } = result;

    /*
      Sin await: la descarga no tiene que demorar ni la respuesta del bot ni el
      200 que el canal está esperando.
    */
    void this.#guardarAdjunto(conversation, stored);
    void this.#avisarSiEsComprobante(conversation, stored);
    void this.#avisarSiLlego(conversation, stored);
    await this.#atender(conversation, stored);
  }

  /** Decide qué hacer con un mensaje ya guardado: nada, un rápido o el modelo. */
  async #atender(conversation: Conversation, stored: StoredMessage): Promise<void> {
    // `payload` viene de una columna jsonb: ya es un objeto, no hay que parsearlo.
    const content = (stored.payload ?? { kind: 'text', text: '' }) as InboundContent;
    const decision = await route({ repos: this.#repos, conversation, content });

    if (decision.kind === 'ignore') {
      log('info', `Sin respuesta automática (${conversation.id}): ${decision.reason}`);
      return;
    }

    const adapter = this.#resolve(conversation.channel);
    if (adapter?.markRead && stored.channelMessageId) {
      adapter
        .markRead(stored.channelMessageId, {
          channel: conversation.channel,
          externalId: conversation.externalId,
        })
        .catch(() => undefined);
    }

    if (decision.kind === 'quick-reply') {
      const [settings, products] = await Promise.all([
        this.#repos.settings.read(),
        this.#repos.products.list(),
      ]);
      const text = renderQuickReply(decision.quickReply.body, settings, products);
      await this.#repos.quickReplies.countUse(decision.quickReply.key);
      /*
        Este entrante ya quedó contestado. No se cancela el timer pendiente: si
        llega un mensaje NUEVO, ese turno tiene que correr igual.
      */
      this.#answered.set(conversation.id, stored.id);
      await this.#send(conversation.id, [{ kind: 'text', text }], {
        author: 'bot',
        intent: 'mensaje_rapido',
        handler: 'quick-reply',
        quickReplyKey: decision.quickReply.key,
      });
      return;
    }

    const { esperaMs } = await this.#repos.settings.read();
    this.#scheduleAgentTurn(conversation.id, esperaMs);
  }

  /**
   * Marca la charla cuando entra una foto y hay algo esperando que se pague.
   *
   * El bot no ve la imagen y no puede decir si eso es de verdad un comprobante
   * ni si el monto está bien: eso lo mira una persona y lo confirma con el
   * botón del panel. Pero hasta acá el aviso no existía: la foto entraba, el
   * bot contestaba "lo estamos chequeando", y la conversación quedaba igual que
   * cualquier otra. Si nadie la abría, el pedido se quedaba en borrador y la
   * plata sin registrar — o peor, salía sin que nadie hubiera mirado nada.
   *
   * No toca el modo: el bot sigue atendiendo. Lo único que hace es prender la
   * marca de atención, que es lo que ordena la bandeja.
   */
  /**
   * Alguien está esperando en la puerta AHORA.
   *
   * Va aparte del turno del bot y no espera a que termine: el bot puede tardar
   * quince segundos en contestar, y son quince segundos de un chofer parado. La
   * alerta tiene que estar en el panel antes que la respuesta.
   *
   * NO le saca la charla al bot ni le pisa el mensaje: el bot contesta lo suyo y
   * además queda encendida la alerta, que es lo único que hace que alguien mire.
   *
   * Ver core/policies/llegadas.ts para los patrones y la medición.
   */
  async #avisarSiLlego(conversation: Conversation, stored: StoredMessage): Promise<void> {
    if (stored.contentKind !== 'text' || !avisaQueLlego(stored.text)) return;
    try {
      const recientes = await this.#repos.messages.history(conversation.id, 8);
      if (!avisaQueLlego(stored.text, conFotoPegada(recientes, stored.createdAt))) return;
      /*
        No se pisa una alerta que ya está encendida por otra cosa: si hay una
        consulta abierta o un comprobante sin confirmar, ese motivo importa
        igual y reemplazarlo perdería información. La charla ya está marcada, que
        es lo que hace falta para que alguien la mire.
      */
      const actual = await this.#repos.conversations.get(conversation.id);
      if (actual?.needsAttention) return;

      await this.#repos.conversations.setAttention(conversation.id, true, AVISO_DE_LLEGADA);
      const refrescada = await this.#repos.conversations.get(conversation.id);
      if (refrescada) bus.emit({ type: 'conversation', conversation: refrescada });
      log('info', `Avisan que llegaron (${conversation.id}): "${stored.text.slice(0, 80)}"`);
    } catch (err) {
      // Un aviso que no sale no puede tumbar el mensaje entrante.
      log('warn', `No pude marcar la llegada (${conversation.id})`, String(err));
    }
  }

  /**
   * Cuánto espera antes de volver a intentar el rescate en la misma charla.
   *
   * Si el primer intento no pudo cargarlo, la segunda y la tercera foto no van a
   * poder tampoco: lo que falta es un dato que no está en la charla. Sin esto,
   * tres fotos seguidas serían tres llamadas al modelo para el mismo nada.
   */
  #cargaForzada = new Map<string, number>();

  /**
   * EL PEDIDO SE CARGA SOLO CUANDO ENTRA EL COMPROBANTE.
   *
   * Cargar el pedido dejó de depender de que el modelo se acuerde. Medido: el
   * jueves con el modelo grande el bot cargaba 36 de 51 ventas; con el chico bajó
   * a 10 de 47, y un viernes SIETE ventas quedaron cobradas y sin registrar en
   * ningún lado. Del local: "toma pedidos y confirma comprobantes, no te hace el
   * pedido al costado".
   *
   * POR QUÉ ACÁ Y NO CUANDO SE PASA EL ALIAS, que era la idea obvia: el alias
   * llega mientras el modelo está cerrando la venta y obligaría a frenar un
   * mensaje ya escrito. El comprobante llega tres minutos después, cuando ya no
   * hay nada que negociar y la plata YA está. Y las tres condiciones ya eran
   * código probado: entró una imagen, alguien de este lado pasó el alias antes,
   * no hay ningún pedido en la charla.
   *
   * NO SALE NINGÚN MENSAJE. Por eso las cuatro guardas que impiden CONFIRMAR —la
   * torta, el desayuno agotado, el desayuno de noche, el horario de pedidos— se
   * saltean con `forzado`: existen para que el bot no le diga que sí a alguien, y
   * acá no se le dice nada a nadie. La alternativa a registrar una torta de
   * $50.000 ya transferida es no registrarla.
   *
   * El piso es el comportamiento de hoy: si algo falla, queda el cartel de
   * siempre pidiendo que la carguen a mano.
   */
  async #cargarElPedidoDelComprobante(conversation: Conversation): Promise<Order | null> {
    const ultimo = this.#cargaForzada.get(conversation.id) ?? 0;
    if (Date.now() - ultimo < REINTENTO_DE_CARGA_MS) return null;
    this.#cargaForzada.set(conversation.id, Date.now());

    try {
      const contact = conversation.contactId
        ? await this.#repos.contacts.get(conversation.contactId)
        : null;
      if (!contact) return null;

      const [settings, history, products, quickReplies] = await Promise.all([
        this.#repos.settings.read(),
        this.#repos.messages.history(conversation.id, 30),
        this.#repos.products.list(),
        this.#repos.quickReplies.list(),
      ]);

      const extraido = await extraerPedido({ settings, history, products, quickReplies });
      if (!extraido.args) {
        log(
          'info',
          `No pude armar el pedido del comprobante (${conversation.id}): ${extraido.error}`,
        );
        return null;
      }

      /*
        SE RELEE JUSTO ANTES DE CARGAR, y hace falta: entre la llamada al modelo y
        este punto pasan unos segundos, y en ese hueco una persona del local puede
        haberlo cargado a mano. Un pedido cargado por una persona tiene
        `createdBy: human`, así que la fusión de `crear_pedido` no lo ve y se
        insertaría un duplicado.
      */
      const ahora = await this.#repos.orders.list({
        conversationId: conversation.id,
        vigentes: true,
        limit: 5,
      });
      if (ahora.some((o) => o.status !== 'cancelado')) {
        log('info', `Alguien cargó el pedido mientras lo armaba (${conversation.id})`);
        return null;
      }

      const effects: ToolContext['effects'] = {};
      const resultado = await executeTool(
        'crear_pedido',
        extraido.args,
        {
          repos: this.#repos,
          conversation,
          contact,
          settings,
          effects,
          forzado: true,
        } as ToolContext,
      );

      if (!resultado.ok || !effects.createdOrder) {
        log(
          'info',
          `El rescate del comprobante no cargó nada (${conversation.id}): ` +
            `${resultado.ok ? 'sin pedido' : resultado.error}`,
        );
        return null;
      }

      const pedido = effects.createdOrder;
      log(
        'warn',
        `PEDIDO RESCATADO DEL COMPROBANTE (${conversation.id}): #${pedido.number}, ` +
          `$${pedido.total}, ${pedido.items.length} ítem(s), ${extraido.latencyMs} ms, ` +
          `$${extraido.costUsd.toFixed(4)}`,
      );
      bus.emit({ type: 'order', order: pedido });
      return pedido;
    } catch (err) {
      log(
        'error',
        `El rescate del comprobante falló (${conversation.id}): ${(err as Error).message}`,
      );
      return null;
    }
  }

  async #pedidoViejo(conversationId: string): Promise<PedidoViejo | null> {
    const [pedidos, products] = await Promise.all([
      this.#repos.orders.list({ conversationId, limit: 5 }),
      this.#repos.products.list(),
    ]);
    return pagoAlgoAgotado(pedidos, products) ?? pedidoViejoSinStock(pedidos, products);
  }

  async #avisarSiEsComprobante(
    conversation: Conversation,
    stored: StoredMessage,
  ): Promise<void> {
    const contenido = stored.payload as InboundContent | null;
    // Un audio no es un comprobante, y un sticker menos.
    if (!contenido || (contenido.kind !== 'image' && contenido.kind !== 'document')) return;
    // "[foto de un box] De este tenés?" (Nano, 30/12) no es una transferencia.
    if (preguntaPorUnProducto(stored.text)) return;

    try {
      /*
        Solo se avisa si hay algo esperando plata. Una foto suelta —la torta que
        vio en Instagram, la referencia de un color— no tiene por qué interrumpir
        a nadie, y avisar por todas es la forma de que dejen de mirar los avisos.
      */
      const [pedidos, inscripciones] = await Promise.all([
        this.#repos.orders.list({ conversationId: conversation.id, vigentes: true, limit: 5 }),
        this.#repos.courses.pendientesDePagoEn(conversation.id),
      ]);

      let pedidoSinCobrar = pedidos.find(
        (p) => p.status !== 'cancelado' && p.total > 0 && p.paid < p.total,
      );
      const inscripcion = inscripciones[0];

      /*
        El tercer caso, y es el que faltaba: llegó una foto, se había pasado el
        alias, y NO hay ningún pedido ni inscripción a la que colgarla.

        Era el agujero exacto: el aviso estaba apagado justo en las charlas
        rotas. Si la venta la cerró una persona en el chat, o si el bot dijo
        "anotado" sin llamar a la herramienta, no hay fila esperando plata — y
        entonces el comprobante entraba en silencio y la venta no aparecía en
        ningún lado. Se descubrieron a mano, revisando: en diez días había diez
        ventas cobradas y varias ya entregadas sin registrar.

        Por qué el alias y no un precio: se midió contra las diez ventas reales
        y las seis fotos que no eran comprobantes. El alias acertó las nueve que
        podía acertar y no se encendió ni una vez de más. El precio también
        acertaba nueve, pero se prendía con dos fotos que no eran comprobantes
        —el bot pasa listas de precios todo el tiempo—, y un aviso que se
        enciende de gusto es un aviso que dejan de mirar.

        La que no alcanza a agarrar es la venta que se tomó fuera de esta
        charla: si el alias nunca se dijo acá, no hay señal. Para esa está el
        botón de cargar el pedido a mano.
      */
      let ventaSinFila = false;
      if (!pedidoSinCobrar && !inscripcion) {
        ventaSinFila = await this.#pasamosElAlias(conversation.id, stored.id);
        if (!ventaSinFila) return;
      }

      /*
        ANTES DE ESCRIBIR EL CARTEL, INTENTAR CARGARLO.

        Hasta acá el código ya sabía todo lo que hacía falta —entró un
        comprobante, se había pasado el alias, no hay ningún pedido— y lo único
        que hacía era escribir un cartel pidiéndole a una persona que lo cargara
        a mano. Ver `#cargarElPedidoDelComprobante`.
      */
      const rescatado = ventaSinFila
        ? await this.#cargarElPedidoDelComprobante(conversation)
        : null;
      if (rescatado) {
        pedidoSinCobrar = rescatado;
        ventaSinFila = false;
      }
      // Pagó algo de otro día que ya no hay: el cartel lo dice. Ver comprobante-viejo.ts.
      const viejo =
        ventaSinFila || pedidoSinCobrar ? await this.#pedidoViejo(conversation.id) : null;

      /*
        EL AVISO DICE CÓMO SALE EL PEDIDO.

        Confirmar el pago es el único momento en que una persona del local mira
        un pedido que va a salir en el Uber del cliente: la dirección no se pasa
        hasta que alguien marca la plata, y sin dirección no hay Uber. O sea que
        este aviso ES el punto de control, aunque no lo pareciera.

        Lo que le faltaba era decirlo. Decía "mirá la transferencia y confirmá el
        pago" y nada más, así que se confirmaba sin registrar que en veinte
        minutos iba a haber un chofer en la puerta. El local lo preguntó
        derecho: "para que los trabajadores no se den con sorpresa de envíos de
        Ubers que ellos ni se enteran".

        Con nuestro cadete también importa, y por el otro motivo: ahí el que
        tiene que salir es alguien del local.
      */
      const comoSale = (o: { deliveryMode: string; deliveryTime: string | null }): string => {
        const cuando = o.deliveryTime ? ` (${o.deliveryTime})` : '';
        if (o.deliveryMode === 'uber-cliente') {
          return ` SALE EN UN UBER QUE MANDA ELLA${cuando}: apenas confirmes, le pasamos la ` +
            'dirección y el chofer viene. Tenelo listo.';
        }
        if (o.deliveryMode === 'cadete-miska') {
          return ` VA CON NUESTRO CADETE${cuando}.`;
        }
        return ` LO RETIRA ELLA por el local${cuando}.`;
      };

      /*
        EL BOX DE UNA CAMPAÑA LO CARGA UNA PERSONA EN EL SISTEMA DEL LOCAL.

        Es lo que se hacía con el del Día de la Madre y se fue cuando se borró
        esa campaña. Agus, el 27 de octubre, con el Box Halloween: "le pasás la
        info, la gente manda el comprobante, los datos, y ahí ya contesta
        'perfecto, el viernes 30 te esperamos para retirar del local'. Y ahí
        que ya diga atención humano porque los chicos tienen que cargar ese
        pedido".

        Ahora no depende de una campaña con nombre propio: vale para cualquier
        caja de una campaña activa. Cuando la campaña termina o se apaga, esto
        se apaga solo.
      */
      const caja = await this.#cajaDeCampania(conversation.id, pedidoSinCobrar);

      const motivo = caja
        ? `[${caja.name}] Llegó el comprobante de un ${caja.name}. Confirmá la transferencia` +
          (pedidoSinCobrar ? ` del pedido #${pedidoSinCobrar.number}` : '') +
          ' y cargalo en el sistema de ustedes con nombre y apellido, DNI y celular (están en ' +
          'la charla; si falta alguno, el bot ya se lo pidió).' +
          (pedidoSinCobrar?.deliveryDate
            ? ` Lo retira el ${pedidoSinCobrar.deliveryDate}` +
              `${pedidoSinCobrar.deliveryTime ? ` (${pedidoSinCobrar.deliveryTime})` : ''}.`
            : '')
        : pedidoSinCobrar
        ? // Una imagen puede ser una captura de Instagram (31/12): el bot no la ve, así que no lo asegura.
          (contenido.kind === 'image'
            ? '[comprobante] Mandó una imagen: si es el comprobante, confirmá el pago del pedido '
            : '[comprobante] Mirá la transferencia y confirmá el pago del pedido ') +
          `#${pedidoSinCobrar.number}. Está en ${pedidoSinCobrar.paid} de ${pedidoSinCobrar.total}, ` +
          'y hasta que no lo confirmes ella queda esperando.' +
          comoSale(pedidoSinCobrar)
        : inscripcion
          ? `[comprobante] Mirá la transferencia y confirmá la inscripción de ` +
            `${inscripcion.fullName}, que está pendiente de pago.`
          : viejo
            ? motivoPedidoViejo(viejo)
            : (contenido.kind === 'image'
                ? '[comprobante] Mandó una imagen después del alias: si es la transferencia, cargá este ' +
                  'pedido con el botón de la ficha, porque '
                : '[comprobante] Cargá este pedido con el botón de la ficha: mandó la transferencia y ') +
              'no hay ningún pedido cargado en esta charla. Si no, queda cobrado y sin ' +
              'registrar en ningún lado.';

      /*
        LA MISMA ALERTA, APAGADA A MANO, NO VUELVE SOLA.

        El local: "cuando ponemos devolver al bot sigue apareciendo que necesita
        humano, como que no se destraba". El botón funcionaba; lo que pasaba es
        que esta alerta se vuelve a encender con cada imagen que manda el
        cliente, y `ventaSinFila` sigue siendo cierto mientras nadie cargue el
        pedido. La apagaban, llegaba la segunda foto —el comprobante de vuelta,
        una captura del pedido, la foto de la puerta— y volvía idéntica.

        Medido sobre tres días de producción: 155 avisos en 116 charlas, y 32 de
        esas charlas lo recibieron dos veces o más. Una lo recibió cinco.

        Se compara el motivo COMPLETO, no solo que esté apagada. Si aparece un
        pedido y ahora hay que confirmar un pago, el texto cambia y eso sí es
        información nueva: vuelve a sonar. Y se acota a doce horas para que el
        comprobante de pasado mañana no herede el silencio de hoy.
      */
      const alDia = await this.#repos.conversations.get(conversation.id);
      const apagadaHace = alDia?.attentionClearedAt
        ? Date.now() - Date.parse(alDia.attentionClearedAt)
        : Infinity;
      if (alDia?.attentionClearedReason === motivo && apagadaHace < SILENCIO_TRAS_APAGARLA_MS) {
        log(
          'info',
          `Comprobante repetido (${conversation.id}): ya apagaron este aviso, no insisto.`,
        );
        return;
      }

      await this.#repos.conversations.setAttention(conversation.id, true, motivo);
      const refrescada = await this.#repos.conversations.get(conversation.id);
      if (refrescada) bus.emit({ type: 'conversation', conversation: refrescada });
      log('info', `Comprobante a la vista (${conversation.id}): ${motivo}`);
    } catch (err) {
      // Que falle el aviso no puede tumbar el mensaje, que ya está guardado.
      log('error', `No pude marcar el comprobante de ${conversation.id}`, err);
    }
  }

  /**
   * Si la charla es por una caja de una campaña activa, cuál.
   *
   * Con pedido, manda lo que dice el pedido y nada más. La charla no alcanza:
   * cuando preguntan por Halloween el bot presenta los dos box, y alguien que
   * terminó comprando el Box cookies Halloween ya leyó "Box Halloween" arriba.
   * Sin pedido —el comprobante llegó antes de que se cargara— se mira la
   * charla, que es lo único que hay.
   */
  async #cajaDeCampania(
    conversationId: string,
    pedido: Order | undefined,
  ): Promise<CampaignSku | null> {
    const campanias = await this.#repos.campaigns.listActive();
    if (!campanias.length) return null;
    const cajas = (await Promise.all(campanias.map((c) => this.#repos.campaigns.skus(c.id))))
      .flat()
      .map((sku) => ({ sku, clave: normalizarNombre(sku.name) }))
      .filter((c) => c.clave.length >= 4);
    if (!cajas.length) return null;

    const texto = pedido
      ? pedido.items.map((i) => normalizarNombre(i.description)).join(' | ')
      : (await this.#repos.messages.history(conversationId, 30))
          .map((m) => normalizarNombre(m.text ?? ''))
          .join(' | ');
    return cajas.find((c) => texto.includes(c.clave))?.sku ?? null;
  }

  /**
   * ¿Le pasamos el alias a esta persona antes de que mandara esto?
   *
   * Es la señal de "acá se estaba por cobrar". Mira los salientes, sean del bot
   * o de una persona del local —las ventas que cierra el equipo a mano son
   * justamente la mitad de los casos que se perdían—, y solo los anteriores al
   * mensaje que llegó, para que el propio "gracias, lo chequeamos" no cuente.
   *
   * Los dos alias, el de pedidos y el de cursos. Con un piso de cuatro letras
   * para no buscar una cadena tan corta que aparezca sola en cualquier texto.
   *
   * Treinta mensajes de memoria, y no es una corazonada: se midió contra las
   * dieciséis charlas reales. Con 20 se pierden dos ventas; con 30 se pierde
   * una sola, y estirarlo a 40, 60 o 100 no recupera ninguna más. Es la rodilla
   * de la curva. La que no se agarra con ninguna ventana es la venta que se
   * tomó fuera de esta charla —ahí el alias no se dijo nunca acá—, y para esa
   * está el botón de cargar el pedido a mano.
   */
  async #pasamosElAlias(conversationId: string, hastaMensajeId: string): Promise<boolean> {
    const settings = await this.#repos.settings.read();
    const alias = [settings.transferAlias, settings.transferAliasCursos]
      .map((a) => a?.trim().toLowerCase())
      .filter((a): a is string => Boolean(a) && a!.length >= 4);
    if (!alias.length) return false;

    const previos = await this.#repos.messages.history(conversationId, 30);
    const corte = previos.findIndex((m) => m.id === hastaMensajeId);
    const anteriores = corte >= 0 ? previos.slice(0, corte) : previos;

    // Un alias de hace meses no cobra nada (Nano, 30/12). En 120 días, casi todos los comprobantes llegan en la hora.
    const desde = Date.now() - ALIAS_VIGENTE_MS;
    return anteriores.some(
      (m) =>
        m.direction === 'out' &&
        Date.parse(m.createdAt) >= desde &&
        alias.some((a) => m.text.toLowerCase().includes(a)),
    );
  }

  /**
   * Baja el adjunto de un mensaje entrante y lo deja guardado con dirección propia.
   *
   * Va SUELTO, después de guardar el mensaje, y no adentro del ingreso. El motivo
   * es lo que se ve: el mensaje aparece en la bandeja al instante y la foto se
   * suma un segundo después. Metido en el ingreso, cada comprobante le sumaba la
   * descarga entera al tiempo que tarda el bot en contestar.
   *
   * Que el panel se entere sale gratis: ya recarga la charla con cada evento de
   * mensaje, así que volver a emitir el mismo mensaje corregido alcanza para que
   * la imagen aparezca sola, sin tocar nada del lado del navegador.
   */
  async #guardarAdjunto(conversation: Conversation, stored: StoredMessage): Promise<void> {
    const contenido = stored.payload as InboundContent | null;
    if (!contenido || !seGuarda(contenido) || !contenido.mediaId) return;
    // Ya lo bajamos antes: un reintento de webhook no vuelve a pagar la descarga.
    if (contenido.url) return;

    /*
      Todo lo que sigue termina, sí o sí, dejando escrito cómo terminó: con la
      dirección del archivo o con el motivo por el que no está. Que quede sin
      ninguna de las dos cosas es peor que cualquiera de las dos, porque la
      burbuja dice "bajando el archivo…" y no lo desdice nunca: un comprobante
      que se perdió se ve igual que uno que está por aparecer, y el operador
      espera algo que no va a llegar.
    */
    const fracaso = async (motivo: string, err?: unknown) => {
      log('error', `Adjunto no guardado (${conversation.id}): ${motivo}`, err);
      const marcado = await this.#repos.messages
        .setPayload(stored.id, { ...contenido, mediaError: motivo })
        .catch(() => null);
      if (marcado) {
        bus.emit({ type: 'message', conversationId: conversation.id, message: marcado });
      }
    };

    const adapter = this.#resolve(conversation.channel);
    if (!adapter?.downloadMedia) {
      return fracaso(`el canal ${conversation.channel} no sabe bajar adjuntos`);
    }

    /*
      Sin PUBLIC_URL la dirección quedaría relativa, y esto lo abre el navegador
      del panel, que está en otro dominio. Mejor no guardar nada que guardar un
      link roto.
    */
    const base = config.publicUrl.replace(/\/$/, '');
    if (!base) return fracaso('falta PUBLIC_URL en el servidor');

    /*
      Techo diario por charla. El tope por archivo limita el tamaño de cada uno,
      no cuántos: sin esto, cualquiera que tenga el número del local puede mandar
      archivos hasta llenar la base. Un comprobante honesto pesa menos de un mega,
      así que el techo solo lo toca quien está haciendo otra cosa.
    */
    /*
      Y un techo de descargas simultáneas. Cada una tiene el archivo entero en
      memoria: sin esto, veinte mensajes con foto a la vez son veinte buffers.

      La que no entra ESPERA SU TURNO. Antes se descartaba, y de ocho fotos que una
      clienta mandó juntas el 2/1 se perdieron dos (38 adjuntos desde septiembre).
      Esperar no ocupa memoria: el archivo se pide recién cuando le toca.
    */
    const limite = Date.now() + ESPERA_DE_DESCARGA_MS;
    while (this.#bajando >= MAX_DESCARGAS_A_LA_VEZ) {
      if (Date.now() >= limite) return fracaso('había demasiadas descargas juntas');
      await new Promise((listo) => setTimeout(listo, 250));
    }
    this.#bajando += 1;

    try {
      // Se mira con el turno en la mano, así cuenta lo que se guardó mientras esperaba.
      const yaGuardado = await this.#repos.media.bytesRecientesDe(conversation.id).catch(() => 0);
      if (yaGuardado >= MAX_ADJUNTOS_POR_CHARLA_DIA) {
        return await fracaso('esta charla ya mandó demasiados archivos hoy');
      }

      /*
        Un intento más si el primero se cae.

        No es prolijidad: la dirección del archivo en WhatsApp dura cinco minutos
        y la de Telegram una hora, así que no hay una segunda oportunidad más
        tarde. Un tropiezo de red de un segundo pierde el comprobante para
        siempre, y el cliente ya lo mandó y no lo va a volver a mandar.

        Dos intentos y basta: si el archivo es demasiado grande o el canal dice
        que no existe, insistir no lo va a arreglar y solo demora el aviso.
      */
      let archivo;
      try {
        archivo = await adapter.downloadMedia(contenido.mediaId, MAX_ADJUNTO_BYTES);
      } catch (primerIntento) {
        log('warn', `Reintentando la descarga del adjunto (${conversation.id})`, primerIntento);
        await new Promise((listo) => setTimeout(listo, 3000));
        archivo = await adapter.downloadMedia(contenido.mediaId, MAX_ADJUNTO_BYTES);
      }

      if (archivo.data.length > MAX_ADJUNTO_BYTES) {
        // El canal no declaró el tamaño y resultó ser más grande de lo que entra.
        throw new Error(`pesa ${archivo.data.length} bytes y el tope es ${MAX_ADJUNTO_BYTES}`);
      }

      const { id } = await this.#repos.media.insert({
        mimeType: tipoSeguro(contenido.mimeType ?? archivo.mimeType),
        filename:
          ('filename' in contenido ? contenido.filename : undefined) ?? archivo.filename ?? null,
        bytes: archivo.data,
        origin: 'cliente',
        conversationId: conversation.id,
      });

      const corregido = await this.#repos.messages.setPayload(stored.id, {
        ...contenido,
        url: `${base}/media/${id}`,
      });
      if (corregido) {
        bus.emit({ type: 'message', conversationId: conversation.id, message: corregido });
      }
      log('info', `Adjunto guardado (${contenido.kind}, ${archivo.data.length} bytes)`);
    } catch (err) {
      /*
        Que no se pueda bajar el archivo no puede tumbar la conversación: el
        mensaje ya está guardado y el bot ya va a contestar igual.
      */
      await fracaso('no se pudo bajar del canal', err);
    } finally {
      this.#bajando -= 1;
    }
  }

  /**
   * Borra los adjuntos de clientes que ya vencieron.
   *
   * Se llama al arrancar y una vez por día. Vive acá y no en un cron del sistema
   * porque el bot ya es el único proceso que toca esta base, y un archivo de más
   * en Postgres es el problema que primero se nota cuando la base es chica.
   */
  /**
   * UN PEDIDO QUE EL BOT CARGÓ Y QUE NADIE MIRÓ.
   *
   * Del local: "ayer había dos pedidos tomados que no decían atención ni
   * derivado a humano". Es cierto y venía pasando parejo: medido sobre cuatro
   * días, de unos 27 pedidos diarios que carga el bot queda uno sin que nadie
   * se entere.
   *
   * El agujero tiene forma. El aviso que existe se dispara cuando llega un
   * COMPROBANTE, así que cubre todo lo que se paga por transferencia. Lo que
   * se escapa es el pedido que se paga en el local: ahí no hay comprobante
   * nunca. El caso de ayer fue cuatro cookies por $20.000 —"están yendo a
   * retirarlo", dijo ella— y nadie en la cocina lo supo.
   *
   * Por eso esto NO mira el comprobante ni el medio de pago: mira si alguien
   * se enteró. Si pasaron quince minutos, la charla no está marcada y ninguna
   * persona del local escribió desde que se cargó, se enciende el cartel.
   *
   * QUINCE MINUTOS, y no al instante, porque el circuito normal tarda: el bot
   * carga el pedido, llega el comprobante un minuto después y ahí salta el
   * aviso de siempre. Avisar en el acto duplicaría todos esos. Y no más,
   * porque un pedido para retirar "ahora" que nadie vio a los quince minutos
   * ya es tarde.
   *
   * Barrido y no temporizador: un setTimeout por pedido se pierde con cada
   * reinicio, y los reinicios son justo cuando conviene no perder nada.
   */
  async avisarPedidosQueNadieMiro(): Promise<void> {
    try {
      const huerfanos = await this.#repos.orders.sinMirarDelBot(15, 120);
      for (const o of huerfanos) {
        // Un pedido sin charla no tiene dónde encender el cartel.
        if (!o.conversationId) continue;
        const conversationId = o.conversationId;
        const actual = await this.#repos.conversations.get(conversationId);
        // Entre la consulta y esto pudo aparecer una marca: no se pisa.
        if (!actual || actual.needsAttention) continue;

        const motivo =
          `[pedido sin mirar] El bot cargó el pedido #${o.number} hace un rato y nadie lo vio. ` +
          `Son $${o.total.toLocaleString('es-AR')}. Fijate si hay que prepararlo: estos son los ` +
          'que se pagan en el local, así que no llega ningún comprobante que avise.';
        await this.#repos.conversations.setAttention(conversationId, true, motivo);
        const refrescada = await this.#repos.conversations.get(conversationId);
        if (refrescada) bus.emit({ type: 'conversation', conversation: refrescada });
        log('warn', `PEDIDO SIN MIRAR (${conversationId}): #${o.number}, $${o.total}`);
      }
    } catch (err) {
      // Que falle el barrido no puede tumbar nada: corre de nuevo en cinco minutos.
      log('error', 'No pude revisar los pedidos sin mirar', err);
    }
  }

  async purgarAdjuntosViejos(): Promise<void> {
    try {
      const borrados = await this.#repos.media.purgarAdjuntosViejos(config.mediaRetencionDias);
      const peso = await this.#repos.media.pesoTotal();
      log(
        'info',
        `Adjuntos vencidos borrados: ${borrados}. Quedan ${peso.archivos} archivos, ` +
          `${(peso.bytes / 1024 / 1024).toFixed(1)} MB.`,
      );
    } catch (err) {
      log('error', 'No pude purgar los adjuntos vencidos', err);
    }
  }

  /**
   * Coalesce: si llega otro mensaje, se reinicia el reloj.
   *
   * La espera sale de Ajustes porque es una decisión de atención y no técnica.
   * Mucha gente escribe en renglones —"hola" / "quiero hacer un pedido" / "para
   * mañana"— y con una ventana corta el bot contesta el primero mientras la
   * persona todavía está tipeando el tercero. Del local: "que espere a que
   * termine de escribir para responder todo de una sola vez".
   *
   * El precio es que cada respuesta tarda esa espera de más, así que el número
   * lo elige quien atiende y no yo.
   */
  #scheduleAgentTurn(conversationId: string, esperaMs = ESPERA_POR_DEFECTO): void {
    // Apagándose no se empieza nada: lo que entre ahora lo toma el próximo arranque.
    if (this.#cerrando) return;
    const existing = this.#pending.get(conversationId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      this.#pending.delete(conversationId);
      void this.#runAgentTurn(conversationId);
    }, esperaMs);
    this.#pending.set(conversationId, timer);
  }

  /**
   * El proceso se está por apagar: termina lo que ya está contestando.
   *
   * El 29/12 dos clientas que querían comprar para ese día escribieron segundos
   * antes de un reinicio. El turno vivía en memoria, murió con el proceso, y
   * ninguna recibió respuesta ni quedó marcada en el panel.
   *
   * Los turnos que todavía esperaban no se corren acá: el mensaje está guardado
   * y lo levanta `retomarLoPendiente` al volver. La excepción es el que alguien
   * del local pidió al resolver una consulta: ahí lo último es del bot, y al
   * arrancar no habría cómo saber que se debía algo.
   */
  async apagar(maxMs: number): Promise<void> {
    this.#cerrando = true;
    for (const [id, timer] of this.#pending) {
      clearTimeout(timer);
      if (this.#forzar.has(id) && !this.#running.has(id)) void this.#runAgentTurn(id);
    }
    this.#pending.clear();
    const limite = Date.now() + maxMs;
    while ((this.#running.size || this.#bajando) && Date.now() < limite) {
      await new Promise((listo) => setTimeout(listo, 100));
    }
    if (this.#running.size) {
      log('warn', `Se apaga con ${this.#running.size} respuesta(s) a medio hacer.`);
    }
  }

  /** Al arrancar: contesta a quien escribió recién y se quedó sin respuesta. */
  async retomarLoPendiente(): Promise<void> {
    try {
      const pendientes = await this.#repos.messages.sinContestar(RETOMAR_MINUTOS);
      for (const mensaje of pendientes) {
        // Un "me gusta" o un sticker no esperan respuesta.
        if (/^\[(sticker|mensaje de WhatsApp tipo reaction)\]$/.test(mensaje.text)) continue;
        // Si en estos segundos escribió de nuevo, ese mensaje ya programó el turno.
        if (this.#pending.has(mensaje.conversationId) || this.#running.has(mensaje.conversationId)) continue;
        const conversation = await this.#repos.conversations.get(mensaje.conversationId);
        if (!conversation) continue;
        log('info', `Retomo una charla que quedó sin respuesta (${conversation.id}).`);
        await this.#atender(conversation, mensaje);
      }
    } catch (err) {
      log('error', 'No pude retomar las charlas pendientes al arrancar', err);
    }
  }

  async #runAgentTurn(conversationId: string): Promise<void> {
    if (this.#running.has(conversationId)) {
      // Ya hay un turno en vuelo: se reprograma para después.
      this.#scheduleAgentTurn(conversationId);
      return;
    }
    this.#running.add(conversationId);
    try {
      await this.#agentTurn(conversationId);
    } catch (err) {
      log('error', `Turno del agente falló (${conversationId})`, err);
    } finally {
      this.#running.delete(conversationId);
    }
  }

  async #agentTurn(conversationId: string): Promise<void> {
    const arrancoEn = Date.now();
    const repos = this.#repos;
    const conversation = await repos.conversations.get(conversationId);
    if (!conversation) return;
    // El estado puede haber cambiado mientras esperábamos el debounce.
    if (conversation.mode !== 'bot') return;

    const contact = await repos.contacts.get(conversation.contactId);
    if (!contact) return;

    const [settings, history, products, quickReplies, activeCampaigns, openOrders, courses, ultimosPedidos] =
      await Promise.all([
        repos.settings.read(),
        repos.messages.historyParaElModelo(conversationId, 40, 6),
        repos.products.list(),
        repos.quickReplies.list(),
        repos.campaigns.listActive(),
        repos.orders.list({ conversationId, vigentes: true, limit: 5 }),
        repos.courses.list({ onlyActive: true }),
        repos.orders.list({ conversationId, limit: 8 }),
      ]);

    /*
      Un turno existe para contestar algo nuevo. El reloj del debounce se rearma
      cada vez que el mutex está tomado, así que es normal que dispare un turno
      cuyo último entrante ya contestó el turno anterior: ese mensaje llegó en la
      ventana entre que el timer disparó y que este SELECT corrió, o sea que el
      turno de antes también lo leyó. Correrlo igual es la forma más común de
      mandar dos respuestas casi idénticas, y de cargar dos veces el mismo pedido.

      Se compara contra el historial que este turno LEYÓ, no contra lo que había
      cuando disparó el timer: es lo único que distingue "ya contestado" de
      "todavía sin contestar".
    */
    /*
      `resumeAfterReview` es la única puerta al turno que no pasa por `route()`,
      así que el interruptor general del panel se chequea también acá. Sin esto,
      apagar el bot desde Ajustes no impedía que contestara una consulta resuelta.
    */
    if (!settings.botEnabled) return;

    const forzado = this.#forzar.delete(conversationId);
    const ultimoEntrante = [...history]
      .reverse()
      .find((m) => m.direction === 'in' && m.contentKind !== 'typing');
    if (!ultimoEntrante) return;
    if (!forzado && this.#answered.get(conversationId) === ultimoEntrante.id) {
      log('info', `Turno omitido (${conversationId}): nada nuevo que contestar.`);
      return;
    }
    const campaigns = await Promise.all(
      activeCampaigns.map(async (campaign) => ({
        campaign,
        skus: await repos.campaigns.skus(campaign.id),
      })),
    );

    const toolContext: ToolContext = { repos, conversation, contact, settings, effects: {} };

    const turn = await runTurn({
      settings,
      history,
      toolContext,
      dailyContext: {
        settings,
        products,
        campaigns,
        quickReplies,
        contact,
        outsideHours: isOutsideBusinessHours(settings),
        openOrders,
        ultimosPedidos,
        pendingReview: conversation.pendingReview,
        courses,
      },
    });

    /*
      LO QUE COSTÓ ESTE TURNO SE ANOTA ACÁ, Y NO MÁS ABAJO.

      Va pegado al retorno del modelo y antes de cualquier decisión sobre el
      mensaje, porque de acá para abajo hay seis caminos que terminan en
      `return` —el modelo se calló, una persona tomó la charla, el turno se
      descartó, hubo error— y cada uno de esos se llevaba el costo puesto. El
      importe viajaba pegado al mensaje saliente: sin mensaje, no había registro.

      No es un detalle contable. El bot decide callarse 261 veces por día, y cada
      una paga el prompt entero: son unos siete dólares diarios que la factura
      cobraba y nuestros números no veían.

      Que falle esto no puede tumbar el turno: es una medición, no la venta.
    */
    try {
      await repos.modelTurns.record({
        conversationId,
        intent: turn.intent,
        rounds: turn.rounds,
        inputTokens: turn.inputTokens,
        outputTokens: turn.outputTokens,
        cacheReadTokens: turn.cacheReadTokens,
        cacheWriteTokens: turn.cacheWriteTokens,
        costUsd: turn.costUsd,
        model: turn.model,
        latencyMs: turn.latencyMs,
        resultado: turn.error ? 'error' : turn.callado ? 'callado' : 'respuesta',
      });
    } catch (err) {
      log('warn', `No pude anotar el costo del turno (${conversationId})`, String(err));
    }

    // --- efectos de las herramientas ----------------------------------------
    /*
      Van ANTES del manejo de errores a propósito: si el modelo escaló y después se
      quedó sin burbujas, la escalada tiene que valer igual. Hasta acá el `return`
      del bloque de errores la descartaba en silencio, y con una consulta de
      modificación eso es peor: el bot seguía habilitado y en el turno siguiente
      cerraba el pedido.
    */
    const { escalate } = toolContext.effects;
    if (escalate) {
      // Avisar: SIEMPRE. Que el equipo ya sepa no es motivo para dejar la alerta
      // vieja, porque el resumen nuevo trae mejor información.
      await repos.conversations.setAttention(
        conversationId,
        true,
        `[${escalate.reason}] ${escalate.summary}`,
      );

      /*
        Tomar la charla: solo si el asunto es nuevo. Escalar hacía las dos cosas
        siempre, y de ahí salía el "la devuelvo al bot y queda en humano igual":
        el equipo devolvía la charla a propósito y el bot se la volvía a llevar
        por un asunto del que ya estaba avisado.

        Se relee la conversación porque entre el chequeo de modo del arranque y
        este punto pueden pasar minutos —hasta seis rondas de herramientas— y en
        el medio alguien pudo silenciarla o devolverla. Releer no alcanza para lo
        segundo: una charla devuelta DURANTE el turno se lee igual que una que
        estuvo en 'bot' todo el tiempo, y para eso está la marca.
      */
      const actual = await repos.conversations.get(conversationId);
      const devueltaDuranteElTurno = (this.#devueltaAlBot.get(conversationId) ?? 0) > arrancoEn;
      if (escalate.soloAvisar || devueltaDuranteElTurno || actual?.mode === 'muted') {
        log(
          'info',
          `Escalada repetida (${conversationId}): alerta refrescada, la charla se queda como está.`,
        );
      } else {
        await repos.conversations.setMode(conversationId, 'human');
      }
      const refreshed = await repos.conversations.get(conversationId);
      if (refreshed) bus.emit({ type: 'conversation', conversation: refreshed });
    }

    /*
      El modelo decidió no decir nada. No es una falla: se limpia la racha y se
      marca el entrante como contestado, porque lo está —la respuesta correcta
      era el silencio—. Sin marcarlo, el debounce vuelve a disparar el turno y el
      modelo tiene que volver a decidir lo mismo, gastando una llamada por vez.
    */
    if (turn.callado) {
      this.#errorStreak.delete(conversationId);
      this.#answered.set(conversationId, ultimoEntrante.id);
      const motivo = turn.toolCalls.find((t) => t.name === 'no_contestar')?.input;
      log('info', `Sin nada que contestar (${conversationId}): ${String(motivo ?? '')}`);
      return;
    }

    // --- manejo de errores del modelo ---------------------------------------
    if (turn.error || !turn.bubbles.length) {
      const streak = (this.#errorStreak.get(conversationId) ?? 0) + 1;
      this.#errorStreak.set(conversationId, streak);
      log('warn', `Turno sin respuesta (${conversationId}), racha ${streak}`, turn.error);

      /*
        Si escaló y el turno igual se cayó, el cliente no puede quedarse en
        silencio: la conversación ya quedó en 'human', así que el bot no vuelve a
        intentar nunca. Se avisa sin esperar la racha, y no se toca la alerta: el
        motivo de la escalada vale más que "el bot falló N veces".
      */
      if (escalate) {
        /*
          La charla ya quedó en 'human': esta racha pertenece a una sesión del bot
          que terminó. Si no se borra, el primer tropiezo después de que el equipo
          conteste la consulta re-escala con el motivo equivocado y la respuesta
          que el cliente estaba esperando no sale nunca.
        */
        this.#errorStreak.delete(conversationId);
        await this.#send(
          conversationId,
          [
            {
              kind: 'text',
              text: 'Dame un minutito que lo confirmo, ya te escribe alguien del local 🙏🏻',
            },
          ],
          { author: 'system', intent: 'error', handler: 'escalate' },
        );
        return;
      }

      /*
        SIN CRÉDITO NO HAY SEGUNDO INTENTO QUE VALGA.

        La racha está pensada para un tropiezo suelto: falla una vez, a la
        siguiente sale. Un 402 de OpenRouter no es eso: se acabó la plata de la
        cuenta y va a fallar igual para todos hasta que alguien cargue saldo. Y
        como la racha es por charla, quien escribía UNA sola vez no llegaba
        nunca a la segunda falla: se quedaba sin respuesta y sin aviso.

        Pasó el 27 de octubre: desde las 13:20 la cuenta quedó en cero, el bot
        dejó de contestar, y a las 15:40 había doce charlas con una pregunta
        real colgada —varias "cuánto cuesta la Box Halloween"— y casi ninguna
        marcada en el panel. Nadie se enteró hasta mirar el log.
      */
      const sinCredito = /OpenRouter HTTP 402\b/.test(turn.error ?? '');

      if (streak >= settings.escalateAfterErrors || sinCredito) {
        this.#errorStreak.delete(conversationId);
        await repos.conversations.setMode(conversationId, 'human');
        await repos.conversations.setAttention(
          conversationId,
          true,
          sinCredito
            ? '[sin crédito] OpenRouter se quedó sin saldo y el bot no puede contestar a nadie. ' +
                'Contestale vos, y que alguien cargue crédito en openrouter.ai/settings/credits.'
            : turn.refused
              ? `El modelo declinó responder: ${turn.error}`
              : `El bot falló ${streak} veces seguidas: ${turn.error ?? 'sin respuesta'}`,
        );
        const refreshed = await repos.conversations.get(conversationId);
        if (refreshed) bus.emit({ type: 'conversation', conversation: refreshed });
        await this.#send(
          conversationId,
          [
            {
              kind: 'text',
              text: 'Dame un minutito que te contesto bien, ya te escribe alguien del local 🙏🏻',
            },
          ],
          { author: 'system', intent: 'error', handler: 'escalate' },
        );
      } else {
        /*
          LA PRIMERA FALLA TAMBIÉN SE VE.

          La racha espera que el cliente vuelva a escribir para darle una
          segunda oportunidad al bot. Pero quien hizo UNA pregunta y no tuvo
          respuesta no vuelve a escribir: se va. Del 16 al 17/12, cuatro de
          siete fallas terminaron sin respuesta nunca ("Son por encargo los
          box", "quería reservar 2 panes de navidad"). El bot ya reintentó
          dentro del turno (ver brain.ts); si llega acá, que conteste una
          persona. No cambia el modo: si el cliente escribe, el bot sigue.
        */
        await repos.conversations.setAttention(
          conversationId,
          true,
          '[sin respuesta] El bot no pudo contestar el último mensaje y el cliente está ' +
            `esperando. Contestale vos. (${turn.error ?? 'respuesta vacía'})`,
        );
        const marcada = await repos.conversations.get(conversationId);
        if (marcada) bus.emit({ type: 'conversation', conversation: marcada });
      }
      return;
    }
    this.#errorStreak.delete(conversationId);
    /*
      Se marca acá y no antes de llamar al modelo. Un turno que falló no contestó
      nada, y el disparo pendiente del debounce es la única segunda oportunidad que
      tiene el cliente: marcarlo por adelantado se la saca. Lo que estamos cerrando
      es la duplicación del turno anterior que SÍ contestó.
      Antes del #send y no después: si el envío se corta a mitad, reintentar manda
      de nuevo las burbujas que ya salieron.
    */
    this.#answered.set(conversationId, ultimoEntrante.id);

    /*
      UNA NOTA DEL BOT PARA SÍ MISMO NO SE MANDA. Ver `esNotaParaSiMismo`: el
      17/12 salieron armadas cinco como "Entendido, estoy esperando que el
      cliente me conteste". Se tira esa burbuja y nada más; si era la única,
      no sale nada, que es lo que el bot quería decir.
    */
    /*
      "ME SALE A NOMBRE DE OTRA PERSONA" (22/12): no se contesta "es normal". Va
      el alias y el titular correctos, que no transfiera si no coincide, y se
      avisa al local. Reemplaza todo el turno para que no salga dos veces.
    */
    /*
      PAGÓ UN PEDIDO DE OTRO DÍA Y ALGO YA NO HAY (30/12): no se da por hecho.
      Ver policies/comprobante-viejo.ts. Vale hasta que escriba una persona del
      local, que es quien sabe qué se puede hacer.
    */
    let pagoViejo = false;
    const desdeElComprobante = history.slice(
      history.findLastIndex(
        (m) => m.direction === 'in' && (m.contentKind === 'image' || m.contentKind === 'document'),
      ),
    );
    if (
      !openOrders.some((o) => o.status !== 'cancelado' && (o.status !== 'borrador' || o.paid > 0)) &&
      elComprobanteEntroRecien(history) &&
      llegoComprobante(history, [settings.transferAlias, settings.transferAliasCursos]) &&
      !desdeElComprobante.some((m) => m.direction === 'out' && m.author === 'human') &&
      turn.bubbles.length > 0 &&
      (daElPedidoPorHecho(turn.bubbles.join('\n')) ||
        agotadosQueNombra(turn.bubbles.join('\n'), products).length > 0)
    ) {
      const viejo = await this.#pedidoViejo(conversationId);
      if (viejo) {
        log('warn', `PAGÓ ALGO QUE YA NO HAY (${conversationId}): #${viejo.numero}, no se confirma.`);
        turn.bubbles = [respuestaPedidoViejo(viejo)];
        pagoViejo = true;
        await repos.conversations.setAttention(conversationId, true, motivoPedidoViejo(viejo));
        const marcada = await repos.conversations.get(conversationId);
        if (marcada) bus.emit({ type: 'conversation', conversation: marcada });
      }
    }
    const titularNoCoincide =
      !!ultimoEntrante.text &&
      diceQueElTitularNoCoincide(ultimoEntrante.text) &&
      turn.bubbles.some((b) => /alias|titular|transfer|nombre|cuenta/i.test(b));
    if (titularNoCoincide) {
      log('warn', `DICE QUE EL TITULAR NO COINCIDE (${conversationId}): se avisa al local.`);
      turn.bubbles = [
        respuestaTitularNoCoincide(
          {
            aliasPedidos: settings.transferAlias,
            titularPedidos: settings.transferHolder,
            aliasCursos: settings.transferAliasCursos,
            titularCursos: settings.transferHolderCursos,
          },
          history.slice(-8).map((m) => m.text ?? '').join(' '),
        ),
      ];
    }
    const contents: OutboundContent[] = turn.bubbles
      .filter((text) => {
        if (!esNotaParaSiMismo(text)) return true;
        log('warn', `NOTA PARA SÍ MISMO, no se manda (${conversationId}): "${text.slice(0, 120)}"`);
        return false;
      })
      .map((text) => ({ kind: 'text', text }));
    if (!contents.length) return;

    /*
      LA DIRECCIÓN NO SALE ANTES DE LA PLATA.

      Con un pedido que retira un Uber del cliente y sin un peso cobrado, dar la
      dirección es perder el pedido: el cliente manda el Uber, el chofer llega, y
      el local le entrega a cambio de nada. Pasó en la primera tarde de uso real.

      La regla está escrita en el prompt, y el prompt igual la salteó: el modelo
      escribió la dirección a mano, sin usar el mensaje rápido. Por eso además de
      la prosa hay esta guarda, que no depende de que el modelo se acuerde.

      Reemplaza la burbuja entera y no solo la dirección: recortar la dirección
      de una frase deja un castellano roto ("nuestra dirección es y ahí lo
      retira"). La burbuja que iba a dar la dirección se cambia por la que
      corresponde a esta altura de la conversación, que es pedir la plata.
    */
    /*
      Las tres banderas de las guardas viven acá arriba porque la primera que las
      usa es la de la dirección, que está antes que el resto. `alertaDeGuarda`
      marca la charla en la bandeja y `guardaEscalo` además se la saca al bot:
      son dos cosas distintas y mezclarlas hacía que un aviso —"mirá este
      envío"— le arrancara la charla al bot en el medio de una venta que venía
      bien.
    */
    let alertaDeGuarda = false;
    let guardaEscalo = false;
    let motivoGuarda = '';

    /*
      SI UNA PERSONA DEL LOCAL YA DIJO QUE ESTÁ LISTO, ACÁ NO HAY NADA QUE HACER.

      La guarda de abajo mira la BASE: si el pedido figura en 0 de $37.000,
      asume que falta cobrar. Pero el pago lo confirma una persona apretando un
      botón, y cuando la venta se cierra a mano en el chat ese botón muchas
      veces no se aprieta. El pedido queda impago en el sistema y entregado en
      la realidad.

      Entonces pasaba esto: alguien escribía "listo sofi para retirar!", la
      clienta avisaba "ya está llegando el Uber", y el bot le contestaba "lo
      estamos chequeando y ya nos ponemos a armar tu pedido". El local:
      "tendría que tener coherencia ahí y entender que si ya le hemos dicho que
      ya retira, no contestarle nada".

      Entre lo que dice la base y lo que dijo una persona mirando el pedido,
      manda la persona. Ver core/policies/listo.ts para los patrones y la
      medición.

      VA ATADO A LA FECHA DEL PEDIDO, y no alcanza con que en algún momento
      alguien haya dicho "listo". Hay clientas que compran dos veces el mismo
      día: un "ya lo entregamos" de la compra de la mañana no puede desactivar
      la guarda sobre el pedido nuevo, sin pagar, de la tarde. Solo cuenta lo
      que se dijo DESPUÉS de que ese pedido se cargó.
    */
    const cerroLaVentaEn = yaDijeronQueEstaListo(history);

    const abiertos = await repos.orders.list({ conversationId, vigentes: true, limit: 5 });
    const sinCobrar = abiertos.find(
      (o) =>
        o.status !== 'cancelado' &&
        o.total > 0 &&
        o.paid <= 0 &&
        (o.deliveryMode === 'uber-cliente' || o.deliveryMode === 'retira-local') &&
        !(cerroLaVentaEn && Date.parse(cerroLaVentaEn) >= Date.parse(o.createdAt)),
    );
    if (sinCobrar && settings.address.trim()) {
      const direccion = settings.address.trim().toLowerCase();
      // La calle sola alcanza para detectarla: el modelo escribe la dirección
      // completa o los primeros términos, no la ciudad suelta.
      const calle = direccion.split(',')[0].trim();
      /*
        SI YA MANDÓ EL COMPROBANTE, NO SE LO VOLVEMOS A PEDIR.

        Esto es la corrección de un bucle que generaba esta misma guarda, y que
        salió carísimo en la charla: la clienta mandó el comprobante, el pedido
        quedó en 0 de 4.500 porque nadie del local lo confirmó, y cada vez que el
        bot intentaba pasar la dirección la guarda le reemplazaba el mensaje por
        "te paso el alias y apenas me mandes el comprobante...". Ella contestaba
        "ya te lo mandé", el bot lo intentaba de nuevo, y salía otra vez el mismo
        texto. Seis veces, hasta un "es joda?".

        Por eso salía idéntico byte a byte: no lo escribía el modelo, lo escribía
        esta línea.

        La guarda sigue siendo correcta —la dirección no sale antes de la plata—
        pero lo que falta cuando el comprobante YA llegó no es la clienta: es que
        alguien del local lo confirme. Así que se lo decimos así, y se marca la
        charla para que alguien lo mire, que es lo único que destraba esto.
      */
      const yaPago = llegoComprobante(history, [
        settings.transferAlias,
        aliasDeCursos(settings).alias,
      ]);

      /*
        UN RETIRO PARA OTRO DÍA NO TIENE UBER QUE FRENAR.

        Esta guarda existe para que nadie mande un chofer antes de que alguien
        mire la plata. Si el pedido se retira en el local otro día y el
        comprobante ya llegó, no hay chofer, y lo que el bot está diciendo es
        cuándo y dónde pasar. El 27 de octubre, con un Box Halloween: la clienta
        mandó comprobante y datos, el bot le iba a confirmar el retiro del
        viernes 30, y esto se lo cambió por "apenas esté listo te avisamos", que
        para un encargo con fecha no quiere decir nada. Agus: "eso tiene que
        contestar que va a estar listo el viernes para retirar de tal hora a tal
        hora".

        El aviso para que alguien confirme la transferencia ya lo puso el
        comprobante cuando llegó: ver `#avisarSiEsComprobante`.
      */
      const retiraOtroDia =
        sinCobrar.deliveryMode === 'retira-local' &&
        Boolean(sinCobrar.deliveryDate) &&
        sinCobrar.deliveryDate! > localToday();

      for (const contenido of contents) {
        if (contenido.kind !== 'text') continue;
        if (!contenido.text.toLowerCase().includes(calle)) continue;
        if (yaPago && retiraOtroDia) continue;
        log(
          'warn',
          `Guarda: el bot iba a dar la dirección con el pedido ${sinCobrar.number} sin cobrar` +
            `${yaPago ? ', con el comprobante ya recibido' : ''}.`,
        );
        if (yaPago) {
          /*
            El "es un minuto" se fue a propósito. Prometía que lo único que
            faltaba era mirar una captura, y después la clienta escribía a los
            veinticinco minutos preguntando por qué todavía no se lo habían
            chequeado. El local: "es porque estamos preparando el pedido".

            El texto nuevo dice las dos cosas —se chequea Y se arma— y explica
            por qué conviene esperar para mandar el Uber. Ver EL COMPROBANTE NO
            ES EL FINAL en las reglas.
          */
          /*
            Ya no dice "lo estamos chequeando". El local: "no que diga vamos a
            chequear el comprobante, porque dicen 'ay, tanto tiempo se demoran
            en chequear el comprobante'". Lo que demora no es mirar la captura:
            es armar el pedido, y eso hay que decirlo con todas las letras,
            incluido que son MINUTOS.
          */
          /*
            SIN LA PARTE DEL UBER, y es un pedido textual del local: "al toque que
            mandan el comprobante ya dice que manden uber. Debe decir que ya lo
            chequea y ahí valida una persona, y la persona dice también que manden
            el uber, nunca la IA".

            Ojo con la tentación de reemplazarlo por "coordinamos el envío": eso
            suena a que lo llevamos nosotros, y es justo lo que no hay. Agus: "si
            no le decimos lo del Uber y decimos coordinamos el envío, doy a
            entender que podemos llegar a mandarle un cadete". El Uber se nombra
            TEMPRANO —cuando preguntan si hacemos envíos— y fuerte; lo que no va
            acá es la instrucción de mandarlo, porque esa la da el local cuando el
            pedido está listo de verdad.
          */
          // Un pedido para otro día no se arma ahora: decirle "puede demorar unos
          // minutos" hace que mande a alguien hoy (revisión del 16 al 18/12).
          // Lo mismo si es para hoy pero más tarde: un box del 23 "de 14 a 21" pagado
          // a las 10 no se arma "en unos minutos" (monitor, 23/12).
          const masTarde = franjaDeMasTarde(sinCobrar.deliveryTime, localHour());
          // Cambió de box y de día y el pedido cargado quedó con lo viejo (30/12, Camila):
          // vale el día que se le dijo al pasarle el alias.
          const fechaDelPedido =
            diaDichoConElAlias(history, settings.transferAlias, localToday()) ?? sinCobrar.deliveryDate;
          contenido.text =
            fechaDelPedido && fechaDelPedido > localToday()
              ? `Recibido 🙌🏼 Tu pedido quedó para el ${fechaLegible(fechaDelPedido)}. ` +
                'Apenas confirmemos la transferencia te escribimos 🩷'
              : masTarde
                ? `Recibido 🙌🏼 Tu pedido quedó para hoy ${masTarde}. ` +
                  'Apenas confirmemos la transferencia te escribimos 🩷'
                : 'Recibido 🙌🏼 Ya nos ponemos a armar tu pedido, puede demorar unos minutos. ' +
                  'Apenas esté listo te avisamos 🩷';
          alertaDeGuarda = true;
          guardaEscalo = true;
          motivoGuarda =
            `[confirmá el pago] Confirmá la transferencia del pedido #${sinCobrar.number} ` +
            `(${sinCobrar.paid} de ${sinCobrar.total}). Ya mandó el comprobante y está esperando ` +
            'la dirección para pedir el Uber: hasta que no lo confirmes, el bot no puede seguir.';
        } else {
          contenido.text =
            `Te paso el alias y apenas me mandes el comprobante te doy la dirección, así ya ` +
            `pedís el Uber 🫶🏻\n${settings.transferAlias} (${settings.transferHolder})`;
        }
      }
    }

    /*
      EL ENVÍO NUNCA ES GRATIS.

      Una clienta preguntó "el cadete lo tengo que pagar yo?" y el bot le
      contestó "no, no hay un cobro aparte por el envío". Nadie le dijo eso
      nunca: el envío siempre se cobra, y cuánto sale depende de la zona, que es
      un dato que el bot no tiene.

      Ya estaba prohibido en el prompt, con todas las letras, y el modelo lo dijo
      igual. Es exactamente lo que pasó con la dirección antes de cobrar, así que
      la respuesta es la misma: además de la prosa, una guarda.

      Y escala. Esto no se arregla cambiando la burbuja y siguiendo: alguien ya
      leyó un precio que no era, o está por leerlo, y hay que decirle el costo de
      verdad. Eso lo sabe una persona.
    */
    /*
      Dos banderas y no una, porque son dos cosas distintas: `alertaDeGuarda`
      marca la charla en la bandeja, y `guardaEscalo` además se la saca al bot.
      Mezclarlas hacía que un aviso —"mirá este envío"— le arrancara la charla al
      bot en el medio de una venta que venía bien.
    */

    for (const contenido of contents) {
      if (contenido.kind !== 'text') continue;

      /*
        LA PLATA A LA CUENTA QUE CORRESPONDE.

        Ver `core/policies/alias.ts`: el 7 de octubre, vendiendo un box del Día
        de la Madre, el bot mandó el alias de los CURSOS —que es de otra
        persona— y la clienta transfirió $35.000 ahí. En esa charla no se
        nombró un curso ni una vez.

        Va primero de todas las guardas de texto a propósito. Las que vienen
        abajo reemplazan la burbuja entera cuando algo está mal; si el alias se
        corrigiera después, se corregiría un texto que ya fue descartado.
      */
      const conElAlias = corregirElAlias(
        contenido.text,
        {
          aliasPedidos: settings.transferAlias,
          titularPedidos: settings.transferHolder,
          aliasCursos: settings.transferAliasCursos,
          titularCursos: settings.transferHolderCursos,
        },
        history
          .slice(-8)
          .map((m) => m.text ?? '')
          .join(' '),
      );
      if (conElAlias.corregido) {
        log(
          'warn',
          `ALIAS EQUIVOCADO (${conversationId}): mandaba ${conElAlias.corregido.mandaba}, ` +
            `va ${conElAlias.corregido.corresponde}. Corregido.`,
        );
        contenido.text = conElAlias.texto;
        alertaDeGuarda = true;
        motivoGuarda =
          '[alias] El bot iba a mandar el alias de CURSOS en una venta de pastelería y se lo ' +
          'corregí al de pedidos. Fijate que la transferencia haya entrado en la cuenta buena.';
      }

      /*
        UN ALIAS QUE NO EXISTE ("miskamuska", 22/12) Y LA CLIENTA QUE AVISA QUE
        LE SALE OTRO NOMBRE. Ver `corregirAliasInventado` en policies/alias.ts.
      */
      const cuentas = {
        aliasPedidos: settings.transferAlias,
        titularPedidos: settings.transferHolder,
        aliasCursos: settings.transferAliasCursos,
        titularCursos: settings.transferHolderCursos,
      };
      const contextoAlias = history
        .slice(-8)
        .map((m) => m.text ?? '')
        .join(' ');
      const inventado = corregirAliasInventado(contenido.text, cuentas, contextoAlias);
      if (inventado.inventado) {
        log(
          'warn',
          `ALIAS INVENTADO (${conversationId}): "${inventado.inventado}", va el que corresponde.`,
        );
        contenido.text = inventado.texto;
        alertaDeGuarda = true;
        motivoGuarda =
          `[alias] El bot iba a mandar un alias que no es nuestro ("${inventado.inventado}") y se ` +
          'lo corregí. Fijate que la clienta no haya transferido a ese.';
      }
      if (titularNoCoincide) {
        alertaDeGuarda = true;
        motivoGuarda =
          `[alias] La clienta dice que el alias le sale a nombre de otra persona ` +
          `("${(ultimoEntrante.text ?? '').slice(0, 100)}"). Fijate a qué alias transfirió o va a transferir.`;
      }

      /*
        EL OTRO ERROR CON EL ALIAS: PEDIRLO EN VEZ DE DARLO.

        Ver `corregirElAliasAlReves`. Va pegado al de arriba porque son la misma
        familia —la plata que no llega a donde tiene que llegar— y porque los
        dos tienen que correr antes que las guardas que reemplazan la burbuja
        entera.

        Corre sobre el texto que ya salió del primero: si una charla tuviera los
        dos problemas, el alias que se agrega acá es el que aquel dejó bien.
      */
      const alReves = corregirElAliasAlReves(
        contenido.text,
        {
          aliasPedidos: settings.transferAlias,
          titularPedidos: settings.transferHolder,
          aliasCursos: settings.transferAliasCursos,
          titularCursos: settings.transferHolderCursos,
        },
        history
          .slice(-4)
          .map((m) => m.text ?? '')
          .join(' '),
      );
      if (alReves.corregido) {
        log('warn', `PEDÍA EL ALIAS EN VEZ DE DARLO (${conversationId}). Corregido.`);
        contenido.text = alReves.texto;
        alertaDeGuarda = true;
        motivoGuarda =
          '[alias] El bot le pedía el alias a la clienta en vez de dárselo. Se lo corregí y le ' +
          'agregué el alias, pero mirá que la charla no haya quedado trabada.';
      }

      /*
        SI YA LO DIJO HACE UN RATO, NO LO REPITE: SE LO PASA A UNA PERSONA.

        Una clienta recibió SEIS veces el mismo mensaje palabra por palabra
        mientras contestaba "ya te lo mandé" y "es joda?". La causa de fondo era
        otra —un pedido viejo en el contexto— y se arregló aparte, pero el bucle
        necesita su propia red: si el contexto no cambia, el modelo vuelve a
        escribir exactamente lo mismo, y cada repetición le confirma a la persona
        que no la están leyendo.

        Escala en vez de solo callarse. Que el bot repita algo textual significa
        que se quedó trabado: callarlo deja a alguien esperando en silencio, que
        es la otra forma de perder la venta. Escalar pone el caso donde hay
        alguien que puede desatascarlo.

        Ver core/policies/repeticion.ts para el largo mínimo y la ventana, que
        son las dos cosas que evitan que esto se coma un "dale, cualquier cosa
        avisame" repetido con toda razón.
      */
      /*
        "ESTÁ AFUERA" TIENE UNA SOLA RESPUESTA BUENA, Y NO LA ESCRIBE EL MODELO.

        Contestaba "Perfecto, ya le avisamos que está esperando 🙌", y el local
        preguntó "¿a quién le avisa?". Es un acuse de recibo que no le sirve a
        nadie: quien escribe tiene un chofer parado en la vereda y lo que
        necesita es algo para hacer.

        Se reemplaza en vez de pedírselo al prompt porque la situación es
        siempre la misma y la respuesta también, y porque son los treinta
        segundos en que menos se puede improvisar. La alerta del panel ya salió
        antes, apenas entró el mensaje: ver #avisarSiLlego.

        Solo cuando el mensaje entrante es CORTO. "Está afuera" es un aviso y se
        contesta así; un mensaje largo que además menciona que llegó el Uber
        puede traer una pregunta de verdad, y esa la contesta el modelo.
      */
      if (
        ultimoEntrante.contentKind === 'text' &&
        ultimoEntrante.text.trim().length <= 120 &&
        avisaQueLlego(ultimoEntrante.text, conFotoPegada(history, ultimoEntrante.createdAt))
      ) {
        log('info', `Avisaron que llegó el chofer (${conversationId}): respuesta fija.`);
        contenido.text = RESPUESTA_A_LA_LLEGADA;
        continue;
      }

      /*
        UNA TORTA O UN DESAYUNO NO LOS CONFIRMA EL BOT.

        Ya había una guarda para esto y vivía en `crear_pedido`, o sea que solo
        corría si el bot INTENTABA cargar el pedido. El caso de esta tarde no
        pasó por ahí: escribió "ya queda anotada tu Torta Red Velvet de 20
        porciones para el domingo a las 19" sin llamar a ninguna herramienta, y
        nadie en la cocina se enteró. Esta mira lo que SALE, que es donde el
        daño ocurre.

        El circuito que pidió el local, en tres pasos: el bot pregunta qué torta
        y para cuándo y muestra las que hay; cuando el cliente contesta, dice
        que chequea la agenda y para; y de ahí en adelante contesta una persona,
        incluido el alias. Esta guarda es el segundo paso y nada más: no impide
        preguntar ni mostrar la carta, impide COMPROMETER y impide pedir plata.

        Se apaga si una persona del local habló HACE POCO: ahí la torta está
        autorizada y discutirle a una empleada es peor que no tener guarda.

        EL "HACE POCO" FALTABA, y costó una torta vendida que no se podía
        hacer. El 13 de octubre a las 23:08 el bot comprometió una Frutimiska
        para el día siguiente y pidió la seña; la clienta pagó $23.000. A la
        mañana una persona tuvo que escribirle que no hay frutillas en
        temporada.

        La guarda no corrió porque alguien del local había hablado en esa
        charla… el 7 de octubre, por otro pedido, que había terminado con un
        "entregado!". Seis días antes. La condición era `history.some(...)` sin
        reloj: una clienta atendida una vez por una persona quedaba exenta para
        siempre.

        CUATRO HORAS, y el número sale de medir. Sobre 14 días, de las 63 veces
        que la excepción apagó la guarda:

          menos de 1 h    39   ← una persona está atendiendo de verdad
          1 a 4 h          6
          4 a 12 h         5
          más de 12 h     13   ← entre ellas la Frutimiska, con 148 horas

        Con cuatro horas se respetan las 45 donde alguien está encima y vuelven
        a frenarse las 18 restantes, poco más de una por día.

        Se elige corto por la asimetría: equivocarse de más manda una charla a
        una persona, equivocarse de menos vende una torta que la cocina no va a
        hacer.
      */
      const HORAS_DE_AUTORIZACION = 4;
      const ahoraMs = Date.now();
      const hayHumano = history.some(
        (m) =>
          m.direction === 'out' &&
          m.author === 'human' &&
          ahoraMs - Date.parse(m.createdAt) < HORAS_DE_AUTORIZACION * 60 * 60 * 1000,
      );
      /*
        Termometro: el bot acusando el pago y de paso mandando el Uber. El texto
        armado y la prosa ya no lo dicen; esto cuenta las veces que lo escribe
        igual por su cuenta. Solo anota: si manana sigue apareciendo, se endurece.
      */
      /*
        "SIGO ESPERANDO" SIN NADA QUE ESPERAR.

        Ver `diceQueSigueEsperando`, que cuenta el caso entero: una empleada
        contestó "no llegamos porque en 20 cerramos" y nueve minutos después el
        bot seguía diciendo "estoy en contacto con cocina". Tuvo que salir a
        pedir disculpas por el bot delante de la clienta.

        El mensaje de una persona CIERRA la consulta, así que si no hay ninguna
        abierta el bot no está esperando nada. Eso no es una opinión: es una
        fila en la base. Se consulta solo cuando la frase aparece —unas cuatro
        veces por día—, así que no cuesta nada en el camino normal.
      */
      if (diceQueSigueEsperando(contenido.text)) {
        const alDecirlo = await this.#repos.conversations.get(conversationId);
        const hayConsulta = Boolean(
          alDecirlo?.pendingReview && !alDecirlo.pendingReview.resueltoEn,
        );
        if (!hayConsulta) {
          log(
            'warn',
            `DIJO QUE SIGUE ESPERANDO Y NO HAY NADA ABIERTO (${conversationId}): ` +
              `"${contenido.text.slice(0, 120)}"`,
          );
          contenido.text = RESPUESTA_SIN_CONSULTA;
          guardaEscalo = true;
          alertaDeGuarda = true;
          motivoGuarda =
            '[sin consulta] El bot decía que seguía esperando una respuesta y no había ' +
            'ninguna consulta abierta. Fijate qué le falta y contestale vos.';
          continue;
        }
      }

      if (cotizaUnEnvioQueNoEsNuestro(contenido.text)) {
        log('warn', `COTIZO UN ENVIO QUE NO ES NUESTRO (${conversationId}): "${contenido.text.slice(0, 130)}"`);
      }

      if (mandaElUberSinConfirmar(contenido.text)) {
        log('warn', `MANDO EL UBER AL ACUSAR EL PAGO (${conversationId}): "${contenido.text.slice(0, 120)}"`);
      }

      /*
        DOS mensajes de contexto, y el numero salio de medirlo. El mensaje que
        pide la plata muchas veces no nombra la torta —"el monto de la seña es
        de $17.400"— asi que mirando solo el texto que sale se escapaba justo el
        renglon que importa. Pero cuanto mas atras se mira, mas se frenan ventas
        que no tienen nada que ver: una charla que nombro una torta y despues
        compro cookies no tiene que trabarse.

        Medido sobre 9.172 mensajes de diez dias, frenaria por dia:
          sin contexto   5,3      con 3 mensajes   15,4
          con 1 mensaje  8,3      con 6 mensajes   22,8
          con 2 mensajes 11,4
        Dos es el intercambio inmediato -lo ultimo que dijo el cliente y lo
        ultimo que dijo el bot-, que es donde vive "de que estamos hablando".
      */
      const contextoReciente = history
        .slice(-2)
        .map((m) => m.text ?? '')
        .join(' ');
      /*
        EL BOX DEL DÍA DE LA MADRE NO SE CHEQUEA EN LA AGENDA.

        Esta guarda existe para las tortas: "cuando digan que quieren encargar
        una torta, perfecto, ahora te confirmo la disponibilidad, y ahí que lo
        derive". Ahí tiene todo el sentido, porque si se puede hacer para esa
        fecha lo sabe una persona.

        Con estos box no hay nada que chequear: hay 300 y 150 hechos, se
        retiran el sábado 17 y la respuesta está escrita hace una semana. El
        5 de octubre a las 12:44 entró un pedido desde la página web con un box
        adentro, y el bot contestó "ya chequeo en la agenda si tenemos
        disponibilidad": una persona tuvo que entrar al minuto a explicarle que
        se reserva pagando por transferencia. Agus: "cuando piden desde la web
        los box del día de la madre no le envía la info".

        Y lo que siguió es la prueba de que el bot sabe hacerlo solo: destrabado
        por la persona, paso el alias, pidió DNI y celular y cerró con el
        mensaje de "tu pedido fue tomado". Lo único que sobraba era esta guarda.
      */
      /*
        De qué se habla se decide con más historial que el resto de la guarda.
        Ver `sinRedVelvetDeCookie`: cuatro mensajes atrás ella dijo "cookies de
        red velvet" y en los dos últimos ya decía "las red velvet" a secas,
        porque quien sigue una charla no repite el sustantivo.
      */
      const hayCookiesEnLaCharla = /\bcookies?\b/i.test(
        history
          .slice(-10)
          .map((m) => m.text ?? '')
          .join(' ') + contenido.text,
      );
      const encargo = comprometeEncargo(
        contenido.text,
        hayHumano,
        contextoReciente,
        hayCookiesEnLaCharla,
      );
      if (encargo) {
        log(
          'warn',
          `ENCARGO COMPROMETIDO SIN UNA PERSONA (${conversationId}): ${encargo.motivo} — ` +
            `"${contenido.text.slice(0, 140)}"`,
        );
        contenido.text = RESPUESTA_AL_ENCARGO;
        guardaEscalo = true;
        alertaDeGuarda = true;
        motivoGuarda =
          '[torta o desayuno] Contestá vos: quiere encargar y el bot no puede confirmarlo. ' +
          'Fijate en la agenda si se puede para esa fecha, y si va, pasale vos el alias.';
        continue;
      }

      if (yaLoDijo(contenido.text, history)) {
        log(
          'warn',
          `Guarda: el bot iba a repetir textual algo que ya dijo (${conversationId}): ` +
            `"${contenido.text.slice(0, 120)}"`,
        );
        contenido.text =
          'Perdón, dejame que reviso bien esto y te contesto en un ratito 🙏🏻';
        guardaEscalo = true;
        alertaDeGuarda = true;
        motivoGuarda =
          '[repetido] Entrá vos a esta charla: se trabó. Fijate qué le está pidiendo, porque ' +
          'lo más probable es que la clienta ya se lo haya mandado.';
        continue;
      }

      /*
        NO SE COBRA LO QUE HOY NO HAY.

        Ver `cobraLoQueNoHay`, que cuenta el caso entero: la Cookie kinder se
        apagó a las 13:02, a las 18:13 el bot pasó el alias con dos adentro, y
        hubo que devolver $19.800. El local: "mil disculpas, estamos con
        mensajitos automáticos y te dijeron que sí a productos que no tenemos".

        Va acá arriba y no abajo con el termómetro, y la posición importa: el
        `if (guardaEscalo)` que se lleva la charla a una persona está ANTES del
        termómetro, así que una guarda escrita allá abajo prendería las banderas
        cuando ya nadie las mira.

        Solo lo de mostrador: las tortas y los desayunos se producen para una
        fecha y apagado no quiere decir que no se puedan hacer.
      */
      const apagadosDeMostrador = products
        .filter((p) => !p.availableToday && !seEncargaProducto(p))
        .map((p) => ({ id: p.id, name: p.name }));
      /*
        TERMÓMETRO: nuestro cadete para algo que no es un desayuno.

        Estuvo a punto de salir como guarda dura y NO SALIÓ, y el motivo vale la
        pena dejarlo escrito. Los dos mensajes que el local marcó el sábado —los
        que motivaron todo esto— se leyeron enteros, en su charla:

          18:06  "nosotros lo llevamos, ya sale para tu zona" → era un BOX, y el
                 propio local lo entregó con su cadete y le cobró $4.000 de envío
                 esa misma tarde.
          16:56  "el local ve si consigue cadete" → era un DESAYUNO.

        En los dos el cadete correspondía. El bot tenía razón y el detector estaba
        mal: como guarda dura habría frenado dos ventas buenas.

        Lo que sí se arregló son los patrones. El detector viejo buscaba "lo
        llevamos nosotros" y el bot escribe "nosotros lo llevamos" — orden
        invertido, cero detecciones— así que marcaba cero mientras pasaban cosas.
        Ahora mide de verdad, y con el prompt de hoy da 1 a 3 por día contra los
        24 a 34 de antes de que existieran las reglas del cadete.

        Si algún día ese número sube, habrá material real para decidir si
        conviene bloquear. Hoy no lo hay.
      */
      const cadeteDeMas = elLocalHabloDelEnvio(history)
        ? null
        : ofreceCadeteDeMas(contenido.text, contextoDeCadete(history));
      if (cadeteDeMas) {
        log(
          'warn',
          `OFRECIÓ NUESTRO CADETE SIN SER DESAYUNO (${conversationId}): "${cadeteDeMas}"`,
        );
      }

      const cobrados = cobraLoQueNoHay(contenido.text, apagadosDeMostrador);
      if (cobrados.length) {
        log(
          'warn',
          `COBRABA ALGO APAGADO (${conversationId}): ${cobrados.map((c) => c.name).join(', ')}`,
        );
        contenido.text = TEXTO_STOCK_A_CHEQUEAR;
        guardaEscalo = true;
        alertaDeGuarda = true;
        motivoGuarda =
          `[stock] Iba a cobrar ${cobrados.map((c) => c.name).join(', ')}, que está apagado. ` +
          'Fijate si lo tenés y contestale vos: si no hay, ofrecele otra cosa ANTES de que pague.';
        continue;
      }

      /*
        EL CADETE: TERMÓMETRO, NO GUARDA. Y esto es la corrección de un error mío.

        Salió como guarda que reemplazaba el mensaje y escalaba la charla, y en un
        día reemplazó TRECE respuestas sobre envíos de noventa. Casi todas estaban
        bien: la disparaban "hacen envíos?", "hacen envíos de los boxs?", "quiero
        que me mandes una cookie" — que son justo las que el local quiere que
        conteste, explicando cómo se maneja el envío acá. Y no atrapó la que sí
        estaba mal, que prometía el cadete "a las 9:30 por $6.000".

        Probé después una versión más angosta, por hora o por precio, contra los
        231 mensajes de envíos de dos días: 51 nombran una hora o un precio cerca
        de una palabra de envío, y casi todos con razón —la hora de retiro, el
        precio del producto, "en el horario que necesites"—. También dispararía
        de más.

        La diferencia entre "retiralo a las 19" y "el cadete llega a las 9:30" no
        la hace un regex: la hace entender la frase. Así que esto vuelve a lo que
        este código hace con lo que todavía no sabe reemplazar —el termómetro de
        precios, el de "quedó reservado"—: anota y no toca. Con los casos
        anotados se podrá escribir la guarda sabiendo, o quedará claro que acá
        manda el prompt.
      */
      if (comprometeNuestroCadete(contenido.text) && !elLocalHabloDelEnvio(history)) {
        log(
          'warn',
          `COMPROMETIÓ EL CADETE SIN AUTORIZAR (${conversationId}): ` +
            `"${contenido.text.slice(0, 140)}"`,
        );
      }

      if (prometeEnvioGratis(contenido.text)) {
        log('warn', `Guarda: el bot iba a decir que el envío no se cobra (${conversationId}).`);
        contenido.text = TEXTO_ENVIO_SE_COBRA;
        guardaEscalo = true;
        alertaDeGuarda = true;
        motivoGuarda =
          '[envio_gratis] Pasale vos cuánto sale el envío a su zona. Es plata que si no ' +
          'nadie le cobra.';
        continue;
      }
      /*
        El bot no sabe si el cadete salió. Lo sabe el local. Afirmar que un
        pedido va en camino es distinto de prometer una hora: no promete, dice
        que algo ya pasó — y pasó de verdad, con un pedido de $42.300 sin
        cobrar un peso.
      */
      if (afirmaQueYaSalio(contenido.text)) {
        log('warn', `Guarda: el bot iba a decir que el envío ya salió (${conversationId}).`);
        contenido.text = TEXTO_NO_SE_SI_SALIO;
        guardaEscalo = true;
        alertaDeGuarda = true;
        motivoGuarda =
          '[envio_en_camino] Confirmale vos si el pedido salió y en cuánto llega. Está esperando esa respuesta y solo la sabe alguien del local.';
      }
    }

    /*
      UN ENVÍO NUESTRO PARA HOY LO MIRA UNA PERSONA. Siempre.

      No es una guarda sobre lo que el bot dice, sino sobre lo que compromete: un
      cadete para hoy depende de que haya cadete libre, de la zona y del
      recorrido que ya tiene armado, y de esas tres cosas el bot no sabe
      ninguna. Que el pedido quede cargado está bien; que nadie del local se
      entere hasta que la clienta reclama, no.

      Solo avisa, no cambia el modo: el bot sigue atendiendo normalmente. Lo que
      cambia es que la charla aparece marcada en la bandeja el mismo minuto en
      que se comprometió el envío, y no una hora después.
    */
    /*
      UNA DESCRIPCIÓN INVENTADA LA CORRIGE UNA PERSONA.

      Ver `core/policies/descripciones.ts`: el caso, la medición —una marca en
      1.129 mensajes de 30 días, sin falsos positivos— y por qué no reescribe.

      REEMPLAZA EL MENSAJE, no solo avisa. Lo pidió así el local: "simplemente
      que si el bot no sabe se bloquee". Se pierde lo bueno que traía la misma
      burbuja, pero una descripción falsa le hace comprar otra cosa a alguien.
    */
    for (const contenido of contents) {
      if (contenido.kind !== 'text') continue;
      if (!atribuyeAlBoxLoQueNoTiene(contenido.text)) continue;
      log(
        'warn',
        `DESCRIPCIÓN INVENTADA, bloqueada (${conversationId}): ` +
          `"${contenido.text.replace(/\s+/g, ' ').slice(0, 160)}"`,
      );
      contenido.text = TEXTO_LO_CHEQUEO;
      alertaDeGuarda = true;
      guardaEscalo = true;
      motivoGuarda = MOTIVO_BOX_INVENTADO;
      break;
    }

    /*
      SI EL BOT DICE QUE VA A PREGUNTAR, LA CHARLA SE MARCA. En el acto.

      Ver `core/policies/promesas.ts`: el caso de la torta de $50.000 que quedó
      colgada desde un domingo a la noche hasta un martes al mediodía, y la
      medición sobre 14 días.

      El local lo dijo con todas las letras: "el bot no está mandando la primera
      consulta, tipo 'ya consulto', y deja colgado el chat; nunca genera la
      primera alerta". No es que no la vean: no existía.

      NO reescribe el mensaje —decir "lo chequeo" cuando no sabés es lo correcto,
      y es lo que queremos que haga en vez de inventar— y NO saca al bot de la
      charla: sigue contestando lo demás. Lo único que hace es encender el
      cartel.

      Al instante y no a los treinta minutos, que fue lo primero que propuse: el
      aviso se apaga solo apenas alguien del local escribe (`sendAsOperator`),
      así que los que se atienden rápido aparecen y desaparecen sin costo, y
      esperar media hora era media hora de la clienta esperando al pedo.

      Si el turno ya escaló, no se toca: esa charla ya está marcada y el cartel
      del modelo dice más que este.
    */
    // El del pedido viejo ya tiene su cartel, que dice qué falta: no se pisa.
    if (pagoViejo) alertaDeGuarda = true;
    if (!escalate && !guardaEscalo && !pagoViejo) {
      for (const contenido of contents) {
        if (contenido.kind !== 'text') continue;
        if (!prometeConsultar(contenido.text)) continue;
        await repos.conversations.setAttention(
          conversationId,
          true,
          motivoDeLaPromesa(contenido.text),
        );
        const marcada = await repos.conversations.get(conversationId);
        if (marcada) bus.emit({ type: 'conversation', conversation: marcada });
        log('info', `Prometió consultar (${conversationId}): marcada para que alguien conteste.`);
        alertaDeGuarda = true;
        break;
      }
    }

    /*
      "QUEDÓ ANOTADO" SIN PEDIDO: la charla se marca. Ver
      `core/policies/anotado-sin-pedido.ts` (la tarjeta del 16/12 para un
      pedido de Uber Eats que no estaba en ningún lado). Igual que la promesa:
      no toca el mensaje ni saca al bot, y no pisa un cartel que ya esté
      prendido por otra cosa.
    */
    if (!escalate && !guardaEscalo && !abiertos.length && !toolContext.effects.createdOrder) {
      for (const contenido of contents) {
        if (contenido.kind !== 'text') continue;
        if (!afirmaQueQuedoAnotado(contenido.text)) continue;
        const ahora = await repos.conversations.get(conversationId);
        if (ahora?.needsAttention) break;
        await repos.conversations.setAttention(
          conversationId,
          true,
          motivoDeAnotadoSinPedido(contenido.text),
        );
        const marcada = await repos.conversations.get(conversationId);
        if (marcada) bus.emit({ type: 'conversation', conversation: marcada });
        log('warn', `ANOTADO SIN PEDIDO (${conversationId}): marcada para que alguien lo mire.`);
        alertaDeGuarda = true;
        break;
      }
    }

    const cargado = toolContext.effects.createdOrder;
    if (cargado?.deliveryMode === 'cadete-miska' && cargado.deliveryDate !== localToday() && !toolContext.envioConfirmado) {
      await repos.conversations.setAttention(
        conversationId,
        true,
        `[envio] El bot tomó el pedido ${cargado.number} con nuestro cadete para el ${cargado.deliveryDate ?? 'día a confirmar'}` +
          `${cargado.deliveryTime ? ` (${cargado.deliveryTime})` : ''}. Confirmá que hay cadete y ` +
          'pasale el costo del envío a su zona, el total y el alias: el bot NO le pidió la ' +
          'transferencia todavía.',
      );
      const marcado = await repos.conversations.get(conversationId);
      if (marcado) bus.emit({ type: 'conversation', conversation: marcado });
      log('info', `Envío propio para otro día en el pedido ${cargado.number}: avisado al local.`);
      alertaDeGuarda = true;
    }
    if (cargado?.deliveryMode === 'cadete-miska' && cargado.deliveryDate === localToday()) {
      await repos.conversations.setAttention(
        conversationId,
        true,
        `[envio_hoy] El bot tomó el pedido ${cargado.number} con nuestro cadete para HOY` +
          `${cargado.deliveryTime ? ` (${cargado.deliveryTime})` : ''}. Confirmá que hay cadete y ` +
          'pasale el costo del envío a su zona, el total y el alias: el bot NO le pidió la ' +
          'transferencia todavía.',
      );
      const marcado = await repos.conversations.get(conversationId);
      if (marcado) bus.emit({ type: 'conversation', conversation: marcado });
      log('info', `Envío propio para hoy en el pedido ${cargado.number}: avisado al local.`);
      alertaDeGuarda = true;
    }

    /*
      La escalada de la guarda va acá y no arriba con la del modelo: `escalate`
      sale del resultado de las herramientas y ya se procesó. Que la charla pase
      a una persona es parte del arreglo, no un extra — el cliente va a
      preguntar cuánto sale el envío, y ese número no lo tenemos.
    */
    if (guardaEscalo) {
      await repos.conversations.setAttention(conversationId, true, motivoGuarda);
      await repos.conversations.setMode(conversationId, 'human');
      const marcada = await repos.conversations.get(conversationId);
      if (marcada) bus.emit({ type: 'conversation', conversation: marcada });
    }

    /*
      EL TERMÓMETRO DEL STOCK. SOLO ANOTA.

      El domingo el Box de Cookies Edición Limitada estuvo apagado todo el día y
      el bot lo ofreció igual 32 veces. Una clienta pagó, no había, hubo que
      devolverle la plata y llamó al local insultando.

      La causa era una contradicción de la ficha ("ofrecer SIEMPRE el Box de
      Cookies Edición Limitada" contra la lista de HOY NO HAY) y ya está
      arreglada ahí. `crear_pedido` además nunca deja cargar un agotado: lo
      valida `validateOrder`. Lo que quedaba abierto es que el bot PIDA LA PLATA
      igual, sin cargar nada, que es exactamente lo que pasó.

      POR QUÉ NO REEMPLAZA EL MENSAJE TODAVÍA, y esto es lo importante: no se
      puede medir. La disponibilidad es un booleano que el local prende y apaga
      durante el día y no guardamos su historia, así que probar los mensajes de
      ayer contra el stock de hoy da basura —marca "Cookie nutella" en un mensaje
      que decía "cookie nutella $5000" porque ayer sí había—. Una guarda que
      reescribe sin medir ya rompió trece respuestas correctas una vez.

      Así que anota, con el estado del stock DE ESE MOMENTO, que es el dato que
      falta. Con unos días de esto se puede decidir con números.
    */
    for (const contenido of contents) {
      if (contenido.kind !== 'text') continue;
      const agotados = products.filter((p) => !p.availableToday);
      const ofrecidos = ofreceLoQueNoHay(contenido.text, agotados);
      if (!ofrecidos.length) continue;
      const cobrando = vaACobrar(contenido.text);
      log(
        cobrando ? 'warn' : 'info',
        `STOCK: ofrecio algo que hoy no hay (${conversationId})` +
          `${cobrando ? ' Y ESTABA POR COBRARLO' : ''}: ` +
          `${ofrecidos.map((o) => o.name).join(', ')} — "${ofrecidos[0].oracion.slice(0, 90)}"`,
      );
    }

    /*
      El termómetro de precios. SOLO ANOTA, no toca el mensaje: ver el porqué en
      core/policies/precios.ts. Si esto queda callado unas semanas, la guarda que
      reescribe no hace falta; si se enciende, se escribe con casos reales.
    */
    for (const contenido of contents) {
      if (contenido.kind !== 'text') continue;
      for (const mal of preciosQueNoCoinciden(contenido.text, products)) {
        log(
          'warn',
          `PRECIO QUE NO COINCIDE (${conversationId}): dijo ${mal.dijo} de ${mal.producto}, ` +
            `el catálogo dice ${mal.catalogo}.`,
        );
      }
      const agotados = agotadosConPrecio(contenido.text, products);
      if (agotados.length) {
        log(
          'warn',
          `OFRECIÓ ALGO APAGADO (${conversationId}): ${agotados.join(', ')}.`,
        );
      }

      /*
        El termómetro de "quedó reservado". Solo anota, igual que el de precios,
        y por el mismo motivo: la frase vive en la misma burbuja que el total y
        el alias, que son correctos, así que reemplazarla se llevaría puesto lo
        que sí hay que decir. Lo que corresponde no es tapar la frase sino
        escribir otra, y de eso se ocupa la instrucción de `crear_pedido`.

        Esto mide si esa instrucción alcanzó. Si sigue encendido en unos días,
        ahí hay con qué escribir la guarda que reescribe — y, sobre todo, con
        qué saber por cuál texto reemplazarla.
      */
      if (diceQueQuedoReservado(contenido.text)) {
        const cobrado = abiertos.some((o) => o.paid > 0);
        if (!cobrado) {
          log(
            'warn',
            `DIJO QUE QUEDÓ RESERVADO SIN COBRAR (${conversationId}): ` +
              `"${contenido.text.slice(0, 120)}"`,
          );
        }
      }

      /*
        El termómetro del nombre. Mismo criterio que los dos de arriba: solo
        anota. La pregunta por el nombre casi siempre viaja pegada a los datos
        que sí hay que pedir —"pasame nombre y apellido, el teléfono y la hora"—
        así que tocar el texto se llevaría puesto lo que corresponde preguntar.

        Los dos casos se cuentan por separado porque tienen arreglos distintos.
        Preguntarlo DOS VECES es un problema del prompt: ya lo tenía escrito en
        la charla y no lo leyó. Preguntarlo TENIÉNDOLO es un problema de lo que
        le pasamos: hasta hoy el nombre del perfil de WhatsApp no le llegaba
        nunca, así que preguntaba porque de verdad no lo sabía.

        Si el segundo se apaga y el primero sigue encendido, ahí hay con qué
        escribir una guarda dura, y con qué saber qué tiene que decir.
      */
      if (pideElNombre(contenido.text)) {
        const perfil = nombreDeWhatsApp(contact.displayName);
        /*
          Tres lugares donde puede estar el nombre, y los tres cuentan: el que
          quedó guardado de un pedido anterior, el del pedido que YA se cargó
          en esta charla, y el del perfil de WhatsApp cuando trae apellido.
          El del pedido es el que faltaba: pasó que la clienta mandó el
          comprobante, dijo "a nombre de Milena Pachado", el pedido ya estaba
          cargado con ese nombre, y el bot igual se lo preguntó.
        */
        const enUnPedido = abiertos.find((o) => o.customerName?.trim())?.customerName ?? null;
        const conocido =
          contact.fullName ?? enUnPedido ?? (perfil?.pareceCompleto ? perfil.nombre : null);
        if (yaSePidioElNombre(history)) {
          log(
            'warn',
            `PIDIÓ EL NOMBRE DOS VECES (${conversationId}): "${contenido.text.slice(0, 120)}"`,
          );
        } else if (conocido) {
          log(
            'warn',
            `PIDIÓ EL NOMBRE TENIÉNDOLO (${conversationId}): sabíamos "${conocido}" — ` +
              `"${contenido.text.slice(0, 120)}"`,
          );
        }
      }
    }

    /*
      EL TIP DE LAS COOKIES VA ACÁ, DESPUÉS DE TODAS LAS GUARDAS.

      Es una regla de la ficha que el modelo cumplía el 35% de las veces, y el
      local la volvió a pedir. Ver core/policies/cookies.ts, que cuenta la
      medición y por qué la excepción del Box de Edición Limitada existe.

      Después de las guardas y no antes porque algunas reescriben la burbuja
      entera —la de la dirección sin cobrar, sin ir más lejos, que se dispara
      justo en este momento— y el tip quedaría pisado. Acá se agrega a lo
      último que se va a decir, sea lo que sea.

      Y se pega a la última burbuja en vez de mandar una aparte: son tres
      líneas de consejo, no merecen su propio globo, y el local lo pidió como
      "agregar al final".
    */
    const tip = tipDeCookies(abiertos.flatMap((o) => o.items ?? []));
    /*
      Y lo primero que se pregunta es si el modelo ya lo dijo EN ESTE TURNO.
      El primer día pasó dos veces de quince: el modelo escribió su versión
      —"Tip para disfrutar tus cookies…"— y abajo le pegamos la nuestra.
      El historial no lo sabía porque ese texto todavía no era historial.
    */
    const yaLoDiceEsteTurno = contents.some(
      (c) => c.kind === 'text' && hablaDelMicroondas(c.text),
    );
    if (
      tip &&
      !pagoViejo &&
      !yaLoDiceEsteTurno &&
      elComprobanteEntroRecien(history) &&
      !yaMandamosElTip(history)
    ) {
      const ultima = [...contents].reverse().find((c) => c.kind === 'text' && c.text.trim());
      if (ultima && ultima.kind === 'text') {
        ultima.text = `${ultima.text.trimEnd()}\n\n${tip}`;
      } else {
        contents.push({ kind: 'text', text: tip });
      }
      log('info', `Tip de cookies agregado (${conversationId}).`);
    }

    /*
      La foto del box navideño que el modelo no pidió. Ver `fotosDeBoxQueFaltan`:
      la regla está en el prompt y se cumplía una de cada tres veces.
    */
    const fotosDeBox = fotosDeBoxQueFaltan({
      textos: contents.flatMap((c) => (c.kind === 'text' ? [c.text] : [])),
      fotosDelTurno: toolContext.effects.photos?.length ?? 0,
      urlsDelTurno: toolContext.effects.photos?.map((f) => f.url) ?? [],
      hoy: localToday(),
      products,
      history,
      hayPedido: abiertos.length > 0 || !!toolContext.effects.createdOrder,
    });
    if (fotosDeBox.length) {
      toolContext.effects.photos = [
        ...(toolContext.effects.photos ?? []),
        ...fotosDeBox.map((p) => ({
          url: p.imageUrl!,
          alt: /^pan dulce/i.test(p.name) ? 'Pan dulces y budines rellenos (Pan dulce, todos los sabores)' : p.name,
        })),
      ];
      log(
        'info',
        `Foto de box agregada (${conversationId}): ${fotosDeBox.map((p) => p.name).join(', ')}`,
      );
    }

    // La foto del Degustación no muestra el precio: si el texto tampoco, se agrega.
    const faltaPrecio = precioDelDegustacion(
      contents.flatMap((c) => (c.kind === 'text' ? [c.text] : [])),
      toolContext.effects.photos?.map((f) => f.url) ?? [],
      products,
    );
    const ultimoTexto = [...contents].reverse().find((c) => c.kind === 'text' && c.text.trim());
    if (faltaPrecio && ultimoTexto?.kind === 'text') {
      ultimoTexto.text = `${ultimoTexto.text.trimEnd()}\n\n${faltaPrecio}`;
    }

    /*
      LAS FOTOS VAN PRIMERO. Siempre.

      Iban después, con el argumento de que una persona primero explica y
      después muestra. Era falso, y se vio en tres correcciones seguidas del
      local: el flyer del curso llegaba detrás del precio, la carta llegaba
      detrás de "ahí la tenés", y las fotos de las minis detrás de "ahí te mando
      las dos". Cuando la respuesta ES una foto, el texto que la acompaña es un
      epígrafe o un comentario, nunca un preámbulo — y un preámbulo que habla de
      una imagen que todavía no llegó se lee al revés.

      Con la foto adelante, el "ahí la tenés" deja de ser mentira. Igual el
      prompt pide que no se anuncie: la foto se explica sola.

      `unshift` con spread y no en un for, que invertiría el orden entre dos
      fotos: cuando manda la matilda y la oreo, tienen que llegar en ese orden.
    */
    const fotos = toolContext.effects.photos ?? [];
    if (fotos.length) {
      /*
        EL EPÍGRAFE NO SALE DOS VECES.

        `mandar_foto` acepta un texto que viaja como epígrafe de la imagen, y su
        resultado le pide al modelo que además escriba una línea. El modelo llena
        los dos, y a la clienta le llegan dos textos diciendo lo mismo con
        distintas palabras:

          [carta]  "Hola! Te paso la carta con los precios"
                   "Esta es la carta, contame qué producto te gustaría"

        La primera versión de esto comparaba los textos y descartaba el epígrafe
        solo si eran IDÉNTICOS. No alcanzó: casi nunca lo son, y el local lo
        volvió a reportar igual.

        La regla buena no es comparar, es de diseño: en este bot LA FOTO SALE
        ANTES QUE EL TEXTO, y el texto que va abajo ES el epígrafe. Así que si el
        turno trae texto, la imagen va sin leyenda; el epígrafe se queda solo
        cuando la foto viaja sola, para que no salga muda.

        Y el que sobrevive es el texto, no la leyenda: las burbujas pasan por
        `normalizeBubbles` —el signo de apertura, el anuncio de la foto, la
        acotación de guion, el lado del mostrador— y el epígrafe no pasa por
        ninguna. Entre dos textos, el revisado.
      */
      const hayTexto = contents.some((c) => c.kind === 'text' && c.text.trim());
      contents.unshift(
        ...fotos.map((f) => {
          if (hayTexto && f.caption) {
            log('info', `Epígrafe descartado (${conversationId}): "${f.caption.slice(0, 70)}"`);
          }
          return {
            kind: 'image' as const,
            url: f.url,
            caption: hayTexto || !f.caption ? undefined : sacarMalasPalabras(f.caption) || undefined,
            /*
              El rótulo va SIEMPRE, se caiga o no el epígrafe. No sale al canal
              —la clienta ve la foto sola, como corresponde— pero queda en el
              texto del mensaje guardado, que es lo que el modelo relee después.
              Esta línea es la que evita el "la segunda es el Box Requete Feliz"
              cuando la segunda era un desayuno de $40.000.
            */
            alt: f.alt,
          };
        }),
      );
    }

    /*
      El cliente ya escuchó la respuesta del equipo: recién ahora la consulta deja
      de ser contexto. Se limpia acá y no al contestarla en el panel, porque entre
      las dos cosas el turno puede fallar, y una consulta resuelta que no se borra
      hace que el modelo la anuncie de nuevo en cada turno de las próximas 48 h.

      Se relee en vez de mirar la foto del arranque, por dos cosas distintas: si
      en ESTE turno se abrió una consulta nueva, borrar por la foto la haría
      desaparecer y el equipo nunca se enteraría de que hay alguien esperando. Y
      si el turno escaló, la alerta no se toca: apagarla acá dejaba la charla en
      humano sin consulta y sin motivo, o sea el reporte del dueño exactamente,
      sin nada en pantalla que lo explicara.
    */
    const alCerrar = await repos.conversations.get(conversationId);
    if (alCerrar?.pendingReview?.resueltoEn) {
      await repos.conversations.clearReview(conversationId);
      // La guarda cuenta igual que una escalada del modelo: si no, la alerta que
      // acaba de prender se apagaría dos líneas después.
      if (!escalate && !alertaDeGuarda) {
        await repos.conversations.setAttention(conversationId, false, null);
      }
      const limpia = await repos.conversations.get(conversationId);
      if (limpia) bus.emit({ type: 'conversation', conversation: limpia });
    }

    /*
      SI ALGUIEN TOMÓ LA CHARLA MIENTRAS PENSÁBAMOS, ESTO NO SALE.

      El modo se mira al arrancar el turno, y desde ahí hasta acá pasan varios
      segundos: la llamada al modelo, las rondas de herramientas, el tipeo
      simulado. Apretar "Tomar yo" en el medio no alcanzaba para frenar una
      respuesta que ya estaba escrita, y por eso desde el local se veía como un
      delay: el bot contestaba una vez más y recién después se callaba.

      Se descarta al final y no antes a propósito. Todo lo que el turno haya
      hecho por el camino —cargar el pedido, abrir una consulta, prender la
      alerta— ya está guardado y sigue valiendo. Lo único que no sale es el
      mensaje, que es justamente lo que la persona quiso evitar cuando tomó la
      conversación.

      La escalada es la excepción: ahí el modo lo cambió este mismo turno.
    */
    const tomada = (this.#tomadaPorPersona.get(conversationId) ?? 0) > arrancoEn;
    if (tomada && !escalate && !guardaEscalo) {
      log('info', `Respuesta descartada (${conversationId}): la tomó una persona en el medio.`);
      await this.#marcarContestadoPorPersona(conversationId);
      return;
    }

    /*
      Y TAMPOCO SALE SI UNA PERSONA YA CONTESTÓ MIENTRAS PENSÁBAMOS.

      Mirar solo "tomar yo" no alcanzaba, porque casi nunca lo aprietan: el panel
      deja escribir con la charla en modo bot —lo dice el propio cuadro de
      texto— y así trabajan. Entonces contestaban rápido, con un mensaje rápido,
      y unos segundos después salía encima la respuesta que el bot ya tenía
      escrita.

      Medido: 18 veces en cuatro días el bot habló justo después de una persona
      del local, entre 0 y 9 segundos, sin que la clienta dijera nada en el
      medio. Varias repitiendo lo mismo que la persona acababa de mandar:

        LOCAL: nuestra direccion es Marcos Paz 473, podes pedir el uber envio...
        BOT:   Nuestra dirección es Marcos Paz 473. Pedís el Uber moto...

      Acá no hay excepción para la escalada, al revés que arriba. La de arriba la
      necesita porque escalar cambia el modo en ESTE turno y se marcaría sola;
      un turno nunca escribe con author 'human', así que esto no puede
      autodispararse. Y si una persona ya contestó, el "ya le paso la consulta"
      sobra igual.

      Además se marca el entrante como contestado: la respuesta correcta ya la
      dio la persona, así que el bot se queda callado hasta que la clienta vuelva
      a escribir. Es exactamente lo que pidió el local.
    */
    const contestoUnaPersona = (this.#contestoUnaPersona.get(conversationId) ?? 0) > arrancoEn;
    if (contestoUnaPersona) {
      log(
        'info',
        `Respuesta descartada (${conversationId}): contestó una persona mientras el bot pensaba.`,
      );
      await this.#marcarContestadoPorPersona(conversationId);
      return;
    }

    await this.#send(conversationId, juntarLosGlobitos(contents), {
      author: 'bot',
      intent: turn.intent,
      handler: escalate || guardaEscalo ? 'escalate' : 'agent',
      quickReplyKey: toolContext.effects.quickReplyUsed,
      metrics: {
        latencyMs: turn.latencyMs,
        inputTokens: turn.inputTokens,
        outputTokens: turn.outputTokens,
        cacheReadTokens: turn.cacheReadTokens,
        costUsd: turn.costUsd,
        model: turn.model,
      },
    });
  }

  /** Envío usado por el pipeline y por el panel (mensajes del operador). */
  async #send(
    conversationId: string,
    contents: OutboundContent[],
    opts: SendOptions,
  ): Promise<void> {
    /*
      Los tres caminos del panel —escribir, mandar una foto, mandar un mensaje
      rápido— pasan por acá con author 'human'. Marcarlo en este punto y no en
      cada uno es lo que evita que mañana aparezca un cuarto camino sin marca.
    */
    if (opts.author === 'human') this.#contestoUnaPersona.set(conversationId, Date.now());

    const conversation = await this.#repos.conversations.get(conversationId);
    if (!conversation) return;
    const adapter = this.#resolve(conversation.channel);
    if (!adapter) {
      log('error', `No hay adapter activo para ${conversation.channel}; no envío nada.`);
      return;
    }
    await deliver({
      repos: this.#repos,
      adapter,
      conversation,
      settings: await this.#repos.settings.read(),
      contents,
      author: opts.author,
      intent: opts.intent,
      handler: opts.handler,
      quickReplyKey: opts.quickReplyKey,
      metrics: opts.metrics,
      humanize: opts.humanize,
    });
  }

  /**
   * El operador movió el modo desde el panel.
   *
   * La racha de errores pertenece a una sesión del bot que ya terminó: si no se
   * borra, el primer tropiezo después de la devolución manda la charla a humano
   * con un motivo viejo y ajeno.
   */
  async marcarCambioDeModo(conversationId: string, mode: ConversationMode): Promise<void> {
    this.#errorStreak.delete(conversationId);
    if (mode !== 'bot') {
      this.#tomadaPorPersona.set(conversationId, Date.now());
      return;
    }

    this.#devueltaAlBot.set(conversationId, Date.now());

    /*
      AL DEVOLVERLA AL BOT, LO DE ANTES YA ESTÁ ATENDIDO.

      El local: "cuando se devuelva al bot, que no agarre esa última interacción
      a procesar con IA, ya que se supone que la respondió un humano".

      Devolver la charla es decir "de acá en adelante seguí vos", no "leete lo
      que me perdí". Mientras la atendía una persona pasaron cosas —la clienta
      escribió, alguien contestó, quedó un turno a medio programar— y cualquiera
      de esas puede terminar en un turno que conteste algo que ya fue
      contestado. Se cierra la cuenta acá, de una vez, en vez de tapar cada
      camino por separado:

        · el temporizador pendiente se cancela;
        · el permiso de "contestá aunque ya esté contestado" se borra, porque un
          turno que se saltea temprano —modo humano, bot apagado— lo deja puesto
          y el siguiente turno lo usa sin que nadie lo haya pedido;
        · y el último mensaje de la clienta queda marcado como contestado.

      El bot arranca limpio con lo próximo que ella escriba, que es exactamente
      lo que se espera de apretar ese botón.

      OJO CON EL ORDEN: la ruta que resuelve una consulta llama a esto ANTES de
      `resumeAfterReview`. Ese es el único caso donde el bot sí tiene que hablar
      sin que la clienta escriba —le debe la respuesta del local— y funciona
      porque vuelve a pedir el permiso después de que esto lo borra. Si algún día
      alguien invierte ese orden, el bot se queda mudo con la clienta esperando.
    */
    const pendiente = this.#pending.get(conversationId);
    if (pendiente) {
      clearTimeout(pendiente);
      this.#pending.delete(conversationId);
    }
    this.#forzar.delete(conversationId);
    await this.#marcarContestadoPorPersona(conversationId);
  }

  /**
   * El equipo contestó una consulta de modificación: el bot retoma la charla.
   *
   * Hace falta un empujón explícito porque el cliente ya escribió y quedó
   * esperando: sin esto, la respuesta del local queda guardada y el bot no dice
   * nada hasta que la persona vuelva a escribir, que es justo la sensación de
   * "me dejaron colgado" que hay que evitar. Se borra la marca de agua porque el
   * último entrante ya fue contestado ("lo estoy consultando") y sin eso el turno
   * se saltearía solo.
   */
  async resumeAfterReview(conversationId: string): Promise<void> {
    this.#forzar.add(conversationId);
    this.#scheduleAgentTurn(conversationId);
  }

  /**
   * Contestó una persona, así que el turno que el debounce dejó pendiente no
   * tiene que volver a hablar sobre el mismo mensaje del cliente.
   *
   * Contrapartida asumida: después de un mensaje del operador el bot se queda
   * callado sobre ese entrante hasta que el cliente escriba de nuevo. Es lo que
   * corresponde: cuando habla una persona, manda la persona.
   */
  async #marcarContestadoPorPersona(conversationId: string): Promise<void> {
    const previos = await this.#repos.messages.history(conversationId, 10);
    const ultimo = [...previos].reverse().find((m) => m.direction === 'in');
    if (ultimo) this.#answered.set(conversationId, ultimo.id);
  }

  /** API pública para que un operador escriba desde el panel. */
  async sendAsOperator(conversationId: string, text: string): Promise<void> {
    /*
      Si había una consulta de modificación abierta, este mensaje LA CONTESTA.

      El equipo contesta escribiéndole al cliente, no apretando el botón del
      panel: es lo natural, y es lo que hicieron. Sin esto la consulta quedaba
      abierta para siempre y el bot seguía diciendo "todavía la estoy
      consultando" mientras el historial mostraba a una persona diciendo que sí.
      El cliente insistía, el bot se disculpaba y volvía a decir lo mismo.
    */
    const conversacion = await this.#repos.conversations.get(conversationId);
    if (conversacion?.pendingReview && !conversacion.pendingReview.resueltoEn) {
      await this.#repos.conversations.answerReview(conversationId, text, true);
      await this.#repos.conversations.setAttention(conversationId, false, null);
      const refrescada = await this.#repos.conversations.get(conversationId);
      if (refrescada) bus.emit({ type: 'conversation', conversation: refrescada });
      log('info', `Consulta cerrada por un mensaje del operador (${conversationId})`);
    }

    await this.#marcarContestadoPorPersona(conversationId);
    await this.#send(conversationId, [{ kind: 'text', text }], {
      author: 'human',
      handler: 'operator',
      humanize: false,
    });
  }

  /**
   * API pública para que un operador mande una foto desde el panel.
   *
   * Existe porque la mitad de las respuestas del local son una imagen: la
   * carta, el flyer del curso, la foto de la mini torta. Hasta acá el operador
   * que tomaba la charla solo podía escribir, así que abría WhatsApp en el
   * celular para mandar una foto y a partir de ahí la conversación quedaba
   * partida en dos lugares.
   *
   * Solo HTTPS, por lo mismo que el `mandar_foto` del bot: Meta descarga la
   * imagen desde afuera y con cualquier otra cosa falla sin decir nada.
   */
  async sendPhotoAsOperator(
    conversationId: string,
    url: string,
    caption?: string,
  ): Promise<boolean> {
    if (!/^https:\/\/\S+$/i.test(url)) return false;
    await this.#marcarContestadoPorPersona(conversationId);
    await this.#send(conversationId, [{ kind: 'image', url, caption: caption?.trim() || undefined }], {
      author: 'human',
      handler: 'operator',
      humanize: false,
    });
    return true;
  }

  /** API pública para reenviar un mensaje rápido desde el panel. */
  async sendQuickReply(conversationId: string, key: string): Promise<boolean> {
    const qr = await this.#repos.quickReplies.get(key);
    if (!qr) return false;
    await this.#marcarContestadoPorPersona(conversationId);
    const [settings, products] = await Promise.all([
      this.#repos.settings.read(),
      this.#repos.products.list(),
    ]);
    const text = renderQuickReply(qr.body, settings, products);
    await this.#repos.quickReplies.countUse(key);
    await this.#send(conversationId, [{ kind: 'text', text }], {
      author: 'human',
      intent: 'mensaje_rapido',
      handler: 'operator',
      quickReplyKey: key,
      humanize: false,
    });
    return true;
  }

  /** Expuesto para pruebas del retardo de tipeo. */
  static typingDelay = typingDelay;
}

/**
 * La hora anotada del pedido, si empieza al menos una hora después de ahora,
 * dicha para la clienta: "14:00 a 21:00" → "de 14 a 21 hs", "16:30" → "a las
 * 16:30 hs". Si no tiene hora o es ya, nada.
 */
export function franjaDeMasTarde(hora: string | null | undefined, ahora: number): string | null {
  if (!hora) return null;
  const horas = [...hora.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\b/g)].map((m) => ({
    h: Number(m[1]),
    min: m[2] && m[2] !== '00' ? m[2] : null,
  }));
  if (!horas.length || horas[0].h > 23 || horas[0].h < ahora + 1) return null;
  const dicha = (x: { h: number; min: string | null }) => (x.min ? `${x.h}:${x.min}` : `${x.h}`);
  return horas.length > 1
    ? `de ${dicha(horas[0])} a ${dicha(horas[1])} hs`
    : `a las ${dicha(horas[0])} hs`;
}
