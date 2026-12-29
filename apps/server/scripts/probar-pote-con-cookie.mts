/** El pote de helado no se ofrece sin cookie (29/12). */
import {
  aclararQueVaConCookie,
  corregirPoteSolo,
  ofreceElPoteSolo,
} from '../src/core/policies/pote-con-cookie.ts';

const prods = [
  { name: 'Pote helado americana', category: 'HELADO', price: 4000, availableToday: true },
  { name: 'Cookie red velvet', category: 'cookies', price: 4500, availableToday: true },
  { name: 'Cookie nutella', category: 'cookies', price: 5500, availableToday: true },
] as any[];
let mal = 0;
const ver = (ok: boolean, t: string, r = '') => {
  if (!ok) mal++;
  console.log(ok ? 'ok ' : 'MAL', t.replace(/\n/g, ' / '), r && `→ ${r.replace(/\n/g, ' / ')}`);
};

for (const [t, solo] of [
  ['O si querés esperar un poquito más, con $4.000 tenés el helado solo (y si sumás una cookie, suben los pesos un poco más).', true],
  ['Lo que sí: si juntás $4.000 más (esos $2.000 que tenés + $2.000 más), ya tenés el pote. Y si le sumás una cookie, te sale más sabroso todavía 🍦', true],
  ['Te puedo vender el pote de helado sin cookie.', true],
  ['El pote no se vende solo, va con una cookie.', false],
  ['El helado va siempre con una cookie, no sale solo.', false],
  ['Dos potes de helado o uno solo?', false],
  ['Con $9.500 te llevás el pote y una cookie nutella.', false],
  ['Solo me falta: el pote, de qué sabor lo querés?', false],
] as [string, boolean][]) {
  const s = !!ofreceElPoteSolo(t);
  const r = corregirPoteSolo(t, prods);
  ver(s === solo && (solo ? !ofreceElPoteSolo(r) && r.includes('desde $8.500') : r === t), t, solo ? r : '');
}

for (const [t, cambia] of [
  ['Tenemos cookies desde $4.500, brownies desde $5.000, potes de helado desde $4.000, desayunos desde $25.000.', true],
  ['🍪 Cookies\nCookie nutella $5.500\n\n🧊 Helado\nPote americana — $4.000', true],
  ['El pote sale $4.000 y va siempre acompañado de una cookie.', false],
  ['El pote ($4.000) + la cookie nutella ($5.500) salen $9.500', false],
  ['Si querés podés agregarle un pote de helado que sale $4.000 más a tu cookie', false],
  ['Pote helado americana $4.000\nCookie nutella $5.500\nTotal: $9.500', false],
] as [string, boolean][]) {
  const r = aclararQueVaConCookie(t, prods);
  ver((r !== t) === cambia && (!cambia || r.includes('$4.000 + la cookie que elijas')), t, cambia ? r : '');
}
console.log(mal ? `${mal} MAL` : 'TODO OK');
process.exit(mal ? 1 : 0);
