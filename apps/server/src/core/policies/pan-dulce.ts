/*
  LOS PAN DULCES SE ENCARGAN SOLO PARA EL 29, 30 O 31 (Agus, 24/12): "panes ahora
  actualizo el stock, pero sí pueden encargar para el 29/30 o 31". Para el día se
  venden si están prendidos en el panel; para otra fecha, nada más que esas tres.
*/
import type { Product } from '../types/domain.js';

export const DIAS_PAN_DULCE = ['2026-12-29', '2026-12-30', '2026-12-31'];
const HASTA = '2026-12-31';

const plano = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const esPanDulce = (p: Pick<Product, 'name'> | null | undefined): boolean =>
  !!p && /^pan dulce/.test(plano(p.name.trim()));

/** ¿Un pan dulce para esa fecha no se toma? El mismo día lo decide el stock. */
export const fechaMalDePanDulce = (fecha: string | null | undefined, hoy: string): boolean =>
  !!fecha && hoy <= HASTA && fecha > hoy && !DIAS_PAN_DULCE.includes(fecha);

const CUALQUIER_DIA =
  /\b(?:para |en )?(?:cualquier (?:otro )?dia|otro dia|otra fecha|el dia que (?:lo |los )?(?:necesites|quieras|prefieras|te quede bien)|la fecha que (?:lo |los )?(?:necesites|quieras|prefieras))(?: que (?:lo |los )?(?:necesites|quieras|prefieras))?/;
const DICE_CUANDO = /\b(?:29|30|31)\b/;

/** ¿Ofrece encargar un pan dulce para cualquier día? */
export function panDulceCualquierDia(texto: string, hoy: string): boolean {
  if (hoy > HASTA) return false;
  const t = plano(texto);
  return /\bpan(?:es)? dulces?\b/.test(t) && CUALQUIER_DIA.test(t) && !DICE_CUANDO.test(t.replace(/\$\s?[\d.]+/g, ''));
}

/** Último recurso: "para el día que quieras" pasa a ser la fecha posible. */
export function corregirDiaPanDulce(texto: string): string {
  return texto.replace(
    /\b(?:para |en )?(?:cualquier (?:otro )?d[ií]a|otro d[ií]a|otra fecha|el d[ií]a que (?:lo |los )?(?:necesites|quieras|prefieras|te quede bien)|la fecha que (?:lo |los )?(?:necesites|quieras|prefieras))(?: que (?:lo |los )?(?:necesites|quieras|prefieras))?/i,
    'para el 29, 30 o 31 de diciembre',
  );
}

/*
  "SE ENCARGAN PARA EL 29, 30 O 31 Y LOS RETIRÁS EL 30" (Agus, 26/12: "no se
  entiende, parece que lo retira el miércoles directamente"). El modelo pegaba
  la regla de los tres días con la de año nuevo. Se dice como lo pidió el local:
  "A partir del martes tendremos pan dulce. Te gustaría encargar para algún
  día?". El horario se dice cuando elige el día. Si ya dijo que es para año
  nuevo, va directo el 30.
*/
const RETIROS: [string, string][] = [
  ['2026-12-29', 'el martes 29'],
  ['2026-12-30', 'el miércoles 30 (de 14 a 21 hs)'],
  ['2026-12-31', 'el jueves 31 (de 11 a 16 hs)'],
];
const PRIMER_DIA = DIAS_PAN_DULCE[0]!;
export const PREGUNTA_DIA_PAN_DULCE = 'Te gustaría encargar para algún día?';

/** Los días que quedan, cada uno con su horario: "el miércoles 30 (de 14 a 21 hs) o el jueves 31 (de 11 a 16 hs)". */
export function diasDeRetiroPanDulce(hoy: string): string {
  const d = RETIROS.filter(([f]) => f > hoy).map(([, t]) => t);
  return d.length > 1 ? `${d.slice(0, -1).join(', ')} o ${d.at(-1)}` : (d[0] ?? '');
}

const TRES_DIAS =
  '(?:para\\s+)?(?:el\\s+)?(?:martes\\s+)?\\b29(?:\\/12)?\\s*[,/]\\s*(?:el\\s+)?(?:mi[eé]rcoles\\s+)?30(?:\\/12)?\\s*,?\\s*(?:o|y|u|\\/)\\s*(?:el\\s+)?(?:jueves\\s+)?31(?:\\/12)?\\b(?:\\s+de\\s+diciembre)?';
const Y_RETIRAS =
  '\\s*,?\\s*(?:y|pero)\\s+(?:los\\s+|las\\s+|lo\\s+|la\\s+|se\\s+)?retir[a-záéíóú]+\\s+(?:solo\\s+)?(?:el\\s+)?(?:mi[eé]rcoles\\s+)?30\\b[^.\\n!?]*?\\b21(?:\\s?hs)?\\b';
/** "se pueden encargar para el 29, 30 o 31 (y los retirás el 30…)". Si es una pregunta ("para el 29, 30 o 31?") no se toca. */
const SE_ENCARGAN = new RegExp(
  '(?<![a-záéíóúñ])(?:(?:se|los|las|lo|la)\\s+)?(?:(?:pued|pod)[a-záéíóú]+\\s+)?encarg[a-záéíóú]+\\s+(?:solo\\s+|sólo\\s+)?' +
    TRES_DIAS + '(?:' + Y_RETIRAS + ')?(?!\\s*\\?)(?:,?\\s+si\\s+(?:quer[eé]s|te interesan?|te queda bien alguno de esos d[ií]as)(?![a-záéíóúñ]))?',
  'i',
);
/** La oración suelta "para año nuevo se retiran el 30 de 14 a 21", con su emoji. */
const ACLARA_EL_30 =
  /[ \t]*(?:(?:y\s+)?si\s+(?:es|son|lo quer[eé]s|los quer[eé]s)\s+)?\bpara\s+(?:el\s+)?a[nñ]o\s+nuevo,?\s+(?:se\s+|los\s+|lo\s+)?retir[a-záéíóú]+\s+(?:el\s+)?(?:mi[eé]rcoles\s+)?30\b[^.\n!?]*?\b21(?:\s?hs)?\b\.?[ \t]*(?:\p{Extended_Pictographic}[\p{Emoji_Modifier}\uFE0F]*[ \t]*)*/giu;
const CUAL_TE_GUSTA = /(?:¿\s*)?\bcu[aá]l(?:es)?\s+te\s+(?:gust|llam|tent|copa)[^?\n]*\?/i;

/** Las burbujas con los días de los pan dulces dichos claros, o null si no hay nada que tocar. */
export function aclararDiasPanDulce(burbujas: string[], hoy: string, paraAnioNuevo: boolean): string[] | null {
  const dias = diasDeRetiroPanDulce(hoy);
  const todo = burbujas.join('\n');
  if (!dias || !SE_ENCARGAN.test(todo)) return null;
  const antes = hoy < PRIMER_DIA;
  const hayOtros = /\bbox\b|\bbudin/.test(plano(todo));
  const suelto = (x: string): boolean => /\bpan(?:es)? dulces?\b/.test(plano(x).replace(/\bmini pan(?:es)? dulces?\b/g, ''));
  const nuevas = burbujas.map((b, i) =>
    b
      .split('\n')
      .map((linea, j, lineas) =>
        linea.replace(SE_ENCARGAN, (m, pos: number) => {
          const nombrado = suelto(linea.slice(0, pos));
          // Venía hablando del pan dulce y el box aparece recién después.
          const previo = [...burbujas.slice(0, i), ...lineas.slice(0, j)].join('\n');
          const hablabaDePan = suelto(previo) && !/\bbox\b|\bbudin/.test(plano(previo));
          let t: string;
          // Los box y los budines son para cualquier día: los tres días son solo de los pan dulces.
          if (hayOtros && !nombrado && !hablabaDePan) {
            t = `se encargan para el día que necesites (los pan dulces sueltos, ${antes ? 'a partir del martes 29' : `para ${dias}`})`;
          } else if (paraAnioNuevo && hoy < '2026-12-30') {
            t = 'se encargan para retirar el miércoles 30 de diciembre de 14 a 21 hs';
          } else if (!antes) {
            t = `se encargan para retirar ${dias}`;
          } else {
            t = nombrado ? 'los vamos a tener a partir del martes 29' : 'a partir del martes 29 tendremos pan dulce';
          }
          const empieza = pos === 0 || /[.!?…]\s*$|[^\p{L}\p{N},;:)\s]\s*$/u.test(linea.slice(0, pos));
          return empieza && /^\p{Lu}/u.test(m) ? t[0]!.toUpperCase() + t.slice(1) : t;
        }),
      )
      .join('\n'),
  );
  if (hayOtros) return nuevas;
  const limpias = nuevas
    .map((b) => b.replace(ACLARA_EL_30, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim())
    .filter(Boolean);
  if (!antes || paraAnioNuevo) return limpias;
  return limpias.map((b) =>
    b.replace(CUAL_TE_GUSTA, PREGUNTA_DIA_PAN_DULCE).replace(/(?:¿\s*)?\bcu[aá]l de esos d[ií]as[^?\n]*\?/i, 'Para qué día lo querés?'),
  );
}

/*
  UN SOLO PRECIO PARA TODOS LOS PAN DULCES (27/12). A Guada le escribió "1/2 kg
  $35.000 · 1/4 kg $20.000" y abajo los tres sabores, y el de dulce de leche y
  garrapiñadas sale menos. El renglón no nombra ningún producto, así que el
  control de precios no lo veía. Se corrige solo, con los precios del catálogo.
*/
const SABORES: [RegExp, RegExp][] = [
  [/\bnutella\b|\bferrero\b/, /nutella/],
  [/\bkinder\b/, /kinder/],
  [/\bdulce de leche\b|\bgarrapin/, /dulce de leche/],
];
const TAMANIO_PRECIO = /\b1\/([24])(\s*kg\b[^\n$·|]{0,14}?)(\$\s?(?:\d{1,3}(?:\.\d{3})+|\d+))/gi;
/** "2 pan dulces de 1/4 kg = $36.000" es una cuenta, no el precio de uno. */
const ES_CUENTA = /\btotal\b|=|\b(?:son|serian|suman)\b|\b(?:[2-9]|\d\d|dos|tres|cuatro|cinco|seis)\s+(?:de |pan)/;
const TRES_SABORES = /\b(?:tres|3|todos los|cada) sabor(?:es)?\b/;
const pesos = (n: number): string => `$${n.toLocaleString('es-AR')}`;

/** El texto con los precios de los pan dulces bien, o null si no había nada mal. */
export function corregirPreciosPanDulce(texto: string, products: Pick<Product, 'name' | 'price'>[]): string | null {
  if (!/\bpan(?:es)? dulces?\b/.test(plano(texto))) return null;
  const precio = (sabor: RegExp, t: string): number | undefined =>
    products.find((p) => esPanDulce(p) && sabor.test(plano(p.name)) && plano(p.name).includes(`1/${t} kg`))?.price;
  // Solo el precio de OTRO pan dulce puesto en este: cualquier otro número puede ser una cuenta.
  const deOtro = new Set(products.filter((p) => esPanDulce(p)).map((p) => p.price));
  const lineas = texto.split('\n');
  const saboresDe = (l: string): RegExp[] =>
    /\bbudin|\bbox\b|\bmini\b/.test(plano(l)) ? [] : SABORES.filter(([dicho]) => dicho.test(plano(l))).map(([, s]) => s);
  const nombrados = new Set(lineas.flatMap(saboresDe));
  let cambio = false;
  const nuevas = lineas.map((l, i) => {
    const tamanios = [...l.matchAll(TAMANIO_PRECIO)];
    if (!tamanios.length || /\bbudin|\bbox\b/.test(plano(l))) return l;
    // "$20.000 (1/4 kg) o $35.000 (1/2 kg)": el precio va antes del tamaño. Y si ya está aclarado, listo.
    if (/\$\s?\d[\d.]*\s*(?:\(|el de |por |x )?\s*1\/[24]/i.test(l) || /\(el de /.test(l)) return l;
    if (ES_CUENTA.test(plano(l))) return l;
    let sabores = saboresDe(l);
    // "Pan dulce Kinder:" y los tamaños en los renglones de abajo.
    for (let k = i - 1; !sabores.length && k >= 0; k--) {
      if (!lineas[k]!.trim()) break;
      if ([...lineas[k]!.matchAll(TAMANIO_PRECIO)].length && !saboresDe(lineas[k]!).length) continue;
      sabores = saboresDe(lineas[k]!);
      break;
    }
    if (sabores.length === 1) {
      return l.replace(TAMANIO_PRECIO, (m, t: string, medio: string, dijo: string) => {
        const bien = precio(sabores[0]!, t);
        const n = Number(dijo.replace(/\D/g, ''));
        if (!bien || n === bien || !deOtro.has(n)) return m;
        cambio = true;
        return `1/${t}${medio}${pesos(bien)}`;
      });
    }
    // Renglón que no nombra ningún sabor, para todos: si alguno sale distinto, se aclara al lado.
    if (saboresDe(l).length) return l;
    const alcance = TRES_SABORES.test(plano(texto)) ? SABORES.map(([, s]) => s) : [...nombrados];
    const distintos = alcance.filter((s) =>
      tamanios.some((m) => {
        const bien = precio(s, m[1]!);
        return bien !== undefined && bien !== Number(m[3]!.replace(/\D/g, '')) && !texto.includes(bien.toLocaleString('es-AR'));
      }),
    );
    if (alcance.length < 2 || distintos.length !== 1) return l;
    const s = distintos[0]!;
    const nombre = products.find((p) => esPanDulce(p) && s.test(plano(p.name)))!.name.replace(/^pan dulce (?:relleno )?(?:de )?/i, '').replace(/\s*1\/[24] kg$/i, '');
    const suyos = tamanios.map((m) => `1/${m[1]} kg ${pesos(precio(s, m[1]!)!)}`).join(' · ');
    cambio = true;
    const [, cuerpo, cierre] = l.trimEnd().match(/^(.*?)(:?)$/)!;
    return `${cuerpo} (el de ${nombre}: ${suyos})${cierre}`;
  });
  return cambio ? nuevas.join('\n') : null;
}
