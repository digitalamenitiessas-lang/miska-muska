/**
 * Ensaya un turno del bot contra el conocimiento y el catálogo de producción,
 * SIN escribir nada y SIN mandarle nada a nadie.
 *
 * Arma el prompt igual que el pipeline (`runTurn` con el mismo contexto del
 * día), pero los repositorios van envueltos: cualquier método que escriba
 * (create, upsert, update, set…) tira error en vez de tocar la base, así que
 * si el modelo intenta cargar un pedido, el ensayo lo muestra y no pasa nada.
 *
 *   npx tsx --env-file=../../.env.produccion scripts/ensayar-turno.mts casos.json
 *
 * casos.json: [{ "nombre": "...", "charla": [["in", "hola"], ["out", "..."], ["local", "lo escribe el local"], ["in", "..."]] }]
 *
 * APAGAR=id1,id2 ensaya como si esos productos estuvieran apagados hoy (en las
 * listas del día y en las búsquedas), sin tocar el catálogo real.
 */
import { readFileSync } from 'node:fs';
import { openDb, closeDb, localToday } from '../src/core/store/db.js';
import { fotosDeBoxQueFaltan } from '../src/core/policies/fotos-de-box.js';
import { createRepositories } from '../src/core/store/repositories.js';
import { runTurn } from '../src/core/agent/brain.js';
import { isOutsideBusinessHours } from '../src/core/policies/rules.js';
import type { StoredMessage, Conversation, Contact } from '../src/core/types/domain.js';

openDb({ connectionString: process.env.DATABASE_URL!, password: process.env.DATABASE_PASSWORD, max: 2 });

const ESCRIBE = /^(create|insert|upsert|set|update|delete|save|add|append|mark|log|record|remove|clear|touch|cancel|abrir|cerrar|guardar|anotar|registrar|marcar)/i;
const reales = createRepositories();
const APAGAR = new Set((process.env.APAGAR ?? '').split(',').map((x) => x.trim()).filter(Boolean));
const apagar = <T extends { id: string; availableToday: boolean }>(p: T): T =>
  APAGAR.has(p.id) ? { ...p, availableToday: false } : p;
const repos = new Proxy(reales, {
  get(target, k) {
    const repo = (target as any)[k];
    if (!repo || typeof repo !== 'object') return repo;
    return new Proxy(repo, {
      get(r, m) {
        const f = (r as any)[m];
        if (typeof f !== 'function') return f;
        if (typeof m === 'string' && ESCRIBE.test(m)) {
          /*
            FINGIR=1: las escrituras no tocan la base pero tampoco fallan, y
            `orders.create` devuelve un pedido de mentira. Sirve para ver qué
            hace el bot con lo que le devuelve `crear_pedido` cuando lo carga.
          */
          if (process.env.FINGIR) {
            return async (...args: any[]) => {
              console.log(`  ✍️  [fingido] ${String(k)}.${m}`);
              if (k === 'orders' && m === 'create') {
                return { ...args[0], id: 'o_ensayo', number: 99999, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), paidAt: null, billedAt: null };
              }
              return null;
            };
          }
          return async () => { throw new Error(`[ensayo] bloqueado: ${String(k)}.${m} escribiría en la base`); };
        }
        if (k === 'products' && (m === 'search' || m === 'list') && APAGAR.size) {
          return async (...args: any[]) => {
            const lista = (await f.apply(r, m === 'search' ? [args[0], false] : [{ ...(args[0] ?? {}), onlyAvailable: false }])).map(apagar);
            const soloDisponibles = m === 'search' ? args[1] !== false : args[0]?.onlyAvailable;
            return soloDisponibles ? lista.filter((p: any) => p.availableToday) : lista;
          };
        }
        return f.bind(r);
      },
    });
  },
}) as typeof reales;

const ahora = new Date().toISOString();
const msg = (rol: 'in' | 'out' | 'local', text: string, i: number): StoredMessage => ({
  id: `m_ensayo_${i}`, conversationId: 'conv_ensayo', channel: 'whatsapp', channelMessageId: null,
  direction: rol === 'in' ? 'in' : 'out', author: rol === 'out' ? 'bot' : 'human', contentKind: 'text', text,
  payload: { kind: 'text', text }, intent: null, handler: null, latencyMs: null,
  inputTokens: null, outputTokens: null, cacheReadTokens: null, costUsd: null,
  createdAt: new Date(Date.now() - (100 - i) * 60_000).toISOString(),
} as unknown as StoredMessage);

const conversation = {
  id: 'conv_ensayo', channel: 'whatsapp', externalId: '5493810000000', contactId: 'c_ensayo', mode: 'bot',
  lastIntent: null, lastInboundAt: ahora, lastOutboundAt: null, lastMessagePreview: null, unreadCount: 0,
  needsAttention: false, attentionReason: null, attentionClearedAt: null, attentionClearedReason: null,
  pinned: false, pendingReview: null, createdAt: ahora, updatedAt: ahora,
} as unknown as Conversation;
const contact = {
  id: 'c_ensayo', channel: 'whatsapp', externalId: '5493810000000', displayName: 'Cliente de prueba',
  username: null, phone: '5493810000000', fullName: null, dni: null, notes: null, isReturning: false,
  firstSeenAt: ahora, lastSeenAt: ahora,
} as unknown as Contact;

const CASOS: Array<{ nombre: string; charla: Array<['in' | 'out' | 'local', string]>; pedido?: any }> = JSON.parse(readFileSync(process.argv[2], 'utf8'));

const [settingsReales, products, quickReplies, activeCampaigns, courses] = await Promise.all([
  repos.settings.read(), repos.products.list(), repos.quickReplies.list(),
  repos.campaigns.listActive(), repos.courses.list({ onlyActive: true }),
]);
// MODELO=anthropic/claude-sonnet-4.5 ensaya con otro modelo sin tocar los Ajustes.
// CONOCIMIENTO=archivo.txt ensaya con otro conocimiento sin tocar los Ajustes.
const conBase = process.env.CONOCIMIENTO ? { ...settingsReales, conocimiento: readFileSync(process.env.CONOCIMIENTO, 'utf8') } : settingsReales;
const conModelo = process.env.MODELO ? { ...conBase, model: process.env.MODELO } : conBase;
// NOCHE=1: simula que estamos fuera de la franja de pedidos (el reloj real no cambia).
const settings = process.env.NOCHE ? { ...conModelo, pedidosDesde: '03:00', pedidosHasta: '03:01' } : conModelo;
if (process.env.MODELO) console.log(`  modelo: ${settings.model}`);
const campaigns = await Promise.all(activeCampaigns.map(async (campaign) => ({ campaign, skus: await repos.campaigns.skus(campaign.id) })));

// "pedido" en el caso: un pedido ya cargado en la charla ({producto, fecha, hora, modalidad, pagado}).
const pedidoDeEnsayo = (p: any) => {
  const prod = products.find((x) => x.name.toLowerCase().includes(String(p.producto).toLowerCase()));
  return {
    id: 'o_ensayo', number: 9999, conversationId: 'conv_ensayo', contactId: contact.id, customerName: 'Cliente de prueba',
    customerDni: null, customerPhone: null, items: [{ productId: prod?.id ?? null, description: prod?.name ?? p.producto, quantity: 1, unitPrice: prod?.price ?? 0 }],
    total: prod?.price ?? 0, paid: p.pagado ?? 0, status: 'pendiente', paidAt: null, billedAt: null,
    deliveryMode: p.modalidad ?? 'retira-local', deliveryDate: p.fecha, deliveryTime: p.hora ?? null, address: null,
    recipientName: null, dedication: null, notes: null, campaignId: null, campaignSkuId: null, createdBy: 'bot',
    createdAt: ahora, updatedAt: ahora,
  } as any;
};

for (const caso of CASOS) {
  const history = caso.charla.map(([d, t], i) => msg(d, t, i));
  const toolContext = { repos, conversation, contact, settings, effects: {} as any };
  const turn = await runTurn({
    settings, history, toolContext,
    dailyContext: { settings, products, campaigns, quickReplies, contact, outsideHours: isOutsideBusinessHours(settings), openOrders: caso.pedido ? [pedidoDeEnsayo(caso.pedido)] : [], pendingReview: null, courses },
  });
  console.log(`\n===== ${caso.nombre}  (US$${turn.costUsd.toFixed(3)})`);
  console.log('  último del cliente:', caso.charla.at(-1)![1]);
  for (const t of turn.toolCalls) console.log('  🔧', JSON.stringify(t).slice(0, Number(process.env.ANCHO ?? 220)));
  for (const f of toolContext.effects.photos ?? []) console.log('  📷', f.alt ?? f.url);
  // Las que agrega el pipeline después del turno (policies/fotos-de-box.ts).
  for (const p of fotosDeBoxQueFaltan({
    textos: turn.bubbles, fotosDelTurno: toolContext.effects.photos?.length ?? 0,
    urlsDelTurno: (toolContext.effects.photos ?? []).map((f: any) => f.url), hoy: localToday(),
    products, history, hayPedido: !!caso.pedido || !!toolContext.effects.createdOrder,
  })) console.log('  📷 (agregada)', p.name);
  for (const b of turn.bubbles) console.log('  💬', b.replace(/\n/g, '\n     '));
  if (turn.error) console.log('  ⚠️', turn.error);
}
await closeDb();
