/* Los cuatro errores del sábado 2/1/2027. Sin red ni base. */
import { cadeteParaOtraCosa } from '../src/core/policies/cadete.js';
import { cierraElMediodia, corregirMediodia } from '../src/core/policies/carrito.js';
import { preguntaPorHoy } from '../src/core/policies/errores-del-31-tarde.js';
import { corregirTortasDeHoy, ofreceTortasDeHoy } from '../src/core/policies/tortas-de-hoy.js';

let mal = 0;
const ok = (nombre: string, da: unknown, espera: unknown) => {
  const bien = JSON.stringify(da) === JSON.stringify(espera);
  if (!bien) mal += 1;
  console.log(`${bien ? '✓' : '✗'} ${nombre}${bien ? '' : ` → ${JSON.stringify(da)}`}`);
};
const SAB = '2027-01-02';

// 1. De 13 a 16 atiende el carrito.
const cerrado = 'Entre las 13:30 y las 16 el local está cerrado, lamentablemente 🙈\n\nPasás a partir de las 16:00?';
ok('"cerrado de 13:30 a 16" se marca', !!cierraElMediodia(cerrado, SAB), true);
ok('y se corrige nombrando el carrito', /carrito/.test(corregirMediodia(cerrado, SAB)) && !/cerrado/.test(corregirMediodia(cerrado, SAB)), true);
ok('corregido ya no se marca', cierraElMediodia(corregirMediodia(cerrado, SAB), SAB), null);
ok('"hasta las 13:30 y reabrimos a las 16" se marca', !!cierraElMediodia('Hoy estamos hasta las 13:30, y reabrimos a las 16 hs.', SAB), true);
ok('el horario entero pasa', cierraElMediodia('Mañana viernes estamos cerrados; el sábado abrimos de 8 a 13:30 y de 16 a 21:30', SAB), null);
ok('si nombra el carrito pasa', cierraElMediodia('De 13:30 a 16 estamos cerrados y se atiende solo por el carrito de adelante', SAB), null);
ok('el domingo no aplica', cierraElMediodia(cerrado, '2027-01-03'), null);

// 2. Nuestro cadete, solo para desayunos y box.
const mini = [{ direction: 'in', text: '¿Qué precio tiene la mini torta?' }, { direction: 'in', text: 'y el envío tiene algún costo?' }];
ok('cadete para una mini torta se marca', !!cadeteParaOtraCosa('Si preferís que te lo llevemos nosotros con cadete, pasame la dirección.', mini), true);
ok('cotizar el envío también', !!cadeteParaOtraCosa('En un ratito te confirman cuánto sale el envío a Perú 2080, dale?', mini), true);
ok('recomendar el Uber pasa', cadeteParaOtraCosa('No hacemos envío con cadete, pero podés mandar un Uber Moto a retirarla.', mini), null);
ok('para un desayuno pasa', cadeteParaOtraCosa('Te lo llevamos con nuestro cadete 🫶🏼', [{ direction: 'in', text: 'quiero un desayuno para mañana' }]), null);

// 3. Tortas para hoy, por tamaño.
const t = (name: string, price: number, availableToday: boolean) => ({ id: name, name, price, availableToday, category: 'tortas' });
const cat = [
  t('Torta matilda 10 porciones', 40000, true), t('Torta 3 leches 10 porciones', 38500, true),
  t('Torta 3 leches 20 porciones', 48500, false), t('Torta chaja 10 porciones', 38500, false),
] as never;
ok('la de 20 apagada, en lista de hoy', !!ofreceTortasDeHoy('Tenemos estas tortas disponibles hoy:\n\n🍛 Torta 3 Leches (10 o 20 porciones) — $38.500 / $48.500', cat, true), true);
ok('la apagada cuando la pide para hoy', !!ofreceTortasDeHoy('Tenemos otras opciones de 10 porciones: Matilda o Chajá 🥰', cat, true), true);
ok('las prendidas pasan', ofreceTortasDeHoy('Tenemos estas tortas disponibles hoy:\n\n🍛 Torta 3 Leches (10 porciones) — $38.500', cat, true), null);
ok('para otro día pasa', ofreceTortasDeHoy('Tenemos opciones de 10 porciones: Matilda o Chajá 🥰', cat, false), null);
const corr = corregirTortasDeHoy('Tenemos otras opciones de 10 porciones: Matilda o Chajá 🥰', cat, true);
ok('el último recurso dice lo que hay', /matilda/i.test(corr) && !/chaj/i.test(corr), true);
const ya = new Date('2027-01-02T12:00:00-03:00');
const dice = (text: string) => [{ direction: 'in', text, createdAt: ya.toISOString() }] as never;
ok('"en este momento" es para hoy', preguntaPorHoy(dice('que tortas tienen en este momento?'), ya), true);
ok('"para el lunes" no', preguntaPorHoy(dice('que tortas hacen para el lunes?'), ya), false);

console.log(mal ? `\n${mal} MAL` : '\nTodo bien');
process.exit(mal ? 1 : 0);
