// Pruebas de la venta nocturna de Navidad (Sofi, 21/12). Sin base de datos.
import {
  comprometeLaManana,
  esDeNavidad,
  mananaQueSeCompromete,
  ventaNocturnaNavidadActiva,
} from '../src/core/policies/venta-nocturna-navidad.ts';

let fallas = 0;
const ok = (nombre: string, real: unknown, esperado: unknown) => {
  const bien = JSON.stringify(real) === JSON.stringify(esperado);
  if (!bien) fallas++;
  console.log(`${bien ? '✓' : '✗'} ${nombre}${bien ? '' : ` — dio ${JSON.stringify(real)}, esperaba ${JSON.stringify(esperado)}`}`);
};

const noche = new Date('2026-12-21T23:30:00-03:00');
const madrugada = new Date('2026-12-22T02:00:00-03:00');
ok('activa el 21 a la noche', ventaNocturnaNavidadActiva(noche), true);
ok('activa el 23 a la noche', ventaNocturnaNavidadActiva(new Date('2026-12-23T23:00:00-03:00')), true);
ok('activa el 24 a las 3', ventaNocturnaNavidadActiva(new Date('2026-12-24T03:00:00-03:00')), true);
ok('apagada el 24 a las 9', ventaNocturnaNavidadActiva(new Date('2026-12-24T09:00:00-03:00')), false);
ok('mañana desde la noche', mananaQueSeCompromete(noche), '2026-12-22');
ok('mañana desde la madrugada', mananaQueSeCompromete(madrugada), '2026-12-22');
ok('mañana a las 9: consulta', comprometeLaManana('2026-12-22', '9:00', noche), true);
ok('mañana 10:30: consulta', comprometeLaManana('2026-12-22', '10:30', noche), true);
ok('mañana sin hora: consulta', comprometeLaManana('2026-12-22', null, noche), true);
ok('mañana 11 a 16: se toma', comprometeLaManana('2026-12-22', '11:00 a 16:00', noche), false);
ok('mañana 17: se toma', comprometeLaManana('2026-12-22', '17:00', noche), false);
ok('el 23 a las 9: se toma (no es mañana)', comprometeLaManana('2026-12-23', '9:00', noche), false);
ok('hoy desde la madrugada 10: consulta', comprometeLaManana('2026-12-22', '10', madrugada), true);
ok('ayer: consulta', comprometeLaManana('2026-12-21', '18:00', madrugada), true);
ok('sin fecha: consulta', comprometeLaManana(null, '18:00', noche), true);
ok('navidad sí', esDeNavidad({ category: 'Navidad y Año Nuevo' }), true);
ok('cookies no', esDeNavidad({ category: 'cookies' }), false);
console.log(fallas ? `${fallas} FALLAS` : 'TODO BIEN');
process.exit(fallas ? 1 : 0);
