/*
  LOS DATOS DE PAGO SALEN EXACTOS O NO SALEN.

  Hay dos cuentas: la de pedidos y la de cursos, con alias y titular distintos.
  El modelo tiene las dos en el prompt y a veces las mezcla, o arma un alias
  que no existe juntando pedazos ("miskacursos"). Una transferencia a la cuenta
  equivocada es plata que el local no encuentra, y a un alias inventado es una
  transferencia que no sale.

  `datosDePagoMal` devuelve lo que está mal: el alias o el titular de la OTRA
  cuenta, y cualquier alias "miska…" que no sea uno de los reales.
  `corregirDatosDePago` los cambia por los de la cuenta correcta.
*/

export interface Cuenta {
  alias: string;
  titular: string;
}

const escapar = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** La marca y el usuario de Instagram no son alias, salvo que digan "cursos" o "pedidos". */
const ES_LA_MARCA = /^miska([._-]?muska)?([._-][a-z]+)?$/i;
const PARECE_CUENTA = /(curso|pedido|pago|transf)/i;

export function datosDePagoMal(
  texto: string,
  cuentas: { correcta: Cuenta; permitidas?: Cuenta[]; otras?: Cuenta[] },
): string[] {
  const { correcta, permitidas = [], otras = [] } = cuentas;
  const malos = new Set<string>();
  const bajo = texto.toLowerCase();

  for (const otra of otras) {
    if (otra.alias && bajo.includes(otra.alias.toLowerCase())) malos.add(otra.alias);
    if (
      otra.titular &&
      otra.titular.toLowerCase() !== correcta.titular.toLowerCase() &&
      bajo.includes(otra.titular.toLowerCase())
    ) {
      malos.add(otra.titular);
    }
  }

  const conocidos = new Set(
    [correcta, ...permitidas, ...otras].map((c) => c.alias?.toLowerCase()).filter(Boolean),
  );
  for (const m of texto.matchAll(/\bmiska[a-z0-9._-]*/gi)) {
    const token = m[0].replace(/[._-]+$/, '');
    const t = token.toLowerCase();
    if (conocidos.has(t)) continue;
    // La web (miskamuska.com.ar, cursos.miskamuska.com.ar) y el @ de Instagram no son alias.
    const antes = texto[(m.index ?? 0) - 1] ?? '';
    if (/[./@]/.test(antes) || /\.(com|ar|net)\b/.test(t)) continue;
    if (ES_LA_MARCA.test(t) && !PARECE_CUENTA.test(t)) continue;
    malos.add(token);
  }
  return [...malos];
}

export function corregirDatosDePago(
  texto: string,
  { correcta, malos }: { correcta: Cuenta; malos: string[] },
): string {
  let r = texto;
  // Los más largos primero: "miskamuskacursos" antes que un pedazo suyo.
  for (const malo of [...malos].sort((a, b) => b.length - a.length)) {
    const reemplazo = /\s/.test(malo) ? correcta.titular : correcta.alias;
    r = r.replace(new RegExp(escapar(malo), 'gi'), reemplazo);
  }
  return r;
}
