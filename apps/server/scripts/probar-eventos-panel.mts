/**
 * /api/eventos: el panel pregunta cuando el stream no pasa (quick tunnel, 29/12).
 * npx tsx scripts/probar-eventos-panel.mts
 */
process.env.ADMIN_TOKEN = 'prueba';
const { buildServer } = await import('../src/api/server.js');
const { bus, log } = await import('../src/core/events/bus.js');
const app = await buildServer({ repos: {}, pipeline: {}, channels: {} } as never);
const base = await app.listen({ port: 0, host: '127.0.0.1' });
const pedir = async (desde: string, token = 'prueba') => {
  const t = Date.now();
  const r = await fetch(`${base}/api/eventos?desde=${desde}`, { headers: { authorization: `Bearer ${token}` } });
  return { codigo: r.status, ms: Date.now() - t, ...((await r.json()) as { events: Array<{ conversationId?: string }>; cursor: string; perdido: boolean }) };
};
const tipeo = (id: string) => bus.emit({ type: 'typing', conversationId: id, on: true });
let mal = 0;
const ok = (n: string, c: boolean, v: unknown) => { if (!c) mal++; console.log(c ? '✓' : '✗', n, c ? '' : JSON.stringify(v)); };

const sin = await pedir('', 'otra');
ok('sin la clave no entra', sin.codigo === 401, sin);
const uno = await pedir('');
ok('recién abierto: recarga y da un cursor', uno.perdido && !!uno.cursor, uno);
const espera = pedir(uno.cursor);
setTimeout(() => { log('info', 'esto no viaja'); }, 200);
setTimeout(() => { tipeo('a'); tipeo('b'); }, 600);
const dos = await espera;
ok('espera, y contesta apenas pasa algo', dos.ms > 550 && dos.ms < 1500 && dos.events.map((e) => e.conversationId).join() === 'a,b', dos);
tipeo('c');
const tres = await pedir(dos.cursor);
ok('lo que pasó entre dos consultas no se pierde ni se repite', tres.ms < 300 && tres.events.map((e) => e.conversationId).join() === 'c', tres);
for (let i = 0; i < 600; i++) tipeo('x');
ok('estuvo dormido demasiado: recarga', (await pedir(tres.cursor)).perdido, '');
ok('bot reiniciado: recarga', (await pedir('viejo.3')).perdido, '');
const quieto = await pedir((await pedir('')).cursor);
ok('sin novedades contesta vacío a los 20 s', quieto.ms > 19_000 && quieto.ms < 22_000 && !quieto.events.length && !quieto.perdido, quieto);
ok('no quedan oyentes colgados', bus.subscriberCount === 0, bus.subscriberCount);
console.log(mal ? `${mal} MAL` : 'TODO OK');
process.exit(mal ? 1 : 0);
