/* Los errores del 31/12 a la mañana. npx tsx scripts/probar-errores-del-31.mts */
import { corregirDiaPanDulce, panDulceCualquierDia } from '../src/core/policies/pan-dulce.js';
import { niegaElPopurri } from '../src/core/policies/anio-nuevo.js';
import { ofreceApagados } from '../src/core/policies/apagados.js';
import { preciosSueltosMal } from '../src/core/policies/precio-suelto.js';
import {
  cantidadDeBoxQueDijo, daPorHechoElEnvio, elLocalYaVioElEnvio, olvidaLosNavidenos,
  preciosSinTaccMal, repreguntaElDia, sinLosDeSinTacc,
} from '../src/core/policies/errores-del-31.js';

let mal = 0;
const ok = (n: string, x: boolean) => { if (!x) mal++; console.log(`${x ? 'ok ' : 'MAL'} ${n}`); };
const p = (id: string, name: string, price: number, category: string, availableToday = true) => ({ id, name, price, category, availableToday }) as never;
const cat = [
  p('1', 'Cookie red velvet', 4500, 'Cookies'), p('2', 'Cookie red velvet sin TACC', 6200, 'Sin TACC'),
  p('3', 'Box Popurrí Navideño', 30000, 'Navidad y Año Nuevo'), p('4', 'Box Degustación', 48000, 'Navidad y Año Nuevo'),
  p('5', 'Box requete feliz', 25000, 'desayunos'),
];
const inn = (...t: string[]) => t.map((text) => ({ direction: 'in', author: 'human', text }));
const H = '2026-12-31';

// 1. pan dulce
ok('hoy u otro día → hoy', corregirDiaPanDulce('Para hoy o para otro día?', H) === 'Para hoy?');
ok('cualquier día → hoy', corregirDiaPanDulce('Los pan dulces los encargás para cualquier día', H) === 'Los pan dulces los encargás para hoy');
ok('el 29 quedan dos', corregirDiaPanDulce('para otro día?', '2026-12-29') === 'para el 30 o 31 de diciembre?');
ok('desde el 1/1 no rige', !panDulceCualquierDia('pan dulce para cualquier día', '2027-01-01'));
// 2. sin TACC
const bien = 'Lo que sí tenemos sin TACC es la Cookie red velvet ($6.200).';
ok('sin TACC a $6.200 no se toca', !sinLosDeSinTacc(preciosSueltosMal(bien, cat), bien, cat).length && !preciosSinTaccMal(bien, cat).length);
ok('sin TACC a $4.500 está mal', preciosSinTaccMal(bien.replace('6.200', '4.500'), cat)[0]?.catalogo === 6200);
ok('la común a $4.500 está bien', !preciosSinTaccMal('Cookie red velvet $4.500', cat).length);
ok('la común no es sin TACC', !preciosSinTaccMal('La Cookie red velvet $4.500 no es sin TACC', cat).length);
// 3. seña
ok('no se toma seña', !niegaElPopurri('Para el Popurrí Navideño no se toma seña, se paga el total.', cat, H));
ok('se agotó sigue', !!niegaElPopurri('El Box Popurrí Navideño se agotó.', cat, H));
// 4. cantidad
ok('abonado 2', cantidadDeBoxQueDijo(inn('Te puedo dejar abonado 2?.\nEstoy buscando quien pueda ir a buscar'))?.cantidad === 2);
ok('son dos box', cantidadDeBoxQueDijo(inn('Listooo, son dos box por favor'))?.cantidad === 2);
ok('2 de enero no', !cantidadDeBoxQueDijo(inn('lo quiero para el 2 de enero')));
ok('a las 2 no', !cantidadDeBoxQueDijo(inn('paso a las 2', 'mi dni es 47.773.476')));
ok('$30.000 el box no', !cantidadDeBoxQueDijo(inn('el de $30.000 el box')));
ok('después dijo uno solo', !cantidadDeBoxQueDijo(inn('quiero 2 box', 'mejor uno solo')));
// 5. día
ok('ya dijo para hoy', !!repreguntaElDia('Solo confirmame: lo querés todo para hoy, o el box para otro día?', inn('para hoy, sería para ahora el envío', 'Mejor lo pido en otro uber')));
ok('para qué día', !!repreguntaElDia('Claro! Para qué día lo querés?', inn('Sería para hoy')));
ok('no lo dijo', !repreguntaElDia('Para qué día lo querés?', inn('quiero uno')));
ok('preguntó si hay para hoy', !repreguntaElDia('Para qué día lo querés?', inn('tenes box para hoy?')));
ok('cambió a mañana', !repreguntaElDia('Para qué día lo querés?', inn('para hoy', 'o mejor mañana')));
// 6. envío
ok('lo llevamos sin problema', !!daPorHechoElEnvio('Perfecto, lo llevamos a Yerba Buena sin problema 🫶🏼'));
ok('lo podemos llevar, consulto', !daPorHechoElEnvio('Dale, lo llevamos con nuestro cadete si hay, te lo confirmo en un rato'));
ok('explicar la regla', !daPorHechoElEnvio('Los desayunos los llevamos nosotros con nuestro cadete, el costo depende de la zona'));
ok('el local ya pasó el costo', elLocalYaVioElEnvio([{ direction: 'out', author: 'human', text: 'el envío sale 6.000' }]));
// 7. el box
const des = 'Tenemos: Box Popurrí $36.000, Box Requete Feliz $25.000';
ok('cuánto sale el box', olvidaLosNavidenos(des, inn('Cuánto sale el box'), cat, H, 700)?.length === 2);
ok('pidió desayuno', !olvidaLosNavidenos(des, inn('box de desayuno para mi mamá'), cat, H, 700));
ok('pidió sin TACC', !olvidaLosNavidenos(des, inn('Hola te quedó box sin tacc'), cat, H, 700));
ok('después de las 16', !olvidaLosNavidenos(des, inn('Cuánto sale el box'), cat, H, 970));
ok('ya nombra los navideños', !olvidaLosNavidenos(`${des} y Box Popurrí Navideño`, inn('Cuánto sale el box'), cat, H, 700));
// 8. lista sin TACC con apagados
const cat2 = [...cat, p('8', 'Alfajor de maicena sin TACC', 4300, 'Sin TACC', false)];
ok('lista un apagado sin TACC', ofreceApagados('Tenemos productos sin TACC:\n🍪 Cookie red velvet sin TACC\n🫘 Alfajor de maicena sin TACC', cat2).length === 1);
ok('dice que no queda', !ofreceApagados('Sin TACC hay cookie.\nAlfajor de maicena sin TACC hoy no nos queda', cat2).length);
console.log(mal ? `\n${mal} MAL` : '\nTODO OK');
process.exit(mal ? 1 : 0);
