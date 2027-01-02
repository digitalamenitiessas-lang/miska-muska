/*
  DIEZ FOTOS JUNTAS (2/1/2027). Se bajan de a tres y las demás esperan: antes, las
  que no entraban se perdían. Sin red ni base: canal y tablas de mentira.
*/
process.env.PUBLIC_URL ||= 'https://prueba.test';
const { Pipeline } = await import('../src/core/pipeline/index.js');

const conv = { id: 'c1', channel: 'whatsapp', externalId: 'x', mode: 'human', contactId: 'k1', needsAttention: false };
const guardados: string[] = [];
const fallidos: string[] = [];
let n = 0;
/** Cualquier tabla que no importa contesta vacío. */
const vacio = () => new Proxy({}, { get: () => async () => null });
const tablas: Record<string, object> = {
  contacts: { upsert: async () => ({ id: 'k1' }) },
  conversations: { ensure: async () => conv, get: async () => conv, markInbound: async () => null, setAttention: async () => conv },
  messages: {
    alreadyProcessed: async () => false,
    insert: async (m: object) => ({ id: `m${(n += 1)}`, createdAt: new Date().toISOString(), ...m }),
    recent: async () => [],
    setPayload: async (id: string, p: { url?: string; mediaError?: string }) => {
      if (p.url) guardados.push(id);
      if (p.mediaError) fallidos.push(`${id}: ${p.mediaError}`);
      return null;
    },
  },
  media: { bytesRecientesDe: async () => 0, insert: async () => ({ id: 'f' }) },
  orders: { listForConversation: async () => [], list: async () => [] },
};
const repos = new Proxy({}, { get: (_t, k: string) => new Proxy(tablas[k] ?? {}, { get: (t: any, m: string) => t[m] ?? (vacio() as any)[m] }) });

let aLaVez = 0;
let maximo = 0;
const adapter = {
  downloadMedia: async () => {
    maximo = Math.max(maximo, (aLaVez += 1));
    await new Promise((r) => setTimeout(r, 400));
    aLaVez -= 1;
    return { data: Buffer.from('foto'), mimeType: 'image/jpeg' };
  },
};

const pipeline = new Pipeline(repos as never, () => adapter as never);
await Promise.all(
  Array.from({ length: 10 }, (_, i) =>
    pipeline
      .handleInbound({
        id: `i${i}`, channel: 'whatsapp', channelMessageId: `w${i}`, ref: { channel: 'whatsapp', externalId: 'x' },
        contact: { externalId: 'x' }, timestamp: new Date().toISOString(),
        content: { kind: 'image', mediaId: `f${i}`, mimeType: 'image/jpeg' },
      } as never)
      .catch(() => undefined),
  ),
);
const limite = Date.now() + 15_000;
while (guardados.length + fallidos.length < 10 && Date.now() < limite) await new Promise((r) => setTimeout(r, 100));
const bien = guardados.length === 10 && !fallidos.length && maximo <= 3;
console.log(`guardadas ${guardados.length} de 10, fallidas ${fallidos.length}, máximo a la vez ${maximo} → ${bien ? 'Todo bien' : 'MAL'}`);
if (fallidos.length) console.log(fallidos.join('\n'));
process.exit(bien ? 0 : 1);
