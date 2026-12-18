/*
  Prueba la guarda de los datos de pago (policies/pagos.ts).
  Uso: npx tsx scripts/probar-pagos.mts [volcado.txt]
  El volcado es "conversation_id ¦ mensaje" por línea, con la primera línea
  "aliasPedidos|titular|aliasCursos|titularCursos". Cuenta cuántos mensajes
  reales se habrían frenado, mirando como cuenta correcta la de pedidos salvo
  que el mensaje hable de cursos.
*/
import { readFileSync } from 'node:fs';
import { corregirDatosDePago, datosDePagoMal } from '../src/core/policies/pagos.js';

const pedidos = { alias: 'miskapedidos', titular: 'Mathias Exequiel Lovey' };
const cursos = { alias: 'miskamuskacursos', titular: 'Marcela Urrea Bianchini' };

let fallas = 0;
const casos: Array<[string, boolean]> = [
  ['🏦 Alias: miskacursos\nTitular: Marcela Urrea Bianchini', true],
  ['Alias: miskamuskacursos\nTitular: Marcela Urrea Bianchini', true],
  ['Alias: miskapedidos\nTitular: Mathias Exequiel Lovey', false],
  ['Alias: miska.pedidos', true],
  ['Seguinos en Instagram @miskamuska', false],
  ['Gracias por elegir Miska Muska 🩷', false],
];
for (const [t, mal] of casos) {
  const r = datosDePagoMal(t, { correcta: pedidos, otras: [cursos] });
  if (!!r.length !== mal) {
    fallas++;
    console.log('MAL:', t, r);
  }
  if (r.length) {
    const c = corregirDatosDePago(t, { correcta: pedidos, malos: r });
    if (datosDePagoMal(c, { correcta: pedidos, otras: [cursos] }).length) {
      fallas++;
      console.log('NO CORRIGIÓ:', c);
    } else console.log('corregido:', c.replace(/\n/g, ' / '));
  }
}
console.log(fallas ? `${fallas} FALLAS` : 'todo bien');

const volcado = process.argv[2];
if (volcado) {
  const [, ...lineas] = readFileSync(volcado, 'utf8').split('\n').filter(Boolean);
  const curso = /\b(curso|cursos|clase|clases|taller|masterclass|inscrib|inscripci|lugar)/i;
  const frenados = lineas.filter((l) => {
    const texto = l.split(' ¦ ').slice(1).join(' ¦ ');
    const esCurso = curso.test(texto);
    return (
      datosDePagoMal(
        texto,
        esCurso
          ? { correcta: cursos, permitidas: [pedidos] }
          : { correcta: pedidos, otras: [cursos] },
      ).length > 0
    );
  });
  console.log(`\n${frenados.length} de ${lineas.length} mensajes reales se frenarían:`);
  for (const l of frenados) console.log(' -', l.slice(0, 230));
}
