/*
  "QUE NO TENGA DULCE DE LECHE" (27/12/2026).

  Cami lo pidió así y el bot le ofreció muffin de chocolate (tiene el corazón de
  dulce de leche), mini tres leches, helado de dulce de leche y el Box Popurrí.
  El nombre corto no lo dice, por eso va la lista: sale del catálogo y de la
  ficha ("de qué está hecha cada una").

  Solo dulce de leche: es lo único que se sabe de cada producto. Una ALERGIA
  sigue por su lado, la contesta el local.
*/
const plano = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

interface Mensaje {
  direction: string;
  text: string | null;
}

const SIN_DDL =
  /\b(?:sin|no (?:\w+ ){0,3}?(?:tenga|tengan|lleve|lleven|traiga|traigan|gusta|gustan|como|come|quiero|quiere))\s+(?:nada (?:de |con )?)?(?:el |de )?(?:dulce de leche|ddl)\b/;

/** ¿Pidió algo sin dulce de leche en sus últimos mensajes? */
export const pidioSinDulceDeLeche = (charla: Mensaje[]): boolean =>
  charla
    .filter((m) => m.direction === 'in')
    .slice(-6)
    .some((m) => SIN_DDL.test(plano(m.text ?? '')));

/** Cómo se lo nombra → cómo se lo aclara. */
const LLEVAN: [RegExp, string][] = [
  [/\bmuffins?\b[^.\n]{0,60}\b(?:chocolate|vainilla)\b/, 'los muffins de chocolate y de vainilla'],
  [/\b(?:helado|pote)\b[^\n]{0,60}\bdulce de leche\b/, 'el helado de dulce de leche'],
  [/\b(?:tres|3) leches\b/, 'la Tres leches'],
  [/\bmaria luisa\b/, 'la María Luisa'],
  [/\bchaja\b/, 'la Chajá'],
  [/\btorta (?:de )?(?:franui|brownie)\b/, 'las tortas Franui y Brownie'],
  [/\bcuadrado de coco\b/, 'el cuadrado de coco'],
  [/\bconitos?\b/, 'el conito'],
  [/\bbox popurri\b/, 'el Box Popurrí'],
  [/\brequete feliz\b/, 'el Box Requete Feliz'],
  [/\bdesayuno miska muska\b/, 'el Desayuno Miska Muska'],
  [/\bfelices fiestas\b/, 'el Box Felices Fiestas'],
  [/\bdegustacion\b/, 'el Box Degustación'],
];
const YA_LO_ACLARA =
  /\b(?:llevan?|tienen?|traen?|incluyen?|con corazon de|rellen[oa]s? (?:de|con))\b[^.\n]{0,40}\bdulce de leche\b|\bno te\b|\bevita|\bmenos\b|\bsalvo\b|\bexcepto\b/;

/** Lo que el mensaje le ofrece a quien no quiere dulce de leche, y lo lleva. */
export function ofreceConDulceDeLeche(texto: string, charla: Mensaje[]): string[] {
  if (!pidioSinDulceDeLeche(charla)) return [];
  const dichos = new Set<string>();
  for (const linea of texto.split(/\n+|(?<=[.!?])\s+/)) {
    const l = plano(linea);
    if (YA_LO_ACLARA.test(l)) continue;
    for (const [re, nombre] of LLEVAN) if (re.test(l)) dichos.add(nombre);
  }
  return [...dichos];
}

/** Último recurso: sale el mensaje con la aclaración, que es verdad. */
export function aclararDulceDeLeche(texto: string, dichos: string[]): string {
  const lista = dichos.length > 1 ? `${dichos.slice(0, -1).join(', ')} y ${dichos.at(-1)}` : dichos[0]!;
  return `${texto.trimEnd()}\n\nOjo: ${lista} ${dichos.length > 1 || /^l[oa]s /.test(lista) ? 'llevan' : 'lleva'} dulce de leche, así que esos no.`;
}
