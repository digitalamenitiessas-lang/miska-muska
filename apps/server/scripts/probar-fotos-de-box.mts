/**
 * La foto del box que el modelo no pidió, contra las charlas reales.
 *
 * Primero casos armados; después repasa las charlas del día que se le pase
 * (por defecto el 15/12/2026, cuando el bot nombró un box navideño en 165
 * charlas y mandó foto en 51) y cuenta qué habría hecho la guarda en cada
 * mensaje del bot.
 *
 *   npx tsx --env-file=../../.env.produccion scripts/probar-fotos-de-box.mts [2026-12-15]
 */
import { openDb, q, closeDb } from '../src/core/store/db.js';
import { createRepositories } from '../src/core/store/repositories.js';
import { fotosDeBoxQueFaltan } from '../src/core/policies/fotos-de-box.js';
import type { StoredMessage } from '../src/core/types/domain.js';

openDb({ connectionString: process.env.DATABASE_URL!, password: process.env.DATABASE_PASSWORD, max: 2 });
const repos = createRepositories();
const products = await repos.products.list();

let mal = 0;
const chequear = (ok: boolean, nota: string): void => {
  if (!ok) mal++;
  console.log(`  ${ok ? '✓' : '✗'} ${nota}`);
};
const m = (direction: 'in' | 'out', author: string, contentKind: string, text: string) =>
  ({ direction, author, contentKind, text }) as unknown as StoredMessage;
const nombres = (textos: string[], history: StoredMessage[] = [], extra = {}) =>
  fotosDeBoxQueFaltan({ textos, fotosDelTurno: 0, products, history, hayPedido: false, ...extra }).map(
    (p) => p.name,
  );

console.log('\n  Casos armados\n');
// Con los box en stock: apagados están agotados y su foto no sale (30/12).
for (const p of products) if (/^box (felices fiestas|popurrí navide)/i.test(p.name)) p.availableToday = true;
const precio = 'El Box Felices Fiestas sale $45.000 🎄 Trae 3 mini pan dulces rellenos…';
chequear(nombres([precio]).join() === 'Box Felices Fiestas', 'el caso de la publicidad: precio sin foto → va la foto');
chequear(
  nombres(['Tenemos el Box Popurrí Navideño ($30.000) y el Box Felices Fiestas ($45.000)']).join() ===
    'Box Popurrí Navideño,Box Felices Fiestas',
  'dos box: van los dos, en el orden en que los nombra',
);
chequear(
  nombres([precio], [m('out', 'bot', 'image', '[imagen] Box Felices Fiestas')]).length === 0,
  'si la foto ya salió en la charla, no se repite',
);
chequear(nombres([precio], [m('out', 'human', 'image', '[imagen]')]).length === 0, 'si el local mandó imágenes, no se toca');
chequear(nombres([precio], [], { fotosDelTurno: 1 }).length === 0, 'si el turno ya trae una foto, se respeta');
chequear(nombres([precio], [], { hayPedido: true }).length === 0, 'con un pedido ya cargado, no');
chequear(nombres(['El Box Popurrí de desayuno sale $36.000']).length === 0, 'el popurrí de desayuno no es navideño');
chequear(nombres(['Hola! Qué necesitás?']).length === 0, 'sin box, nada');
chequear(nombres(['Para los más chicos está el Box Papá Noel']).length === 0, 'el Papá Noel agotado no va (24/12)');

const dia = process.argv[2] ?? '2026-12-15';
console.log(`\n  Charlas reales del ${dia}\n`);
const filas = await q<{ conversation_id: string; id: string; direction: 'in' | 'out'; author: string; content_kind: string; text: string; created_at: Date }>(
  `select conversation_id, id, direction, author, content_kind, coalesce(text,'') text, created_at
     from messages
    where conversation_id in (
            select distinct conversation_id from messages
             where direction = 'out' and author = 'bot' and text ilike '%box%'
               and created_at >= $1::date at time zone 'America/Argentina/Tucuman'
               and created_at <  ($1::date + 1) at time zone 'America/Argentina/Tucuman')
      and created_at < ($1::date + 1) at time zone 'America/Argentina/Tucuman'
    order by conversation_id, created_at`,
  [dia],
);
const pedidos = await q<{ conversation_id: string; created_at: Date }>(
  `select conversation_id, min(created_at) created_at from orders where conversation_id is not null group by 1`,
);
const primerPedido = new Map(pedidos.map((p) => [p.conversation_id, new Date(p.created_at).getTime()]));

const porCharla = new Map<string, typeof filas>();
for (const f of filas) porCharla.set(f.conversation_id, [...(porCharla.get(f.conversation_id) ?? []), f]);

let agregadas = 0;
const charlasConFoto = new Set<string>();
const muestras: string[] = [];
for (const [conv, msgs] of porCharla) {
  // Lo que la guarda agregó queda en la charla, rotulado, como en el bot real.
  const agregadasAca: StoredMessage[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const x = msgs[i];
    if (x.direction !== 'out' || x.author !== 'bot' || x.content_kind !== 'text') continue;
    const t = new Date(x.created_at).getTime();
    // Las fotos del mismo turno salen pegadas al texto, unos segundos antes.
    const delTurno = msgs.filter(
      (y) => y.direction === 'out' && y.author === 'bot' && y.content_kind === 'image' &&
        Math.abs(new Date(y.created_at).getTime() - t) < 15_000,
    ).length;
    const history = msgs
      .slice(0, i)
      .filter((y) => !(y.content_kind === 'image' && Math.abs(new Date(y.created_at).getTime() - t) < 15_000))
      .map((y) => m(y.direction, y.author, y.content_kind, y.text))
      .concat(agregadasAca);
    const hayPedido = (primerPedido.get(conv) ?? Infinity) < t;
    const fotos = fotosDeBoxQueFaltan({ textos: [x.text], fotosDelTurno: delTurno, products, history, hayPedido });
    if (!fotos.length) continue;
    agregadas += fotos.length;
    for (const p of fotos) agregadasAca.push(m('out', 'bot', 'image', `[imagen] ${p.name}`));
    charlasConFoto.add(conv);
    if (muestras.length < 12) {
      const cliente = [...msgs.slice(0, i)].reverse().find((y) => y.direction === 'in')?.text ?? '';
      muestras.push(
        `    ${conv}\n      cliente: ${cliente.slice(0, 90).replace(/\n/g, ' / ')}\n      bot:     ${x.text.slice(0, 110).replace(/\n/g, ' / ')}\n      + foto:  ${fotos.map((p) => p.name).join(', ')}`,
      );
    }
  }
}
console.log(`  ${porCharla.size} charlas donde el bot nombró un box; la guarda habría agregado ${agregadas} fotos en ${charlasConFoto.size}.\n`);
console.log(muestras.join('\n\n'));

console.log(mal ? `\n  ${mal} fallaron.\n` : '\n  Pasan los casos armados.\n');
await closeDb();
process.exit(mal ? 1 : 0);
