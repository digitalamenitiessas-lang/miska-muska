/*
  EL MONITOR, LA PARTE QUE CORRE. Ver revisor.ts para el porqué.

  Cada 15 minutos toma los mensajes del bot que salieron desde la última pasada,
  los manda a revisar con su contexto y guarda lo que esté mal. Una vez por día,
  en la primera pasada después de medianoche, arma el informe del día anterior.

  No marca charlas ni avisa a nadie: es para Lu (pedido del 22/12). Si falla,
  se anota y sigue en la próxima pasada; nunca puede frenar al bot.
*/
import { config } from '../../config.js';
import { log } from '../events/bus.js';
import { exec, localToday, newId, one, q } from '../store/db.js';
import type { Repositories } from '../store/repositories.js';
import {
  armarCharlas,
  leerHallazgos,
  promptInforme,
  promptRevisor,
  reglas,
  type CharlaParaRevisar,
  type Hallazgo,
  type MensajeParaRevisar,
} from './revisor.js';

/** Modelo revisor: barato y bueno leyendo. Se cambia sin tocar código. */
/*
  Probado el 22/12 sobre 163 mensajes reales: Gemini 3.7 Flash encontró los
  errores que había encontrado el local (alias, envío, Degustación); Claude
  Haiku 5.5 se perdió la mitad. El Gemini 2.5 Flash de Migue ya no existe.
*/
export const MODELO_MONITOR = process.env.MONITOR_MODELO || 'google/gemini-3.7-flash';
export const CADA_MS = 15 * 60 * 1000;
const CHARLAS_POR_LLAMADA = 10;
const CONTEXTO_POR_CHARLA = 14;
/** Lo último no se revisa todavía: puede estar a mitad de un turno. */
const MARGEN_MS = 60 * 1000;
/** Si el servidor estuvo caído mucho, no se revisa todo de golpe. */
const MAXIMO_HACIA_ATRAS_MS = 3 * 60 * 60 * 1000;

interface Llamada {
  texto: string;
  costo: number;
}

async function llamarModelo(system: string, user: string): Promise<Llamada> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const res = await fetch(`${config.openrouter.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.openrouter.apiKey}`,
        'content-type': 'application/json',
        'HTTP-Referer': config.openrouter.appUrl,
        'X-Title': `${config.openrouter.appTitle} (monitor)`,
      },
      body: JSON.stringify({
        model: MODELO_MONITOR,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0,
        max_tokens: 6000,
        response_format: { type: 'json_object' },
        usage: { include: true },
      }),
      signal: controller.signal,
    });
    const crudo = await res.text();
    if (!res.ok) throw new Error(`${res.status} ${crudo.slice(0, 300)}`);
    const json = JSON.parse(crudo) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { cost?: number };
    };
    return { texto: json.choices?.[0]?.message?.content ?? '', costo: json.usage?.cost ?? 0 };
  } finally {
    clearTimeout(timer);
  }
}

interface FilaMensaje {
  id: string;
  conversation_id: string;
  direction: 'in' | 'out';
  author: string;
  content_kind: string;
  text: string | null;
  created_at: Date;
}

const aMensaje = (r: FilaMensaje): MensajeParaRevisar => ({
  id: r.id,
  conversationId: r.conversation_id,
  direction: r.direction,
  author: r.author,
  contentKind: r.content_kind,
  text: r.text,
  createdAt: new Date(r.created_at).toISOString(),
});

export interface ResultadoCorrida {
  charlas: number;
  mensajes: number;
  hallazgos: Hallazgo[];
  costo: number;
}

/**
 * Revisa los mensajes del bot entre `desde` y `hasta`. Sin fechas, sigue desde
 * donde terminó la última pasada.
 */
export async function revisar(
  repos: Repositories,
  opciones: { desde?: Date; hasta?: Date; guardar?: boolean } = {},
): Promise<ResultadoCorrida> {
  const guardar = opciones.guardar ?? true;
  const hasta = opciones.hasta ?? new Date(Date.now() - MARGEN_MS);
  let desde = opciones.desde;
  if (!desde) {
    const ultima = await one<{ hasta: Date }>('SELECT max(hasta) AS hasta FROM monitor_corridas');
    desde = ultima?.hasta ? new Date(ultima.hasta) : new Date(hasta.getTime() - CADA_MS);
    if (hasta.getTime() - desde.getTime() > MAXIMO_HACIA_ATRAS_MS) {
      desde = new Date(hasta.getTime() - MAXIMO_HACIA_ATRAS_MS);
    }
  }

  const nuevos = await q<FilaMensaje>(
    `SELECT id, conversation_id, direction, author, content_kind, text, created_at
       FROM messages
      WHERE direction = 'out' AND author = 'bot' AND content_kind = 'text'
        AND created_at > $1 AND created_at <= $2
      ORDER BY created_at`,
    [desde, hasta],
  );
  const corridaId = newId('mon_');
  const resultado: ResultadoCorrida = { charlas: 0, mensajes: nuevos.length, hallazgos: [], costo: 0 };
  let error: string | null = null;

  if (nuevos.length) {
    const ids = [...new Set(nuevos.map((m) => m.conversation_id))];
    // El contexto de cada charla: los últimos mensajes hasta el corte.
    const contexto = await q<FilaMensaje>(
      `SELECT * FROM (
         SELECT id, conversation_id, direction, author, content_kind, text, created_at,
                row_number() OVER (PARTITION BY conversation_id ORDER BY created_at DESC) AS n
           FROM messages
          WHERE conversation_id = ANY($1) AND created_at <= $2 AND content_kind <> 'typing'
       ) t WHERE n <= $3`,
      [ids, hasta, CONTEXTO_POR_CHARLA + 6],
    );
    const charlas = armarCharlas(contexto.map(aMensaje), new Set(nuevos.map((m) => m.id)));
    resultado.charlas = charlas.length;

    const settings = await repos.settings.read();
    const productos = await q<{ name: string; category: string; price: number; available_today: boolean }>(
      'SELECT name, category, price, available_today FROM products ORDER BY category, name',
    );
    const system = promptRevisor(
      reglas(
        hasta,
        {
          aliasPedidos: settings.transferAlias,
          titularPedidos: settings.transferHolder,
          aliasCursos: settings.transferAliasCursos,
          titularCursos: settings.transferHolderCursos,
        },
        productos.map((p) => ({
          name: p.name,
          category: p.category,
          price: Number(p.price),
          availableToday: p.available_today,
        })),
        settings.conocimiento,
      ),
    );

    for (let i = 0; i < charlas.length; i += CHARLAS_POR_LLAMADA) {
      const tanda: CharlaParaRevisar[] = charlas.slice(i, i + CHARLAS_POR_LLAMADA);
      const user = tanda.map((c) => `=== Charla ${c.clave} ===\n${c.texto}`).join('\n\n');
      try {
        const r = await llamarModelo(system, user);
        resultado.costo += r.costo;
        resultado.hallazgos.push(...leerHallazgos(r.texto, tanda));
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
        log('warn', `MONITOR: no pude revisar una tanda (${error.slice(0, 160)})`);
      }
    }
  }

  if (guardar) {
    await exec(
      `INSERT INTO monitor_corridas (id, desde, hasta, charlas, mensajes, hallazgos, costo_usd, modelo, error)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        corridaId,
        desde,
        hasta,
        resultado.charlas,
        resultado.mensajes,
        resultado.hallazgos.length,
        resultado.costo,
        MODELO_MONITOR,
        error,
      ],
    );
    for (const h of resultado.hallazgos) {
      await exec(
        `INSERT INTO monitor_hallazgos
           (id, corrida_id, conversation_id, message_id, mensaje_at, tipo, gravedad, cita, problema, que_hacer)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          newId('hal_'),
          corridaId,
          h.conversationId,
          h.messageId,
          h.mensajeAt,
          h.tipo,
          h.gravedad,
          h.cita,
          h.problema,
          h.queHacer,
        ],
      );
    }
  }
  if (resultado.hallazgos.length) {
    const altos = resultado.hallazgos.filter((h) => h.gravedad === 'alta').length;
    log(
      'info',
      `MONITOR: ${resultado.mensajes} mensajes, ${resultado.hallazgos.length} hallazgos ` +
        `(${altos} graves), US$${resultado.costo.toFixed(4)}`,
    );
  }
  return resultado;
}

/** El día anterior en Tucumán, AAAA-MM-DD. */
function ayer(at = new Date()): string {
  return localToday(new Date(at.getTime() - 24 * 60 * 60 * 1000));
}

/**
 * Arma (o rearma) el informe de un día con los hallazgos guardados.
 */
export async function armarInforme(fecha: string): Promise<{ informe: unknown; costo: number }> {
  const filas = await q<{
    id: string;
    conversation_id: string | null;
    tipo: string;
    gravedad: string;
    cita: string;
    problema: string;
    que_hacer: string | null;
  }>(
    `SELECT id, conversation_id, tipo, gravedad, cita, problema, que_hacer
       FROM monitor_hallazgos
      WHERE (mensaje_at AT TIME ZONE 'America/Argentina/Tucuman')::date = $1::date
      ORDER BY mensaje_at`,
    [fecha],
  );
  const corridas = await one<{ mensajes: number; costo: number }>(
    `SELECT coalesce(sum(mensajes),0)::int AS mensajes, coalesce(sum(costo_usd),0)::float AS costo
       FROM monitor_corridas
      WHERE (hasta AT TIME ZONE 'America/Argentina/Tucuman')::date = $1::date`,
    [fecha],
  );
  const base = {
    fecha,
    mensajesRevisados: corridas?.mensajes ?? 0,
    hallazgos: filas.length,
    porGravedad: {
      alta: filas.filter((f) => f.gravedad === 'alta').length,
      media: filas.filter((f) => f.gravedad === 'media').length,
      baja: filas.filter((f) => f.gravedad === 'baja').length,
    },
    costoRevisionUsd: corridas?.costo ?? 0,
  };
  if (!filas.length) return { informe: { ...base, resumen: 'Sin errores encontrados.', problemas: [] }, costo: 0 };

  const lista = filas
    .map(
      (f, i) =>
        `h${i + 1} [${f.tipo}, ${f.gravedad}] ${f.problema} | dijo: "${f.cita.slice(0, 160)}" | debía: ${f.que_hacer ?? ''}`,
    )
    .join('\n');
  const r = await llamarModelo(promptInforme(fecha), lista);
  let sintesis: { resumen?: string; problemas?: Array<Record<string, unknown>> } = {};
  try {
    sintesis = JSON.parse(r.texto.slice(r.texto.indexOf('{'), r.texto.lastIndexOf('}') + 1));
  } catch {
    sintesis = { resumen: 'No pude agrupar los hallazgos.', problemas: [] };
  }
  // Los ejemplos vuelven como h1, h2…: se traducen a la charla.
  const problemas = (sintesis.problemas ?? []).map((p) => ({
    ...p,
    ejemplos: (Array.isArray(p.ejemplos) ? p.ejemplos : [])
      .map((e) => filas[Number(String(e).replace(/\D/g, '')) - 1]?.conversation_id)
      .filter(Boolean),
  }));
  return { informe: { ...base, resumen: sintesis.resumen ?? '', problemas }, costo: r.costo };
}

async function informeDeAyerSiFalta(): Promise<void> {
  const fecha = ayer();
  const ya = await one('SELECT 1 FROM monitor_informes WHERE fecha = $1::date', [fecha]);
  if (ya) return;
  // Un día sin pasadas (antes de que existiera el monitor, o con el servidor
  // caído) no tiene informe: diría "sin errores" sin haber mirado nada.
  const huboPasadas = await one(
    `SELECT 1 FROM monitor_corridas
      WHERE (hasta AT TIME ZONE 'America/Argentina/Tucuman')::date = $1::date LIMIT 1`,
    [fecha],
  );
  if (!huboPasadas) return;
  const { informe, costo } = await armarInforme(fecha);
  await exec(
    `INSERT INTO monitor_informes (fecha, informe, costo_usd) VALUES ($1::date, $2, $3)
     ON CONFLICT (fecha) DO UPDATE SET informe = EXCLUDED.informe, costo_usd = EXCLUDED.costo_usd, created_at = now()`,
    [fecha, JSON.stringify(informe), costo],
  );
  log('info', `MONITOR: informe del ${fecha} listo.`);
}

let corriendo = false;

/** Una pasada del monitor. No tira nunca: lo peor que pasa es que se saltea. */
export async function pasadaDelMonitor(repos: Repositories): Promise<void> {
  if (corriendo || !config.openrouter.apiKey || process.env.MONITOR_ACTIVO === '0') return;
  corriendo = true;
  try {
    await revisar(repos);
    await informeDeAyerSiFalta();
  } catch (err) {
    log('error', 'MONITOR: falló la pasada', err);
  } finally {
    corriendo = false;
  }
}
