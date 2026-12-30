/*
  PAGÓ HOY UN PEDIDO DE HACE DÍAS, Y ALGO YA NO HAY (30/12).

  A Fernando el bot le pasó el 21/12 un pedido de $68.000 para el 31. Mandó el
  comprobante el 30 a las 8: el pedido ya figuraba cancelado, el box y los
  alfajores estaban apagados, y el bot le contestó "tu pedido quedó encargado".
  A los cuarenta minutos el local tuvo que decirle que era un error del bot.

  El bot no puede decidir si igual se puede hacer —un box apagado a veces se arma
  para otro día—, así que no dice que sí ni que no: acusa recibo, avisa que lo
  confirma el local y la charla queda marcada con lo que falta.

  Las tortas y los desayunos apagados no cuentan: se producen para la fecha.
*/
import { localToday } from '../store/db.js';
import type { Order, Product } from '../types/domain.js';

const plano = (s: string): string =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

export interface PedidoViejo {
  numero: Order['number'];
  total: number;
  /** Lo del pedido que hoy está apagado. */
  faltan: string[];
}

/** El último pedido de la charla, si es de otro día, se canceló sin pagar y algo ya no está. */
export function pedidoViejoSinStock(
  pedidos: Order[],
  products: Product[],
  hoy = localToday(),
): PedidoViejo | null {
  const ultimo = [...pedidos].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!ultimo || ultimo.status !== 'cancelado' || ultimo.paid > 0) return null;
  if (localToday(new Date(ultimo.createdAt)) >= hoy) return null;
  if (ultimo.deliveryDate && ultimo.deliveryDate < hoy) return null;
  const porId = new Map(products.map((p) => [p.id, p]));
  const faltan = ultimo.items
    .map((i) => (i.productId ? porId.get(i.productId) : undefined))
    .filter((p): p is Product => !!p && !p.availableToday)
    .filter((p) => !/^(tortas|desayunos)$/.test(plano(p.category)))
    .map((p) => p.name);
  if (!faltan.length) return null;
  return { numero: ultimo.number, total: ultimo.total, faltan: [...new Set(faltan)] };
}

const CONFIRMA =
  /\b(quedo|queda|esta|ya esta)\b[^.!?\n]{0,30}\b(encargad|anotad|reservad|confirmad|tomad|cargad|agendad)[oa]s?\b|\b(ya )?(nos ponemos a|empezamos a|estamos) (armar|armando|preparar|preparando)\b|\bte esperamos\b|\b(lo|la|los|las) (retiras|podes retirar|podes pasar a retirar|pasas a (?:buscar|retirar))\b/;

/** ¿El mensaje le da el pedido por hecho? */
export function daElPedidoPorHecho(texto: string): boolean {
  return CONFIRMA.test(plano(texto));
}

export const RESPUESTA_PEDIDO_VIEJO =
  'Recibido, gracias! Como tu pedido es de hace unos días, ahora chequeo que esté todo y te ' +
  'confirmo en un ratito 🙏🏻';

export const motivoPedidoViejo = (v: PedidoViejo): string =>
  `[comprobante] Mandó el comprobante del pedido #${v.numero} ($${v.total.toLocaleString('es-AR')}), ` +
  `que es de otro día y figura cancelado. Hoy está apagado: ${v.faltan.join(', ')}. ` +
  'El bot NO se lo confirmó: decile si se puede hacer o qué le ofrecés, y cargá el pedido.';
