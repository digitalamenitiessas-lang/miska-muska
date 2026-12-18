/*
  Prueba la guarda del horario del 23/12 (policies/retiro-navidad.ts).
  Uso: npx tsx scripts/probar-horario-23.mts [volcado.txt]
  El volcado, si se pasa, es un mensaje del bot por línea: se cuentan los que
  la guarda frenaría, para ver que no rehace mensajes que estaban bien.
*/
import { readFileSync } from 'node:fs';
import {
  corregirHorario23,
  horaFueraDeFranja,
  mensajeConHorarioMal23,
} from '../src/core/policies/retiro-navidad.js';

const malos = [
  'Tu Box Felices Fiestas quedó confirmado para el miércoles 23 de diciembre a las 10:00 hs en Marcos Paz 473 ☺️',
  'Tu Box Felices Fiestas quedó encargado 🎄 Lo podés retirar el miércoles 23 de diciembre por la mañana en Marcos Paz 473 🫶🏼',
  'Listo! Queda para el 23/12 tipo 9 hs',
  'Te lo dejamos para el 23 de diciembre de 9 a 12 hs',
  'Solo te aclaro que el 23 de diciembre podés retirar de 14:00 a 21:30 hs 🎄',
];
const buenos = [
  'Perfecto! Tu Box Felices Fiestas quedó encargado 🎄 Lo podés retirar el miércoles 23 de diciembre de 14 a 21 hs en Marcos Paz 473 🫶🏼',
  'El 23/12 se retira de 14 a 21 hs. El box sale $45.000',
  'Para Navidad se retiran el 23 de diciembre a partir de las 14 hs',
  'Lo retirás el 23/12 a las 18:30 🫶🏼',
  'Abrimos a las 9 de la mañana.\nEl box se retira el 23 de diciembre de 14 a 21 hs.',
  'El Box Felices Fiestas sale $45.000 y el 23 de diciembre lo retirás de 14 a 21',
];
let fallas = 0;
for (const t of malos)
  if (!mensajeConHorarioMal23(t)) {
    fallas++;
    console.log('NO FRENÓ:', t);
  }
for (const t of buenos)
  if (mensajeConHorarioMal23(t)) {
    fallas++;
    console.log('FRENÓ DE MÁS:', t);
  }
for (const t of malos) {
  const c = corregirHorario23(t);
  if (mensajeConHorarioMal23(c)) {
    fallas++;
    console.log('NO CORRIGIÓ:', c);
  } else console.log('corregido:', c);
}
const horas: Array<[string, boolean]> = [
  ['10:00', true],
  ['9 a 12', true],
  ['por la mañana', true],
  ['14:00 a 21:00', false],
  ['15:00 a 16:00', false],
  ['20:30', false],
  ['14:00 a 21:30', true],
  ['', false],
  ['18', false],
];
for (const [h, esperado] of horas) {
  if (horaFueraDeFranja(h) !== esperado) {
    fallas++;
    console.log('HORA MAL:', h);
  }
}
console.log(fallas ? `${fallas} FALLAS` : 'todo bien');

const volcado = process.argv[2];
if (volcado) {
  const lineas = readFileSync(volcado, 'utf8').split('\n').filter(Boolean);
  const frenados = lineas.filter(
    (l) => /\bbox\b/i.test(l) && mensajeConHorarioMal23(l.replace(/ \/ /g, '\n')),
  );
  console.log(`\n${frenados.length} de ${lineas.length} mensajes con el 23 se frenarían:`);
  for (const l of frenados) console.log(' -', l.slice(0, 220));
}

// Insistencia y excepción del local (pedido de Agus, 18/12).
import { huboExcepcionDelLocal, insisteConOtroHorario } from '../src/core/policies/retiro-navidad.js';
const m = (direction: string, author: string, text: string) => ({ direction, author, text });
const insistencia: Array<[ReturnType<typeof m>[], boolean, boolean]> = [
  // [charla, insiste, excepción]
  [[m('in', 'human', 'lo retiro a la mañana'), m('out', 'bot', 'el 23 se retira de 14 a 21 hs'), m('in', 'human', 'no puedo, a la mañana tipo 10 no?')], true, false],
  [[m('in', 'human', 'lo retiro a la mañana')], false, false],
  [[m('out', 'bot', 'el 23 se retira de 14 a 21 hs'), m('in', 'human', 'dale, paso a las 18')], false, false],
  [[m('out', 'bot', 'el 23 se retira de 14 a 21 hs'), m('in', 'human', 'puedo a las 10?'), m('out', 'human', 'Dale, te hacemos la excepción, pasá a las 10')], true, true],
];
for (const [charla, insiste, excepcion] of insistencia) {
  if (insisteConOtroHorario(charla) !== insiste || huboExcepcionDelLocal(charla) !== excepcion) {
    console.log('INSISTENCIA MAL:', charla.map((x) => x.text).join(' | '));
    process.exitCode = 1;
  }
}
console.log('insistencia probada');
