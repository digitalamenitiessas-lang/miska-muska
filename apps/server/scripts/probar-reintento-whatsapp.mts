/**
 * Qué pasa cuando WhatsApp falla al enviar (Joha, 28/12): reintenta lo pasajero,
 * no duplica lo dudoso y marca la charla si no salió. No manda nada de verdad:
 * `fetch` está reemplazado. npx tsx scripts/probar-reintento-whatsapp.mts
 */
process.env.WHATSAPP_ACCESS_TOKEN = 'prueba';
process.env.WHATSAPP_PHONE_NUMBER_ID = '123';
const { WhatsAppAdapter } = await import('../src/channels/whatsapp/adapter.js');
const { deliver } = await import('../src/core/pipeline/egress.js');

const bien = () => new Response(JSON.stringify({ messages: [{ id: 'wamid.ok' }] }), { status: 200 });
const error = (code: number, status = 500) => () =>
  new Response(JSON.stringify({ error: { code, message: `(#${code}) falla` } }), { status });
const corte = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
const sinRed = () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); };

let mal = 0;
async function caso(
  nombre: string,
  respuestas: Array<() => Response>,
  espera: { envios: number; error: boolean; marcada: string | null },
  textos = ['Hola Joha, qué postre es?'],
  yaMarcada: string | null = null,
) {
  let envios = 0;
  globalThis.fetch = (async () => respuestas[Math.min(envios++, respuestas.length - 1)]!()) as typeof fetch;
  let motivo = yaMarcada;
  const errores: Array<string | null> = [];
  const conversation = { id: 'conv_prueba', channel: 'whatsapp', externalId: '5490000000000' };
  const repos = {
    messages: {
      insert: async (m: object) => ({ id: 'm1', ...m }),
      setChannelMessageId: async (_: string, __: string | null, e: string | null) => void errores.push(e),
    },
    conversations: {
      get: async () => ({ ...conversation, needsAttention: motivo !== null, attentionReason: motivo }),
      setAttention: async (_: string, si: boolean, r: string | null) => void (motivo = si ? r : null),
      markOutbound: async () => undefined,
    },
  };
  await deliver({
    repos: repos as never, adapter: new WhatsAppAdapter(), conversation: conversation as never,
    settings: {} as never, contents: textos.map((text) => ({ kind: 'text' as const, text })),
    author: 'bot', humanize: false, retryDelaysMs: [5, 5, 5],
  });
  const ok = envios === espera.envios && errores.some(Boolean) === espera.error &&
    (espera.marcada === null ? motivo === null : (motivo ?? '').includes(espera.marcada));
  if (!ok) mal++;
  console.log(ok ? '✓' : '✗', nombre, ok ? '' : JSON.stringify({ envios, errores, motivo }));
}

await caso('anda a la primera', [bien], { envios: 1, error: false, marcada: null });
await caso('falla una vez y sale (Joha)', [error(2, 503), bien], { envios: 2, error: false, marcada: null });
await caso('falla dos veces y sale', [error(131000), error(2), bien], { envios: 3, error: false, marcada: null });
await caso('sin red y sale', [sinRed, bien], { envios: 2, error: false, marcada: null });
await caso('no sale nunca: marca la charla', [error(2)], { envios: 4, error: true, marcada: 'NO le llegó' });
await caso('corte por tiempo: no repite, avisa que es dudoso', [corte], { envios: 1, error: true, marcada: 'puede que' });
await caso('número inválido: no repite', [error(131009, 400)], { envios: 1, error: true, marcada: 'WhatsApp falló' });
await caso('fuera de las 24 h: su propio cartel', [error(131047, 400)], { envios: 1, error: true, marcada: '24 h' });
await caso('dos mensajes caídos: el segundo no vuelve a esperar', [error(2)], { envios: 5, error: true, marcada: 'Hola uno' }, ['Hola uno', 'Hola dos']);
await caso('no pisa otro cartel', [error(2)], { envios: 4, error: true, marcada: 'Reclamo' }, undefined, 'Reclamo');
console.log(mal ? `${mal} MAL` : 'TODO OK');
process.exit(mal ? 1 : 0);
