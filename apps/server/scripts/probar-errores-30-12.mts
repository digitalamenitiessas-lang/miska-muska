/**
 * Lo que falló entre el 29 y el 30 de diciembre: un precio entre paréntesis, una
 * promesa sin aviso, un pedido con "4.4" y las charlas cortadas por un reinicio.
 *
 *   npx tsx scripts/probar-errores-30-12.mts
 *   npx tsx scripts/probar-errores-30-12.mts mensajes.json productos.json   (mide)
 */
import { readFileSync } from 'node:fs';
import { corregirPreciosMal, preciosMalEnLista } from '../src/core/policies/precios.js';
import { precioDeclarado } from '../src/core/policies/precio-declarado.js';
import { prometeConsultar } from '../src/core/policies/promesas.js';
import { Pipeline } from '../src/core/pipeline/index.js';
import type { Product } from '../src/core/types/domain.js';

let mal = 0;
const ver = (bien: boolean, que: string) => {
  if (!bien) mal++;
  console.log(`  ${bien ? '✓' : '✗ MAL'} ${que}`);
};
const cat = [
  { name: 'Box requete feliz', price: 25000 },
  { name: 'Box popurrí desayuno', price: 36000 },
  { name: 'Cookie nutella', price: 5000 },
  { name: 'Pote de helado', price: 4000 },
] as Product[];

console.log('\nPrecio entre paréntesis');
const noemi = 'Te paso las que hay hoy:\n- Box Popurrí de desayuno ($36.000)\n- Box Requete Feliz ($23.000)\n- Desayuno Miska Muska ($44.000)';
const m = preciosMalEnLista(noemi, cat);
ver(m.length === 1 && m[0].dijo === 23000, 'lista de Noemi: agarra el Requete a $23.000');
ver(corregirPreciosMal(noemi, m).includes('- Box Requete Feliz ($25.000)'), 'y lo corrige sin romper el paréntesis');
ver(preciosMalEnLista('Tenemos el Box Requete Feliz ($23.000) y más', cat).length === 1, 'en medio de una oración');
ver(!preciosMalEnLista('- Box Requete Feliz ($25.000)', cat).length, 'el precio bueno pasa');
ver(!preciosMalEnLista('2 Box Requete Feliz ($50.000)', cat).length, 'dos unidades no son un error');
ver(!preciosMalEnLista('OPCIÓN 1 — 2x Box Requete Feliz ($50.000)', cat).length, '"2x" tampoco');
ver(!preciosMalEnLista('dos Box Requete Feliz ($50.000)', cat).length, '"dos" en letras tampoco');
ver(!preciosMalEnLista('Pote de helado + cookie nutella ($9.000)', cat).length, 'el combo con helado tampoco');

console.log('\nPromesa de que lo ve una persona');
for (const s of [
  'A las 08:00 alguien del local se lo toma y te confirma!',
  'A las 08:00 alguien del local se lo toma y te confirma todo 🙌🏼',
  'Mañana apenas abra el local a las 14:00, alguien se lo toma y coordina todo con vos.',
  'Alguien del local te escribe enseguida con la hora 🙌🏼',
]) ver(prometeConsultar(s), s);
for (const s of [
  'Si me pasás tu dirección, alguien del local te confirma cuánto sale.',
  'Cuando me llegue el comprobante, alguien del local te confirma a qué hora podés retirarla',
  'Los domingos el local abre a las 14 hs.',
  'La cafetería se toma en el local o se retira.',
  'Mañana me confirmás si lo retirás en el local?',
]) ver(!prometeConsultar(s), `no marca: ${s}`);

console.log('\nPrecio declarado');
for (const [v, e] of [[4.4, 4400], [5, 5000], [12.5, 12500], [120.5, 120500], [500, 500], [4400, 4400], [40000, 40000], ['4.400', 4400], ['$14.300,50', 14301], ['4.4', 4400], [undefined, 0], [-3, 0], ['', 0]] as const)
  ver(precioDeclarado(v) === e, `${JSON.stringify(v)} → ${precioDeclarado(v)}`);

/* Un Pipeline con la base de mentira: alcanza para ver qué retoma y qué espera. */
console.log('\nReinicio');
const hechos: string[] = [];
const pendientes = [
  { id: 'm1', conversationId: 'lujan', text: 'Hoy', payload: { kind: 'text', text: 'Hoy' }, direction: 'in' },
  { id: 'm2', conversationId: 'like', text: '[mensaje de WhatsApp tipo reaction]', payload: null, direction: 'in' },
  { id: 'm3', conversationId: 'humano', text: 'Hola', payload: { kind: 'text', text: 'Hola' }, direction: 'in' },
];
let demora = 0;
const repos = {
  messages: { sinContestar: async () => pendientes },
  quickReplies: { list: async () => [] },
  settings: { read: async () => ({ botEnabled: true, activeChannels: ['whatsapp'], esperaMs: 10 }) },
  conversations: {
    get: async (id: string) => {
      // La segunda lectura es la del turno del agente: ahí se corta la prueba.
      const vez = hechos.filter((h) => h === id).length;
      hechos.push(id);
      if (vez === 1) {
        await new Promise((r) => setTimeout(r, demora));
        hechos.push(`turno:${id}`);
        return null;
      }
      return { id, channel: 'whatsapp', externalId: id, mode: id === 'humano' ? 'human' : 'bot' };
    },
  },
};
const nuevo = () => new Pipeline(repos as never, () => undefined as never);
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

await nuevo().retomarLoPendiente();
await espera(80);
ver(hechos.includes('turno:lujan'), 'al volver contesta a la que quedó sin respuesta');
ver(!hechos.includes('like'), 'un "me gusta" no se retoma');
ver(!hechos.includes('turno:humano'), 'la que atiende una persona no se toca');

hechos.length = 0;
demora = 400;
const p2 = nuevo();
await p2.retomarLoPendiente();
await espera(60);
await p2.apagar(5000);
ver(hechos.includes('turno:lujan'), 'al apagarse espera a que termine la respuesta en curso');

hechos.length = 0;
demora = 3000;
const p3 = nuevo();
await p3.retomarLoPendiente();
await espera(60);
const t0 = Date.now();
await p3.apagar(300);
ver(Date.now() - t0 < 800, 'pero no se queda colgado si tarda demasiado');

hechos.length = 0;
demora = 0;
const p4 = nuevo();
await p4.apagar(100);
await p4.retomarLoPendiente();
await espera(60);
ver(!hechos.includes('turno:lujan'), 'apagándose no empieza ninguna nueva');

const [arch, prods] = process.argv.slice(2);
if (arch && prods) {
  const j = JSON.parse(readFileSync(arch, 'utf8')) as { h: string; a: string; t: string | null }[];
  const productos = JSON.parse(readFileSync(prods, 'utf8').trim().split('\n')[0]) as Product[];
  const bot = j.filter((x) => x.a === 'bot' && x.t);
  let np = 0;
  let prom = 0;
  console.log(`\n${bot.length} mensajes del bot`);
  const conParen = bot.filter((x) => /\(\$/.test(x.t!)).length;
  for (const x of bot) {
    if (prometeConsultar(x.t!)) prom++;
    const e = preciosMalEnLista(x.t!, productos);
    if (!e.length) continue;
    np++;
    if (e.some((q) => x.t!.includes(`(${q.escrito}`))) console.log(' $', x.h, e.map((q) => `${q.producto} ${q.escrito}≠${q.catalogo}`).join(' | '), '::', x.t!.split('\n').filter((l) => e.some((q) => l.includes(q.escrito))).join(' / ').slice(0, 200));
  }
  console.log(`con "($": ${conParen}; con precio mal: ${np}; con promesa: ${prom}`);
}
console.log(mal ? `\n${mal} MAL\n` : '\nTODO OK\n');
process.exit(mal ? 1 : 0);
