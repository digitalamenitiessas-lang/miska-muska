/*
  El monitor, a mano. Es como Lu (o Claude) lee lo que encontró el monitor.

    npx tsx --env-file=../../.env.produccion scripts/monitor.mts ver [AAAA-MM-DD]
      Informe del día (si ya está) y la lista de hallazgos, de más grave a menos.

    npx tsx --env-file=../../.env.produccion scripts/monitor.mts probar <desde ISO> <hasta ISO>
      Revisa ese rango SIN guardar nada. Sirve para probar el revisor y medir
      cuánto cuesta.

    npx tsx --env-file=../../.env.produccion scripts/monitor.mts informe AAAA-MM-DD
      Arma (o rearma) y guarda el informe de ese día.

  En la compu hace falta el túnel a la base (puerto 5433); en el servidor, no.
*/
import { closeDb, exec, localToday, openDb, q } from '../src/core/store/db.js';
import { createRepositories } from '../src/core/store/repositories.js';
import { armarInforme, MODELO_MONITOR, revisar } from '../src/core/monitor/index.js';

openDb({ connectionString: process.env.DATABASE_URL!, password: process.env.DATABASE_PASSWORD, max: 2 });
const repos = createRepositories();
const [, , comando = 'ver', a, b] = process.argv;

const ORDEN: Record<string, number> = { alta: 0, media: 1, baja: 2 };

try {
  if (comando === 'probar') {
    if (!a || !b) throw new Error('uso: probar <desde ISO> <hasta ISO>');
    const r = await revisar(repos, { desde: new Date(a), hasta: new Date(b), guardar: false });
    console.log(
      `Modelo ${MODELO_MONITOR}: ${r.mensajes} mensajes del bot en ${r.charlas} charlas, ` +
        `${r.hallazgos.length} hallazgos, US$${r.costo.toFixed(4)}`,
    );
    for (const h of [...r.hallazgos].sort((x, y) => ORDEN[x.gravedad] - ORDEN[y.gravedad])) {
      console.log(`\n[${h.gravedad}] ${h.tipo} · ${h.conversationId} · ${h.mensajeAt.slice(11, 16)}Z`);
      console.log(`  dijo:  ${h.cita}`);
      console.log(`  mal:   ${h.problema}`);
      console.log(`  debía: ${h.queHacer}`);
    }
  } else if (comando === 'informe') {
    const fecha = a ?? localToday();
    const { informe, costo } = await armarInforme(fecha);
    await exec(
      `INSERT INTO monitor_informes (fecha, informe, costo_usd) VALUES ($1::date, $2, $3)
       ON CONFLICT (fecha) DO UPDATE SET informe = EXCLUDED.informe, costo_usd = EXCLUDED.costo_usd, created_at = now()`,
      [fecha, JSON.stringify(informe), costo],
    );
    console.log(JSON.stringify(informe, null, 2));
  } else {
    const fecha = a ?? localToday();
    const inf = await q<{ informe: unknown }>('SELECT informe FROM monitor_informes WHERE fecha = $1::date', [fecha]);
    if (inf[0]) console.log(JSON.stringify(inf[0].informe, null, 2));
    const corr = await q<{ n: number; mensajes: number; hallazgos: number; costo: number; errores: number }>(
      `SELECT count(*)::int AS n, coalesce(sum(mensajes),0)::int AS mensajes, coalesce(sum(hallazgos),0)::int AS hallazgos,
              coalesce(sum(costo_usd),0)::float AS costo, count(error)::int AS errores
         FROM monitor_corridas WHERE (hasta AT TIME ZONE 'America/Argentina/Tucuman')::date = $1::date`,
      [fecha],
    );
    const c = corr[0];
    console.log(
      `\n${fecha}: ${c.n} pasadas, ${c.mensajes} mensajes revisados, ${c.hallazgos} hallazgos, ` +
        `US$${c.costo.toFixed(4)}${c.errores ? `, ${c.errores} pasadas con error` : ''}`,
    );
    const hs = await q<{
      conversation_id: string;
      mensaje_at: Date;
      tipo: string;
      gravedad: string;
      cita: string;
      problema: string;
      que_hacer: string;
    }>(
      `SELECT conversation_id, mensaje_at, tipo, gravedad, cita, problema, que_hacer FROM monitor_hallazgos
        WHERE (mensaje_at AT TIME ZONE 'America/Argentina/Tucuman')::date = $1::date ORDER BY mensaje_at`,
      [fecha],
    );
    for (const h of hs.sort((x, y) => ORDEN[x.gravedad] - ORDEN[y.gravedad])) {
      const hora = new Date(h.mensaje_at).toLocaleTimeString('es-AR', {
        timeZone: 'America/Argentina/Tucuman',
        hour: '2-digit',
        minute: '2-digit',
      });
      console.log(`\n[${h.gravedad}] ${h.tipo} · ${h.conversation_id} · ${hora}`);
      console.log(`  dijo:  ${h.cita}`);
      console.log(`  mal:   ${h.problema}`);
      console.log(`  debía: ${h.que_hacer}`);
    }
  }
} finally {
  await closeDb();
}
