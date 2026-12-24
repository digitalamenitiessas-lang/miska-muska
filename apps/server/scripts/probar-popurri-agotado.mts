/** Prueba que el Popurrí Navideño apagado no se ofrezca. */
import { nombraElPopurriAgotado as n, preguntaPopurri } from '../src/core/policies/box-popurri.ts';
import { seEncargaProducto } from '../src/core/policies/rules.ts';
const box = (name: string, price: number, availableToday: boolean, category = 'Navidad y Año Nuevo') => ({ id: name, name, price, availableToday, category }) as never;
const off = [box('Box Popurrí Navideño', 30000, false), box('Box popurrí desayuno', 36000, true, 'Desayunos'), box('Box Felices Fiestas', 45000, true), box('Box Degustación', 48000, true)];
const on = [box('Box Popurrí Navideño', 30000, true)];
let mal = 0; const es = (t: string, a: unknown, b: unknown) => { if (a !== b) mal++; console.log(a === b ? 'ok ' : 'MAL', t); };
es('00:22 lista', n('- Box Felices Fiestas o Box Popurrí Navideño (con pan dulces y budines rellenos)', off), true);
es('07:09 disponible', n('Sí, el Box Popurrí Navideño está disponible para hoy!\n\nLo podés retirar entre las 9 y las 16 hs', off), true);
es('08:45 agotado', n('Uy, se agotó 🫣 No hay más del Popurrí Navideño para estas fiestas.', off), false);
es('09:25 los dos', n('🎄 Box Popurrí Navideño ($30.000): 2 mini pan dulces — pero ese ya se agotó, no queda más.', off), false);
es('desayuno', n('Box Popurrí de desayuno — $36.000', off), false);
es('prendido', n('Tenemos el Box Popurrí Navideño', on), false);
es('no se encarga', seEncargaProducto(off[0]), false);
es('desayuno se encarga', seEncargaProducto(off[1]), true);
es('prendido se encarga', seEncargaProducto(on[0]), true);
console.log(preguntaPopurri(off)); console.log(mal ? `${mal} MAL` : 'TODO OK'); process.exit(mal ? 1 : 0);
