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

/**
 * Último recurso: "para el día que quieras" pasa a ser la fecha posible.
 *
 * Solo las que quedan: el 31/12 salió "para hoy o para el 29, 30 o 31", con dos
 * días que ya habían pasado, porque la lista estaba fija.
 */
export function corregirDiaPanDulce(texto: string, hoy: string): string {
  const quedan = DIAS_PAN_DULCE.filter((d) => d > hoy).map((d) => Number(d.slice(8)));
  const dias = quedan.length > 1 ? `${quedan.slice(0, -1).join(', ')} o ${quedan.at(-1)}` : String(quedan[0] ?? '');
  const OTRO =
    '(?:para |en )?(?:cualquier (?:otro )?d[ií]a|otro d[ií]a|otra fecha|el d[ií]a que (?:lo |los )?(?:necesites|quieras|prefieras|te quede bien)|la fecha que (?:lo |los )?(?:necesites|quieras|prefieras))(?: que (?:lo |los )?(?:necesites|quieras|prefieras))?';
  if (!quedan.length) {
    return texto
      .replace(new RegExp(`\\b((?:para )?hoy(?: mismo)?),? (?:o|y)(?: tambi[eé]n)? ${OTRO}`, 'i'), '$1')
      .replace(new RegExp(`\\b${OTRO}`, 'i'), 'para hoy');
  }
  return texto.replace(new RegExp(`\\b${OTRO}`, 'i'), `para el ${dias} de diciembre`);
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
  EL 29 YA LLEGÓ (monitor, 29/12). El mismo martes seguía diciendo "a partir del
  martes 29 tendremos pan dulce", a otra le dijo "a partir de mañana", y a
  Agostina "podés retirarlo hoy" con todos apagados. Desde el 29 lo que vale es
  el catálogo: lo prendido se retira hoy y lo demás se encarga para los días que
  quedan. Lo mismo leen el catálogo del modelo, la herramienta y la guarda.
*/
type DelDia = Pick<Product, 'name' | 'availableToday'>;
const saborDe = (p: DelDia): string =>
  p.name.trim().replace(/^pan dulce (?:relleno )?(?:de )?/i, '').replace(/\s*1\/[24]\s*kg$/i, '').trim();

/** Cómo se dice que un pan dulce hoy no está. */
export function sinPanDulceHoy(hoy: string): string {
  if (hoy < PRIMER_DIA) {
    return `"A partir del martes 29 tendremos pan dulce. ${PREGUNTA_DIA_PAN_DULCE}". Se toma SOLO para el 29, el 30 (retira de 14 a 21 hs) o el 31 (de 11 a 16 hs). Si dijo que es para año nuevo: el 30`;
  }
  const dias = diasDeRetiroPanDulce(hoy);
  return dias
    ? `"Hoy no nos queda, pero lo podés encargar para ${dias}". Para ninguna otra fecha` +
        (hoy === PRIMER_DIA ? '. Si dijo que es para año nuevo: el 30' : '')
    : '"Ya no nos queda". No se encarga para ninguna otra fecha';
}

/** El estado del día en una línea, para la nota al modelo. */
export function estadoPanDulce(products: DelDia[], hoy: string): string {
  const pan = products.filter((p) => esPanDulce(p));
  const lista = (hay: boolean): string => pan.filter((p) => p.availableToday === hay).map((p) => p.name).join(', ');
  const dias = diasDeRetiroPanDulce(hoy);
  return (
    `De pan dulce HAY: ${lista(true) || 'ninguno'}. AGOTADOS, ni para hoy ni para encargar: ${lista(false) || 'ninguno'}. ` +
    (dias ? `Los que hay también se pueden encargar para ${dias}, y para ninguna otra fecha.` : 'No se encargan para otra fecha.')
  );
}

const PAN = /\bpan(?:es)? dulces?\b/;
const VIEJO_29 = /\b(?:a partir|desde)\s+(?:del?|el)\s+(?:el\s+)?(?:martes\s+)?(?:29|martes)\b/;
const DESDE_MANANA = /\b(?:a partir de|desde|recien)\s+manana\b/;
const HOY_SI = /\b(?:retir\w*|llev\w*|pas(?:ar|as|a)\b|busc\w*|tenemos|hay|quedan?|disponibles?)\b/;
/** "El budín relleno de dulce de leche" no es un sabor de pan dulce. */
const BUDIN = /\bbudin(?:es)?(?: rellenos?)?(?: de)? (?:dulce de leche|nutella(?: y ferrero)?|ferrero)/g;
const HOY_NO = /\bno\b|\bagot|\bya no\b/;
const conBarraN = (t: string): string[] => t.split(/(\n+|(?<=[.!?])\s+)/);

/** Las oraciones que dicen mal qué pan dulce hay hoy o desde cuándo. Se numeran como las parte `conBarraN`. */
function panDulceMal(texto: string, products: DelDia[], hoy: string): number[] {
  if (hoy < PRIMER_DIA || hoy > HASTA || !PAN.test(plano(texto))) return [];
  const pan = products.filter((p) => esPanDulce(p));
  if (!pan.length) return [];
  const hayHoy = (s: RegExp): boolean => pan.some((p) => p.availableToday && s.test(plano(p.name)));
  const nombrados = (t: string): RegExp[] => SABORES.filter(([d]) => d.test(plano(t).replace(BUDIN, ''))).map(([, s]) => s);
  const salen: number[] = [];
  let enTema = false;
  let ultimos: RegExp[] = [];
  conBarraN(texto).forEach((cruda, k) => {
    if (k % 2) return;
    const o = plano(cruda).replace(/\bmini pan(?:es)? dulces?\b/g, 'mini');
    if (PAN.test(o)) enTema = true;
    // Un box o una torta cambian de tema: también se retiran hoy.
    else if (/\b(?:box|torta|budin(?:es)?|desayuno)\b/.test(o)) enTema = false;
    if (!enTema) return;
    const suyos = nombrados(cruda);
    ultimos = [...new Set([...ultimos, ...suyos])];
    if (VIEJO_29.test(o) || (hoy > PRIMER_DIA && /\b(?:martes|el) 29\b/.test(o))) return void salen.push(k);
    if (DESDE_MANANA.test(o) && pan.some((p) => p.availableToday)) return void salen.push(k);
    // "Los otros (Nutella y Kinder) hoy no nos quedan", con el de Nutella prendido.
    const niega = cruda.split(/\bpero\b|;|—/i).some((parte) => {
      const t = plano(parte);
      const no = t.search(/\bno\s+(?:nos\s+|me\s+)?(?:quedan?|hay|tenemos)\b/);
      return (
        no >= 0 && /\bhoy\b/.test(t) && !/1\/[24]|\bcuarto\b|\bmedio\b/.test(t) &&
        !/\b(?:tenemos|hay|quedan?)\b/.test(t.slice(0, no)) && (nombrados(parte).length
          ? nombrados(parte).some(hayHoy)
          : PAN.test(t) && !/\bbudin/.test(t) && pan.some((p) => p.availableToday))
      );
    });
    if (niega) return void salen.push(k);
    if (!/\bhoy\b/.test(o) || HOY_NO.test(o) || !HOY_SI.test(o) || /\?\s*$/.test(o)) return;
    const mira = suyos.length ? suyos : ultimos;
    const mal = mira.length ? mira.some((s) => !hayHoy(s)) : !pan.some((p) => p.availableToday);
    if (mal) salen.push(k);
  });
  return salen;
}

/** La oración que dice mal qué pan dulce hay hoy, o null. */
export function panDulceDeHoyMal(texto: string, products: DelDia[], hoy: string): string | null {
  const [k] = panDulceMal(texto, products, hoy);
  return k === undefined ? null : conBarraN(texto)[k]!.trim();
}

/** Último recurso: la primera de esas oraciones dice lo que hay, y las otras se van. */
export function corregirPanDulceDeHoy(texto: string, products: DelDia[], hoy: string): string {
  const mal = panDulceMal(texto, products, hoy);
  if (!mal.length) return texto;
  const hay = [...new Set(products.filter((p) => esPanDulce(p) && p.availableToday).map(saborDe))];
  const dias = diasDeRetiroPanDulce(hoy);
  const verdad =
    (hay.length ? `De pan dulce, para hoy tenemos ${hay.map((x) => `el de ${x}`).join(', ')}.` : 'Ya no nos queda pan dulce.') +
    (dias && hay.length ? ` Lo podés encargar para ${dias}.` : '');
  return conBarraN(texto)
    .map((o, k) => (k === mal[0] ? verdad : mal.includes(k) ? '' : o))
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/*
  "PARA ESE DÍA, EL 30 O EL 31, O PARA CUALQUIER OTRA FECHA QUE NECESITES" (29/12,
  Pablo). `panDulceCualquierDia` no lo veía porque los tres días están dichos.
*/
const O_CUALQUIER_OTRA =
  /\s*,?\s*(?:(?:o|y)\s+)?(?:tambi[eé]n\s+)?(?:para\s+)?cualquier\s+otr[ao]\s+(?:fecha|d[ií]a)(?:\s+que\s+(?:lo\s+|los\s+)?(?:necesites|quieras|prefieras))?/i;

/** El texto sin esa parte, o null si no la dice de los pan dulces. */
export function sacarCualquierOtraFecha(texto: string, hoy: string): string | null {
  if (hoy > HASTA) return null;
  let cambio = false;
  const nuevo = conBarraN(texto)
    .map((o) => {
      const t = plano(o);
      if (!PAN.test(t) || !DICE_CUANDO.test(t.replace(/\$\s?[\d.]+/g, '')) || !O_CUALQUIER_OTRA.test(o)) return o;
      cambio = true;
      return o.replace(O_CUALQUIER_OTRA, '');
    })
    .join('');
  return cambio ? nuevo : null;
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

/** Dónde se nombra el sabor en el renglón; 0 si viene de un título de arriba. */
const desdeElSabor = (l: string, sabor: RegExp): number => {
  const dicho = SABORES.find(([d, s]) => s === sabor || d === sabor)?.[0];
  // Letra por letra, para que las posiciones coincidan con las del texto original.
  const t = [...l].map((c) => plano(c).padEnd(c.length, ' ').slice(0, c.length)).join('');
  return Math.max(0, dicho ? t.search(dicho) : 0);
};

/** El texto con los precios de los pan dulces bien, o null si no había nada mal. */
export function corregirPreciosPanDulce(
  texto: string,
  products: (Pick<Product, 'name' | 'price'> & { availableToday?: boolean })[],
): string | null {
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
      // "El de 1/4 kg ($20.000) o el de dulce de leche en…": lo que va antes del sabor es de otro.
      // El 30/12 esto le bajó el de Nutella a $18.000.
      const desde = desdeElSabor(l, sabores[0]!);
      return l.replace(TAMANIO_PRECIO, (m, t: string, medio: string, dijo: string, pos: number) => {
        if (pos < desde) return m;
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
    // Apagado es agotado (Sofi, 30/12): esta aclaración le ofreció a Kary el de 1/2 kg, que no había.
    const sinStock = (t: string): boolean =>
      products.some(
        (p) => esPanDulce(p) && s.test(plano(p.name)) && plano(p.name).includes(`1/${t} kg`) && p.availableToday === false,
      );
    const suyos = tamanios
      .map((m) => `1/${m[1]} kg ${sinStock(m[1]!) ? 'agotado' : pesos(precio(s, m[1]!)!)}`)
      .join(' · ');
    cambio = true;
    const [, cuerpo, cierre] = l.trimEnd().match(/^(.*?)(:?)$/)!;
    return `${cuerpo} (el de ${nombre}: ${suyos})${cierre}`;
  });
  return cambio ? nuevas.join('\n') : null;
}

/*
  "ÚNICAMENTE PAN DE 1/4 KINDER NO HAY" (Sofi, 30/12). Apagado en el panel es
  agotado. El sabor sí está en el otro tamaño, así que en una lista de precios se
  marca solo ese renglón; si lo ofrece en una frase, lo frena `agotadosQueNombra`.
*/
const saborYTamanio = (p: Pick<Product, 'name'>): { sabor: RegExp; t: string } | null => {
  const n = plano(p.name);
  const sabor = SABORES.find(([, s]) => s.test(n))?.[0];
  const t = n.match(/1\/([24])/)?.[1];
  return esPanDulce(p) && sabor && t ? { sabor, t } : null;
};

/** ¿El texto (ya sin tildes) nombra ESTE pan dulce, con su tamaño? */
export function nombraPanDulce(p: Pick<Product, 'name'>): ((t: string) => boolean) | null {
  const suyo = saborYTamanio(p);
  if (!suyo) return null;
  const tam = suyo.t === '4' ? '(?:1\\/4|cuarto)' : '(?:1\\/2|medio)';
  const re = new RegExp(`(?:${suyo.sabor.source})(?:(?!1\\/[24]|cuarto|medio)[^\\n$]){0,30}${tam}`);
  return (t) => re.test(t.replace(BUDIN, ''));
}

const PRECIO = /\$\s?\d[\d.]*/;
/** La lista con el tamaño agotado marcado, o null si no hay nada que tocar. */
export function marcarPanDulceAgotado(texto: string, products: Product[]): string | null {
  const agotados = products.filter((p) => !p.availableToday).map(saborYTamanio).filter((x) => x !== null);
  if (!agotados.length || !PAN.test(plano(texto).replace(/\bmini pan(?:es)? dulces?\b/g, ''))) return null;
  let cambio = false;
  let sabor: RegExp | null = null;
  let tamanio: string | null = null;
  const lineas = texto.split('\n').map((l) => {
    const t = plano(l);
    if (!t.trim()) return l;
    if (/\bbudin|\bbox\b|\bmini\b/.test(t)) {
      sabor = tamanio = null;
      return l;
    }
    const suyos = SABORES.filter(([d]) => d.test(t)).map(([d]) => d);
    const tams = [...t.matchAll(/1\/([24])/g)].map((m) => m[1]!);
    // Títulos: "Pan dulce Kinder:" arriba de los tamaños, o "1/4 kg:" arriba de los sabores.
    if (suyos.length) sabor = suyos.length === 1 && !PRECIO.test(l) ? suyos[0]! : null;
    if (tams.length) tamanio = tams.length === 1 && !suyos.length && !PRECIO.test(l) ? tams[0]! : null;
    const de = suyos.length === 1 ? suyos[0]! : suyos.length ? null : sabor;
    const a = de && agotados.filter((x) => x.sabor === de);
    if (!a || !a.length) return l;
    const desde = suyos.length ? desdeElSabor(l, de!) : 0;
    const antes = l.slice(0, desde);
    let nueva = l.slice(desde);
    for (const { t: n } of a) {
      if (tams.includes(n)) {
        nueva = nueva.replace(
          new RegExp(`(1\\/${n}(?:\\s*kg)?)\\s*[:—–-]?\\s*(?:\\$\\s?\\d[\\d.]*(?:\\s*\\([^)\\n]*\\))?|\\([^)\\n]*(?:no hay|no nos queda|encarg)[^)\\n]*\\))`, 'i'),
          '$1 agotado',
        );
      } else if (!tams.length && tamanio === n) {
        nueva = nueva.replace(PRECIO, 'agotado');
      }
    }
    nueva = antes + nueva;
    if (nueva !== l) cambio = true;
    return nueva;
  });
  return cambio ? lineas.join('\n') : null;
}
