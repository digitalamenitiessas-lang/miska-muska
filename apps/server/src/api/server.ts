/**
 * Capa HTTP. Tres cosas y bien separadas:
 *  - /webhooks/*  entrada de los canales (sin auth propia: cada canal valida lo suyo)
 *  - /api/stream  SSE con los eventos del bus, para que el panel se vea en vivo
 *  - /api/*       API de gestión del panel (protegida por ADMIN_TOKEN si está)
 *
 * `core/` no importa nada de acá. Esta capa traduce HTTP ↔ dominio y nada más.
 */

import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { config, originAllowed } from '../config.js';
import { bus, log, type AppEvent } from '../core/events/bus.js';
import type { Repositories } from '../core/store/repositories.js';
import type { Pipeline } from '../core/pipeline/index.js';
import type { ChannelRegistry } from '../channels/registry.js';
import type { InboundMessage } from '../core/types/message.js';
import { WhatsAppAdapter } from '../channels/whatsapp/adapter.js';
import { registerManagementRoutes } from './routes.js';

export interface ApiDeps {
  repos: Repositories;
  pipeline: Pipeline;
  channels: ChannelRegistry;
}

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: string;
  }
}

export async function buildServer(deps: ApiDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 5 * 1024 * 1024 });

  // La firma HMAC de WhatsApp se calcula sobre el cuerpo CRUDO. Si dejamos que
  // Fastify parsee y después re-serializamos, la firma nunca coincide.
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (req: FastifyRequest, body: string, done) => {
      req.rawBody = body;
      try {
        done(null, body.length ? JSON.parse(body) : {});
      } catch (err) {
        done(err as Error, undefined);
      }
    },
  );

  /*
    Las fotos que sube el panel llegan como cuerpo binario crudo, con el
    content-type del archivo. Sin multipart y sin dependencia nueva: el panel
    manda UN archivo por request, así que el sobre de multipart no aporta nada.
    El límite de 5 MB de arriba es también el máximo que acepta Meta por imagen.
  */
  app.addContentTypeParser(
    ['image/jpeg', 'image/png', 'image/webp'],
    { parseAs: 'buffer' },
    (_req: FastifyRequest, body: Buffer, done) => done(null, body),
  );

  // CORS a mano: una dependencia menos, y con el panel en Vercel el origen es
  // otro dominio, así que esto pasa a ser necesario y no decorativo.
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (originAllowed(origin)) {
      reply.header('access-control-allow-origin', origin!);
      reply.header('vary', 'Origin');
      reply.header('access-control-allow-headers', 'content-type, authorization, x-filename');
      reply.header('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      reply.header('access-control-max-age', '600');
    }
    if (req.method === 'OPTIONS') {
      reply.code(204).send();
    }
  });

  // Auth simple del panel. Se aplica solo a /api y solo si hay token definido.
  app.addHook('onRequest', async (req, reply) => {
    if (!config.adminToken) return;
    if (!req.url.startsWith('/api/')) return;
    // La misma foto que ya se sirve sin clave en /media/:id. Ver `servirArchivo`.
    if (req.method === 'GET' && /^\/api\/media\/[\w-]+$/.test(req.url)) return;
    // El EventSource del navegador no manda headers: se permite ?token=
    const query = req.query as Record<string, string | undefined>;
    const header = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    const provided = header ?? query.token;
    if (provided !== config.adminToken) {
      reply.code(401).send({ error: 'No autorizado' });
    }
  });

  /*
    Las fotos se sirven FUERA de /api, y por lo tanto sin el token del panel.
    Tiene que ser así: quien las descarga no es el navegador del equipo sino
    Telegram y los servidores de Meta, que no tienen forma de autenticarse. Lo
    que se expone es una foto de producto con un id imposible de adivinar, no
    datos de nadie.
  */
  const servirArchivo = async (req: FastifyRequest, reply: FastifyReply) => {
    const { id } = req.params as { id: string };
    const file = await deps.repos.media.get(id);
    if (!file) return reply.code(404).send({ error: 'No existe' });
    /*
      Dos encabezados que importan desde que esto también sirve lo que MANDA el
      cliente y no solo lo que sube el equipo.

      `nosniff`: sin esto, un navegador puede decidir por su cuenta que un archivo
      es HTML aunque el content-type diga otra cosa, y ejecutarlo.

      `attachment` para todo lo que no sea una imagen conocida: un PDF o un audio
      se bajan, no se abren en una pestaña de nuestro dominio. El tipo se guarda ya
      filtrado contra una lista blanca, así que esto es la segunda vuelta de llave.
    */
    const esImagen = /^image\/(jpeg|png|webp|gif|heic|heif)$/.test(file.mimeType);
    /*
      El nombre se sanea antes de mandarlo: viaja en un encabezado y lo eligió
      quien mandó el archivo, así que una comilla o un salto de línea ahí adentro
      es una forma conocida de partir la respuesta en dos.
    */
    const nombre = (file.filename ?? '').replace(/[^\w. -]/g, '').slice(0, 80);
    const disposicion =
      (esImagen ? 'inline' : 'attachment') + (nombre ? `; filename="${nombre}"` : '');
    return reply
      .header('content-type', file.mimeType)
      .header('x-content-type-options', 'nosniff')
      .header('content-disposition', disposicion)
      // El contenido de un id nunca cambia: se puede cachear para siempre, y así
      // Meta no vuelve a descargarla en cada mensaje.
      .header('cache-control', 'public, max-age=31536000, immutable')
      .send(file.bytes);
  };
  app.get('/media/:id', servirArchivo);
  /*
    Y también bajo /api, para el panel del local (29/12/2026): su wifi no llega
    a la dirección pública de las fotos, y por el túnel solo pasa /api. Un <img>
    no puede mandar la clave, así que va igual que la de arriba.
  */
  app.get('/api/media/:id', servirArchivo);

  app.get('/health', async () => ({
    ok: true,
    channels: await deps.channels.healthAll(),
    subscribers: bus.subscriberCount,
  }));

  // --- Webhooks -----------------------------------------------------------

  /*
    PRIMERO SE GUARDA, DESPUÉS SE FIRMA EL RECIBO.

    Los dos webhooks contestaban 200 y recién entonces procesaban, con un
    `.catch` que escribía una línea en el log. Si guardar fallaba —la base
    lenta, el pool lleno, un hipo de Supabase— el mensaje se perdía PARA
    SIEMPRE: la plataforma ya tenía su 200 y no lo volvía a mandar. Del lado de
    la clienta, escribió y el local nunca contestó.

    Lo importante es que no hace falta inventar una cola de reintentos: Meta y
    Telegram YA reintentan cuando la respuesta no es 2xx. Lo único que hacíamos
    era impedírselo. Ahora, si no pudimos guardar, se contesta 500 y ellos lo
    traen de nuevo.

    Reintentar es seguro, y además ALCANZA, por las dos mitades del ingreso: si
    el mensaje no se había guardado, el reintento lo guarda; y si se había
    guardado pero nos caímos antes de programar la respuesta, la dedupe lo
    reconoce —no lo duplica— y de todos modos reprograma el turno. Sin esa
    segunda mitad, el reintento devolvía un 200 educado sobre un mensaje que
    seguía sin contestar.

    Y hay un techo de tiempo, porque una plataforma que espera de más termina
    dando de baja el webhook. Ocho segundos es MENOS que los tiempos de espera
    de la propia base (10 s para conseguir conexión, 15 s por consulta), así que
    cuando el pool está saturado el techo salta primero y el trabajo sigue
    corriendo por detrás. Eso está bien y no es un descuido: ese trabajo
    huérfano termina guardando el mensaje, y el reintento que ya pedimos cae en
    el caso de arriba y programa la respuesta.

    Los mensajes van de a uno y no en paralelo: un lote de diez arrancaba diez
    cadenas de golpe contra un pool de cinco conexiones, que es justo lo que
    provocaba el fallo que esto viene a arreglar.
  */
  const TECHO_WEBHOOK_MS = 8000;

  async function recibir(
    reply: FastifyReply,
    canal: string,
    leerMensajes: () => Iterable<InboundMessage>,
    deps: ApiDeps,
  ): Promise<FastifyReply> {
    let vencido: NodeJS.Timeout | undefined;
    const techo = new Promise<never>((_, rechazar) => {
      vencido = setTimeout(
        () => rechazar(new Error(`no pude guardar en ${TECHO_WEBHOOK_MS} ms`)),
        TECHO_WEBHOOK_MS,
      );
    });

    try {
      /*
        El parseo va ADENTRO del try. Estaba afuera, y un payload que rompiera
        el parser salía como un 500 de Fastify sin una sola línea nuestra en el
        log: el peor error es el que no deja rastro de por qué pasó.
      */
      const lista = [...leerMensajes()];
      if (!lista.length) return reply.code(200).send({ ok: true });

      /*
        Se intentan TODOS, y recién al final se decide qué contestar.

        Con un `for` que aborta al primer error, un mensaje que falla siempre
        —uno solo— dejaba sin procesar a los que venían atrás en el mismo lote,
        y como el reintento trae el lote entero, esos quedaban bloqueados para
        siempre detrás de él. Ahora el que falla no se lleva puestos a los otros:
        se guardan los que se pueden, y el 500 pide que traigan de nuevo lo que
        no. La dedupe se encarga de que los ya guardados no se dupliquen.
      */
      const fallos: unknown[] = [];
      await Promise.race([
        (async () => {
          for (const mensaje of lista) {
            try {
              await deps.pipeline.handleInbound(mensaje);
            } catch (err) {
              fallos.push(err);
            }
          }
        })(),
        techo,
      ]);

      if (!fallos.length) return reply.code(200).send({ ok: true });
      log(
        'error',
        `No pude guardar ${fallos.length} de ${lista.length} mensajes de ${canal}: ` +
          'pido que los reintenten en vez de perderlos',
        fallos[0],
      );
      return reply.code(500).send({ error: 'reintentar' });
    } catch (err) {
      log(
        'error',
        `Se me pasó el tiempo guardando un mensaje de ${canal}: pido que lo reintenten`,
        err,
      );
      return reply.code(500).send({ error: 'reintentar' });
    } finally {
      clearTimeout(vencido);
    }
  }

  app.post('/webhooks/telegram', async (req: FastifyRequest, reply: FastifyReply) => {
    const adapter = deps.channels.get('telegram');
    if (!adapter) return reply.code(503).send({ error: 'Canal no disponible' });
    const headers = req.headers as Record<string, string | undefined>;
    return recibir(reply, 'telegram', () => adapter.parseWebhook(req.body, headers), deps);
  });

  app.get('/webhooks/whatsapp', async (req: FastifyRequest, reply: FastifyReply) => {
    const adapter = deps.channels.get('whatsapp');
    const challenge = adapter?.verifyWebhook?.(req.query as Record<string, string | undefined>);
    if (challenge === null || challenge === undefined) {
      return reply.code(403).send('Token de verificación inválido');
    }
    return reply.code(200).type('text/plain').send(challenge);
  });

  app.post('/webhooks/whatsapp', async (req: FastifyRequest, reply: FastifyReply) => {
    const adapter = deps.channels.get('whatsapp');
    if (!(adapter instanceof WhatsAppAdapter)) {
      return reply.code(503).send({ error: 'Canal no disponible' });
    }
    const signature = req.headers['x-hub-signature-256'] as string | undefined;
    if (!adapter.verifySignature(req.rawBody ?? '', signature)) {
      log('warn', 'Webhook de WhatsApp con firma inválida: descartado.');
      return reply.code(401).send({ error: 'Firma inválida' });
    }
    return recibir(reply, 'whatsapp', () => adapter.parseWebhook(req.body), deps);
  });

  // --- SSE ----------------------------------------------------------------

  app.get('/api/stream', (req: FastifyRequest, reply: FastifyReply) => {
    // `writeHead` escribe directo en el socket y se saltea el hook de CORS, así
    // que el encabezado se repite acá — pero validando el origen, no reflejando
    // cualquiera que llegue.
    reply.raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // nginx y Caddy honran esto para no bufferear el stream.
      'x-accel-buffering': 'no',
      ...(originAllowed(req.headers.origin)
        ? { 'access-control-allow-origin': req.headers.origin!, vary: 'Origin' }
        : {}),
    });

    const write = (data: unknown) => {
      if (reply.raw.writableEnded) return;
      reply.raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    /*
      Los `log` NO viajan al navegador.

      Cada línea de consola del servidor emite un evento al bus, y el bus
      entero salía por acá. El panel no los muestra en ningún lado —el switch
      de eventos ni siquiera tiene una rama para ellos—, así que era tráfico
      que solo servía para una cosa: hacer subir el contador de "algo cambió" y
      disparar recargas. Más de la mitad del stream, y en las ráfagas mucho
      más, era eso.

      De paso deja de mandarle a cada navegador con el token los nombres, los
      teléfonos y los pedidos que aparecen en los logs, que no tenían por qué
      salir del servidor.

      Y de paso arregla el replay: los últimos 40 eventos podían ser 40 logs, y
      entonces reconectar no traía ninguna novedad real y sí una tormenta.
    */
    const alPanel = (event: AppEvent) => {
      if (event.type === 'log') return;
      write(event);
    };

    write({ type: 'hello', at: new Date().toISOString() });
    for (const event of bus.recent().slice(-40)) alPanel(event);

    const unsubscribe = bus.subscribe(alPanel);
    // Ping para que proxies y navegadores no cierren la conexión por inactividad.
    const ping = setInterval(() => {
      if (!reply.raw.writableEnded) reply.raw.write(': ping\n\n');
    }, 25_000);

    const cleanup = () => {
      clearInterval(ping);
      unsubscribe();
    };
    req.raw.on('close', cleanup);
    req.raw.on('error', cleanup);
  });

  /*
    LO MISMO QUE /api/stream, PERO PREGUNTANDO (29/12/2026).

    El wifi del local no llega a la VPS y entran por un quick tunnel de
    Cloudflare, que no deja pasar una respuesta abierta: en 30 segundos el
    stream entregó 32 KB directo y cero por el túnel. El local tenía que
    recargar la página para ver cada mensaje.

    La consulta se queda esperando hasta que pasa algo, o 20 segundos, y ahí
    contesta y termina. Una respuesta que termina sí atraviesa el túnel, y el
    mensaje llega igual de rápido que con el stream.
  */
  app.get('/api/eventos', async (req: FastifyRequest, reply: FastifyReply) => {
    const { desde } = req.query as { desde?: string };
    reply.header('cache-control', 'no-store');
    const hay = bus.desde(desde);
    if (hay.perdido || hay.events.length) return hay;
    await new Promise<void>((resolve) => {
      const listo = () => {
        clearTimeout(tope);
        soltar();
        reply.raw.off('close', listo);
        resolve();
      };
      const tope = setTimeout(listo, 20_000);
      const soltar = bus.subscribe((event) => {
        // Un turno emite varios seguidos: un respiro para mandarlos juntos.
        if (event.type !== 'log') setTimeout(listo, 80);
      });
      reply.raw.on('close', listo);
    });
    return bus.desde(desde);
  });

  // --- API de gestión -----------------------------------------------------

  await registerManagementRoutes(app, deps);

  return app;
}
