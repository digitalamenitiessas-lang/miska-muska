/**
 * Lo navideño se puede encargar para otro día aunque esté apagado.
 *
 * El 10/12/2026 el bot contestó "los pan dulces por ahora no están
 * disponibles" y le pasó los budines de siempre a quien preguntaba por el
 * budín relleno navideño: toda la sección estaba apagada y salía como
 * [no se encarga]. El local había pedido lo contrario: encendido se vende para
 * el momento, apagado se encarga para la fecha que quieran.
 *
 *   npx tsx scripts/probar-navidad-encargo.mts
 */
import { seEncargaConAnticipacion } from '../src/core/policies/rules.js';

const CASOS: [string, boolean][] = [
  ['Navidad y Año Nuevo', true],
  ['navidad y año nuevo', true],
  ['Navidad y Ano Nuevo', true],
  ['  Navidad  y Año Nuevo ', true],
  ['tortas', true],
  ['desayunos', true],
  // Lo de mostrador sigue sin encargarse
  ['cookies', false],
  ['Budines', false],
  ['mini-tortas', false],
  ['alfajores', false],
];

let fallas = 0;
for (const [categoria, espera] of CASOS) {
  const da = seEncargaConAnticipacion(categoria);
  const ok = da === espera;
  if (!ok) fallas++;
  console.log(`${ok ? 'ok ' : 'MAL'} ${JSON.stringify(categoria)} -> ${da} (esperaba ${espera})`);
}
console.log(fallas ? `\n${fallas} fallas` : '\nPasa todo');
process.exit(fallas ? 1 : 0);
