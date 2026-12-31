/**
 * ENTRADA. Convierte un `InboundMessage` canónico en estado persistido y decide
 * si vale la pena seguir procesando.
 *
 * Responsabilidades (y nada más):
 *  - resolver/crear contacto y conversación
 *  - deduplicar reintentos de webhook (por conversación: el id de mensaje de
 *    Telegram es correlativo por chat, no global)
 *  - guardar el mensaje
 *  - publicar el evento para el panel
 *
 * No decide respuestas. Eso es del router.
 */

import type { Repositories } from '../store/repositories.js';
import { bus, log } from '../events/bus.js';
import type { Contact, Conversation, StoredMessage } from '../types/domain.js';
import { describeInbound, type InboundMessage } from '../types/message.js';

export type IngressResult =
  | { conversation: Conversation; contact: Contact; stored: StoredMessage; duplicado?: false }
  /** Ya lo teníamos: la plataforma lo reintentó. Sin `stored`, pero con la charla. */
  | { conversation: Conversation; contact: Contact; duplicado: true; stored?: undefined };

/** Postgres: violación de restricción única. */
const UNIQUE_VIOLATION = '23505';

export async function ingest(
  repos: Repositories,
  inbound: InboundMessage,
): Promise<IngressResult | null> {
  /*
    El contacto y la conversación se resuelven ANTES de deduplicar, porque el id
    de mensaje de Telegram es correlativo por chat: sin saber de qué conversación
    hablamos, el mensaje 1 de un cliente nuevo parecía el reintento del mensaje 1
    de otro y se descartaba. Cuesta que un reintento de webhook bumpee
    `contacts.last_seen_at`; `conversations.ensure` no toca `updated_at`, así que
    el orden de la bandeja no se altera.
  */
  const contact = await repos.contacts.upsert(inbound.channel, inbound.contact);
  const conversation = await repos.conversations.ensure(
    inbound.channel,
    inbound.ref.externalId,
    contact.id,
  );

  if (await repos.messages.alreadyProcessed(conversation.id, inbound.channelMessageId)) {
    // La conversación y no el canal: los ids de Telegram se repiten entre chats,
    // así que sin ella dos líneas idénticas pueden ser dos charlas distintas.
    log('info', `Mensaje duplicado ignorado (${conversation.id} ${inbound.channelMessageId})`);
    /*
      Se devuelve la conversación igual, y no null a secas.

      Un duplicado casi siempre es un reintento de la plataforma, y desde que el
      webhook contesta 500 cuando algo falla, esos reintentos son nuestros: si
      el primer intento alcanzó a GUARDAR el mensaje pero se cayó antes de
      programar la respuesta, el mensaje quedaba en la bandeja y el bot no lo
      contestaba nunca. Con la conversación en la mano, quien llama puede
      volver a programar el turno — y eso es seguro porque el turno se saltea
      solo si ese mismo mensaje ya fue contestado.
    */
    return { conversation, contact, duplicado: true };
  }

  const text = describeInbound(inbound.content);

  /*
    QUÉ MENSAJE MARCÓ (monitor, 30/12). Camila respondió sobre la foto del
    Popurrí "este box quiero" y el bot, que no veía la marca, le cobró el
    Degustación. WhatsApp manda el id del mensaje citado: se guarda su texto.
  */
  const cita = inbound.replyToChannelMessageId
    ? await repos.messages.textoCitado(conversation.id, inbound.replyToChannelMessageId)
    : null;

  let stored: StoredMessage;
  try {
    stored = await repos.messages.insert({
      conversationId: conversation.id,
      channel: inbound.channel,
      channelMessageId: inbound.channelMessageId,
      direction: 'in',
      author: 'human',
      contentKind: inbound.content.kind,
      text,
      payload: cita ? { ...inbound.content, cita } : inbound.content,
      intent: null,
      handler: null,
      latencyMs: null,
      inputTokens: null,
      outputTokens: null,
      cacheReadTokens: null,
      costUsd: null,
      model: null,
      error: null,
    });
  } catch (err) {
    // Carrera entre dos webhooks con el mismo id: el índice único la frena. El
    // chequeo de arriba cubre el caso normal; esto cubre el simultáneo.
    if ((err as { code?: string }).code === UNIQUE_VIOLATION) {
      log('info', `Carrera de deduplicación resuelta por el índice (${inbound.channelMessageId})`);
      return null;
    }
    throw err;
  }

  await repos.conversations.markInbound(conversation.id, text, null);

  const refreshed = (await repos.conversations.get(conversation.id))!;
  bus.emit({ type: 'message', conversationId: conversation.id, message: stored });
  bus.emit({ type: 'conversation', conversation: refreshed });

  return { conversation: refreshed, contact, stored };
}
