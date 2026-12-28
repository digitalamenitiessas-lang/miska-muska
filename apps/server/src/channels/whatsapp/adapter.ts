/**
 * Adaptador de WhatsApp Cloud API (Meta Graph API).
 *
 * Es el destino final del proyecto, y ya está implementado: cuando lleguen las
 * credenciales de Meta se completan las 5 variables de entorno, se agrega
 * 'whatsapp' a `activeChannels` desde el panel, y el resto del sistema no cambia.
 *
 * Diferencias reales frente a Telegram que este archivo absorbe:
 *  - VENTANA DE 24 h: fuera de ella solo se pueden enviar plantillas aprobadas.
 *    No lo adivinamos: mandamos y traducimos el error 131047 a
 *    `outsideServiceWindow`, que el egress convierte en una alerta del panel.
 *  - Límites de interactividad: 3 botones de 20 caracteres, 10 filas de lista.
 *    Declarados en `capabilities`; el degradado genérico se ocupa del resto.
 *  - Firma HMAC del webhook (X-Hub-Signature-256) sobre el cuerpo CRUDO.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../../config.js';
import { log } from '../../core/events/bus.js';
import type { ChannelAdapter, ChannelCapabilities, InboundSink, MediaPayload } from '../../core/types/channel.js';
import type {
  ConversationRef,
  InboundContent,
  InboundMessage,
  OutboundMessage,
  SendResult,
} from '../../core/types/message.js';
import { newId } from '../../core/store/db.js';

/** Para que el id de la cuenta salga una sola vez y no en cada mensaje. */
let idDeLaCuentaAnotado = false;

const CAPABILITIES: ChannelCapabilities = {
  maxTextLength: 4096,
  maxButtons: 3,
  maxButtonTitleLength: 20,
  maxListRows: 10,
  supportsImages: true,
  supportsDocuments: true,
  supportsTypingIndicator: true,
  supportsReadReceipts: true,
  hasServiceWindow: true,
  serviceWindowHours: 24,
};

/** Meta: "más de 24 h desde la última respuesta del cliente". */
const OUTSIDE_WINDOW_CODES = new Set([131047, 131026]);

/*
  Rechazos pasajeros de Meta: el mensaje no salió y repetirlo suele andar.
  1 y 2: servicio caído un momento · 131000: "something went wrong" · 131016:
  servicio no disponible · 4, 80007, 130429, 131056: demasiados mensajes juntos.
*/
const TEMPORARY_CODES = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056]);

/** La conexión ni se abrió, así que es seguro que no salió nada. */
const NEVER_CONNECTED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);

/**
 * Cuánto esperamos a que Graph conteste antes de darlo por perdido.
 *
 * Node no pone ninguno: el default de undici son 300 segundos. Y estos `fetch`
 * no se esperan en cualquier lado — el de enviar corre DENTRO del turno, con
 * la conversación tomada en el mutex del pipeline. Con tres burbujas y un
 * Graph colgado, esa charla queda trabada un cuarto de hora, y el debounce de
 * los mensajes que van llegando la reprograma sin poder entrar nunca.
 *
 * Quince segundos es holgado para una API que normalmente contesta en menos de
 * uno. Que falle rápido es mejor: el error se ve en el panel y alguien puede
 * escribir a mano, que es exactamente lo que no se puede hacer mientras el
 * mutex está tomado.
 */
const TIMEOUT_MS = 15_000;

/*
  USUARIOS CON NOMBRE DE USUARIO (BSUID).

  Desde que WhatsApp tiene nombres de usuario, quien usa uno puede escribir sin
  que Meta mande su teléfono: `from` y `wa_id` no vienen, y en su lugar vienen
  `from_user_id` y `user_id`, un id propio de este negocio ("AR.1234..."). El
  18/12/2026 esos mensajes fallaban al guardarse (el contacto quedaba sin id) y
  la clienta no recibía respuesta. Ahora el id es el BSUID cuando no hay
  teléfono, y para contestarle se manda `recipient` en vez de `to`.
*/
interface WaContact {
  wa_id?: string;
  user_id?: string;
  profile?: { name?: string; username?: string };
}

/** ¿Es un id de usuario de WhatsApp (BSUID) y no un teléfono? */
export const esBsuid = (id: string): boolean => /^[A-Z]{2}\./.test(id);

interface WaMessage {
  id: string;
  from?: string;
  from_user_id?: string;
  timestamp: string;
  type: string;
  text?: { body: string };
  image?: { id: string; mime_type?: string; caption?: string };
  document?: { id: string; filename?: string; mime_type?: string; caption?: string };
  audio?: { id: string; mime_type?: string; voice?: boolean };
  video?: { id: string; mime_type?: string; caption?: string };
  sticker?: { id: string };
  location?: { latitude: number; longitude: number; name?: string; address?: string };
  contacts?: Array<{ name?: { formatted_name?: string }; phones?: Array<{ phone?: string }> }>;
  interactive?: {
    type: string;
    button_reply?: { id: string; title: string };
    list_reply?: { id: string; title: string; description?: string };
  };
  button?: { payload?: string; text?: string };
  context?: { id?: string };
}

interface WaWebhook {
  object?: string;
  entry?: Array<{
    id: string;
    changes?: Array<{
      field: string;
      value: {
        metadata?: { phone_number_id?: string; display_phone_number?: string };
        contacts?: WaContact[];
        messages?: WaMessage[];
        statuses?: Array<{ id: string; status: string; errors?: Array<{ code: number; title: string }> }>;
      };
    }>;
  }>;
}

export class WhatsAppAdapter implements ChannelAdapter {
  readonly id = 'whatsapp' as const;
  readonly capabilities = CAPABILITIES;

  #sink: InboundSink | null = null;

  async start(sink: InboundSink): Promise<void> {
    this.#sink = sink;
    if (!config.whatsapp.accessToken || !config.whatsapp.phoneNumberId) {
      log('warn', 'WhatsApp sin credenciales: el canal queda inactivo (esperado hasta migrar).');
      return;
    }
    log('info', 'WhatsApp listo. Los mensajes entran por POST /webhooks/whatsapp.');
  }

  async stop(): Promise<void> {
    this.#sink = null;
  }

  /** Handshake GET que Meta hace al guardar la URL del webhook. */
  verifyWebhook(query: Record<string, string | undefined>): string | null {
    if (
      query['hub.mode'] === 'subscribe' &&
      query['hub.verify_token'] === config.whatsapp.verifyToken &&
      config.whatsapp.verifyToken
    ) {
      return query['hub.challenge'] ?? '';
    }
    return null;
  }

  /**
   * Valida la firma HMAC. `raw` tiene que ser el cuerpo tal como llegó: si se
   * re-serializa el JSON, la firma no coincide nunca.
   */
  verifySignature(raw: string, signatureHeader: string | undefined): boolean {
    const secret = config.whatsapp.appSecret;
    if (!secret) return true; // sin app secret configurado no se valida
    if (!signatureHeader?.startsWith('sha256=')) return false;
    const expected = createHmac('sha256', secret).update(raw, 'utf8').digest('hex');
    const received = signatureHeader.slice('sha256='.length);
    if (expected.length !== received.length) return false;
    return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(received, 'hex'));
  }

  parseWebhook(body: unknown): InboundMessage[] {
    const payload = body as WaWebhook;
    if (payload?.object !== 'whatsapp_business_account') return [];

    const out: InboundMessage[] = [];
    for (const entry of payload.entry ?? []) {
      /*
        EL ID DE LA CUENTA, UNA VEZ Y AL LOG.

        Meta lo manda en cada webhook y lo estábamos tirando. Hace falta para
        pedirle a la Graph API cuánto se está cobrando por los mensajes, que
        desde octubre de 2026 dejaron de ser gratis: sin este número no hay
        forma de consultar la analítica, y el token del servidor no tiene
        permiso para enumerar cuentas y encontrarlo solo.

        Solo se anota, una vez por arranque. No toca la base ni el flujo: este
        método corre para CADA mensaje que entra, y acá un error deja al local
        sin WhatsApp. Es un identificador, no una credencial.
      */
      if (!idDeLaCuentaAnotado && entry.id) {
        idDeLaCuentaAnotado = true;
        log('info', `Cuenta de WhatsApp Business: ${entry.id}`);
      }
      for (const change of entry.changes ?? []) {
        const value = change.value;

        // Reportes de entrega/lectura: no son mensajes, pero los errores importan.
        for (const status of value.statuses ?? []) {
          if (status.errors?.length) {
            log('warn', `WhatsApp reportó un error de entrega (${status.id})`, status.errors);
          }
        }

        const contactsByWaId = new Map(
          (value.contacts ?? []).flatMap((c) =>
            [c.wa_id, c.user_id].filter((k): k is string => !!k).map((k) => [k, c] as const),
          ),
        );

        for (const msg of value.messages ?? []) {
          const content = this.#content(msg);
          if (!content) continue;
          const quien = msg.from ?? msg.from_user_id;
          if (!quien) {
            log('warn', `Mensaje de WhatsApp sin remitente (${msg.id}), campos: ${Object.keys(msg).join(', ')}`);
            continue;
          }
          const profile = contactsByWaId.get(quien);
          out.push({
            id: newId('in_'),
            channel: this.id,
            channelMessageId: msg.id,
            ref: {
              channel: this.id,
              externalId: quien,
              businessPhoneId: value.metadata?.phone_number_id,
              businessAccountId: entry.id,
            },
            contact: {
              externalId: quien,
              displayName:
                profile?.profile?.name ??
                (profile?.profile?.username ? `@${profile.profile.username}` : msg.from ? `+${msg.from}` : 'Cliente de WhatsApp'),
              username: profile?.profile?.username,
              // En WhatsApp el wa_id ES el teléfono en E.164 sin '+'. Con BSUID no hay teléfono.
              phone: msg.from ? `+${msg.from}` : undefined,
            },
            timestamp: new Date(Number(msg.timestamp) * 1000).toISOString(),
            content,
            replyToChannelMessageId: msg.context?.id,
            raw: msg,
          });
        }
      }
    }
    return out;
  }

  #content(msg: WaMessage): InboundContent | null {
    switch (msg.type) {
      case 'text':
        return msg.text?.body ? { kind: 'text', text: msg.text.body } : null;
      case 'interactive': {
        const reply = msg.interactive?.button_reply ?? msg.interactive?.list_reply;
        return reply ? { kind: 'interactive', replyId: reply.id, title: reply.title } : null;
      }
      case 'button':
        return msg.button?.text
          ? { kind: 'interactive', replyId: msg.button.payload ?? msg.button.text, title: msg.button.text }
          : null;
      case 'image':
        return msg.image
          ? { kind: 'image', mediaId: msg.image.id, mimeType: msg.image.mime_type, caption: msg.image.caption }
          : null;
      case 'document':
        return msg.document
          ? {
              kind: 'document',
              mediaId: msg.document.id,
              filename: msg.document.filename,
              mimeType: msg.document.mime_type,
              caption: msg.document.caption,
            }
          : null;
      case 'audio':
        return msg.audio
          ? { kind: 'audio', mediaId: msg.audio.id, mimeType: msg.audio.mime_type, voice: msg.audio.voice }
          : null;
      case 'video':
        return msg.video
          ? { kind: 'video', mediaId: msg.video.id, mimeType: msg.video.mime_type, caption: msg.video.caption }
          : null;
      case 'sticker':
        return msg.sticker ? { kind: 'sticker', mediaId: msg.sticker.id } : null;
      case 'location':
        return msg.location
          ? {
              kind: 'location',
              latitude: msg.location.latitude,
              longitude: msg.location.longitude,
              name: msg.location.name,
              address: msg.location.address,
            }
          : null;
      case 'contacts': {
        const first = msg.contacts?.[0];
        return {
          kind: 'contact',
          name: first?.name?.formatted_name ?? 'contacto',
          phones: (first?.phones ?? []).map((p) => p.phone ?? '').filter(Boolean),
        };
      }
      default:
        return { kind: 'unsupported', description: `mensaje de WhatsApp tipo ${msg.type}` };
    }
  }

  // --- salida -------------------------------------------------------------

  async send(message: OutboundMessage): Promise<SendResult> {
    const to = message.ref.externalId;
    const content = message.content;
    let body: Record<string, unknown>;

    switch (content.kind) {
      case 'text':
        body = {
          type: 'text',
          text: { body: content.text, preview_url: content.previewUrl ?? false },
        };
        break;

      case 'buttons':
        body = {
          type: 'interactive',
          interactive: {
            type: 'button',
            body: { text: content.text.slice(0, 1024) },
            ...(content.footer ? { footer: { text: content.footer.slice(0, 60) } } : {}),
            action: {
              buttons: content.buttons.slice(0, 3).map((b) => ({
                type: 'reply',
                reply: { id: b.id, title: b.title.slice(0, 20) },
              })),
            },
          },
        };
        break;

      case 'list':
        body = {
          type: 'interactive',
          interactive: {
            type: 'list',
            body: { text: content.text.slice(0, 1024) },
            ...(content.footer ? { footer: { text: content.footer.slice(0, 60) } } : {}),
            action: {
              button: content.buttonLabel.slice(0, 20),
              sections: content.sections.map((s) => ({
                title: s.title.slice(0, 24),
                rows: s.rows.map((r) => ({
                  id: r.id,
                  title: r.title.slice(0, 24),
                  ...(r.description ? { description: r.description.slice(0, 72) } : {}),
                })),
              })),
            },
          },
        };
        break;

      case 'image': {
        const id = content.url ? await this.#idDeFoto(content.url) : null;
        body = {
          type: 'image',
          image: id ? { id, caption: content.caption } : { link: content.url, caption: content.caption },
        };
        break;
      }

      case 'document':
        body = {
          type: 'document',
          document: { link: content.url, filename: content.filename, caption: content.caption },
        };
        break;

      case 'template':
        body = {
          type: 'template',
          template: {
            name: content.name,
            language: { code: content.language },
            components: content.variables.length
              ? [
                  {
                    type: 'body',
                    parameters: content.variables.map((text) => ({ type: 'text', text })),
                  },
                ]
              : [],
          },
        };
        break;

      case 'typing':
        return { ok: true };
    }

    // A un BSUID se le escribe con `recipient`, no con `to` (ver arriba).
    const destino = esBsuid(to) ? { recipient: to } : { to };
    return this.#post({ messaging_product: 'whatsapp', recipient_type: 'individual', ...destino, ...body });
  }

  /**
   * Marca leído y muestra "escribiendo…" en el mismo request. En Cloud API el
   * indicador de tipeo viaja junto al acuse de lectura.
   */
  async markRead(channelMessageId: string): Promise<void> {
    await this.#post({
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: channelMessageId,
      typing_indicator: { type: 'text' },
    });
  }

  async setTyping(_ref: ConversationRef): Promise<void> {
    // Cubierto por `markRead`; sin un message_id no hay a qué asociarlo.
  }

  async downloadMedia(mediaId: string, maxBytes?: number): Promise<MediaPayload> {
    const meta = await this.#get<{ url: string; mime_type: string; file_size?: number }>(mediaId);
    /*
      Un documento de WhatsApp puede pesar 100 MB. La metadata trae el tamaño en
      la misma llamada que la dirección, así que se decide antes de bajar nada.
    */
    if (maxBytes && meta.file_size && meta.file_size > maxBytes) {
      throw new Error(`El archivo pesa ${meta.file_size} bytes y el tope es ${maxBytes}.`);
    }
    // Con techo de tiempo: una descarga colgada deja el archivo en memoria y un
    // lugar de la cola de descargas tomado hasta que alguien reinicie el bot.
    const res = await fetch(meta.url, {
      headers: { authorization: `Bearer ${config.whatsapp.accessToken}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`No pude descargar el archivo: ${res.status}`);
    const declarado = Number(res.headers.get('content-length'));
    if (maxBytes && Number.isFinite(declarado) && declarado > maxBytes) {
      throw new Error(`El archivo pesa ${declarado} bytes y el tope es ${maxBytes}.`);
    }
    return { data: Buffer.from(await res.arrayBuffer()), mimeType: meta.mime_type };
  }

  async health(): Promise<{ ok: boolean; detail?: string }> {
    if (!config.whatsapp.accessToken || !config.whatsapp.phoneNumberId) {
      return { ok: false, detail: 'Faltan WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID' };
    }
    try {
      const info = await this.#get<{ display_phone_number?: string; verified_name?: string }>(
        config.whatsapp.phoneNumberId,
      );
      return { ok: true, detail: `${info.verified_name ?? ''} ${info.display_phone_number ?? ''}`.trim() };
    } catch (err) {
      return { ok: false, detail: (err as Error).message };
    }
  }

  // --- transporte ---------------------------------------------------------

  /*
    LAS FOTOS SE SUBEN A WHATSAPP UNA VEZ Y SE MANDAN POR ID.

    Con `link`, cada foto que manda el bot la tiene que bajar Meta de nuestro
    servidor en ese momento, y si tarda, no llega: "Media upload error — Your
    server hosting media content did not respond back in time" (131053). El
    16 y 17/12 fallaron así 30 fotos de unas 350, casi todas las de los box
    navideños, y el cliente se quedaba con el texto "te paso la foto" y sin
    foto.

    Subida una vez, Meta la guarda 30 días y la manda desde su lado. Se guarda
    el id una semana en memoria; si el bot se reinicia, se vuelve a subir la
    primera vez que se use. Si la subida falla, se manda con `link` como antes.
  */
  #fotos = new Map<string, { id: string; hasta: number }>();

  async #idDeFoto(url: string): Promise<string | null> {
    const guardada = this.#fotos.get(url);
    if (guardada && guardada.hasta > Date.now()) return guardada.id;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return null;
      const tipo = (res.headers.get('content-type') ?? '').split(';')[0].trim();
      // WhatsApp solo acepta JPEG y PNG como imagen.
      if (tipo !== 'image/jpeg' && tipo !== 'image/png') return null;
      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', tipo);
      form.append(
        'file',
        new Blob([await res.arrayBuffer()], { type: tipo }),
        tipo === 'image/png' ? 'foto.png' : 'foto.jpg',
      );
      const subida = await fetch(`${this.#base()}/${config.whatsapp.phoneNumberId}/media`, {
        method: 'POST',
        headers: { authorization: `Bearer ${config.whatsapp.accessToken}` },
        body: form,
        signal: AbortSignal.timeout(30_000),
      });
      const data = (await subida.json().catch(() => ({}))) as { id?: string };
      if (!subida.ok || !data.id) {
        log('warn', `No pude subir la foto a WhatsApp, va con link (${url})`, data);
        return null;
      }
      this.#fotos.set(url, { id: data.id, hasta: Date.now() + 7 * 24 * 60 * 60 * 1000 });
      log('info', `Foto subida a WhatsApp (${url.split('/').pop()}): ${data.id}`);
      return data.id;
    } catch (err) {
      log('warn', `No pude subir la foto a WhatsApp, va con link (${url})`, String(err));
      return null;
    }
  }

  #base(): string {
    return `https://graph.facebook.com/${config.whatsapp.graphVersion}`;
  }

  async #post(payload: Record<string, unknown>): Promise<SendResult> {
    try {
      const res = await fetch(`${this.#base()}/${config.whatsapp.phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${config.whatsapp.accessToken}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const json = (await res.json()) as {
        messages?: Array<{ id: string }>;
        error?: { message: string; code: number };
      };
      if (!res.ok || json.error) {
        const code = json.error?.code ?? 0;
        return {
          ok: false,
          error: `WhatsApp ${code}: ${json.error?.message ?? res.status}`,
          outsideServiceWindow: OUTSIDE_WINDOW_CODES.has(code),
          temporary: TEMPORARY_CODES.has(code),
        };
      }
      return { ok: true, channelMessageId: json.messages?.[0]?.id };
    } catch (err) {
      const causa = (err as { cause?: { code?: string } }).cause?.code ?? '';
      return { ok: false, error: (err as Error).message, temporary: NEVER_CONNECTED.has(causa) };
    }
  }

  async #get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.#base()}/${path}`, {
      headers: { authorization: `Bearer ${config.whatsapp.accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json = (await res.json()) as T & { error?: { message: string } };
    if (!res.ok || json.error) throw new Error(json.error?.message ?? `HTTP ${res.status}`);
    return json;
  }
}
