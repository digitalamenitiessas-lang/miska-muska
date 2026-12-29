/**
 * Dónde está colgado el panel.
 *
 * Hasta el 19 de octubre de 2026 el panel vivía en la raíz de un dominio de
 * Vercel, así que `/logo.png` y `/sw.js` funcionaban. Ese día se cayó el plan y
 * pasó a la VPS, servido bajo `/miska-panel/` al lado del bot. Todo lo que
 * estaba escrito con la barra adelante apuntó de golpe a la raíz del dominio,
 * que es otro servicio: el logo dejaba de cargar y —lo caro— el service worker
 * no se registraba, o sea que se caían las notificaciones al celular.
 *
 * Vite reescribe las rutas del `index.html` cuando se buildea con `--base`,
 * pero NO las que están escritas adentro del JavaScript ni las del manifest:
 * esas son strings y nadie las toca. Para esas está esto.
 *
 * `BASE_URL` lo pone Vite y ya viene con la barra final: "/" en desarrollo,
 * "/miska-panel/" en la VPS.
 */
export function desdeLaBase(archivo: string): string {
  return `${import.meta.env.BASE_URL}${archivo.replace(/^\//, '')}`;
}

/**
 * true cuando se entró por el quick tunnel de Cloudflare: el link del local,
 * cuyo wifi no llega a la dirección directa del servidor.
 */
export const porTunel = location.hostname.endsWith('.trycloudflare.com');

/**
 * true también en la dirección fija del local (29/12), que pasa por Cloudflare. A
 * diferencia del quick tunnel no frena los mensajes en vivo, así que solo cambia
 * de dónde se piden las fotos.
 */
const porCloudflare = porTunel || location.hostname === 'miska.marcorossi.com.ar';

/**
 * La dirección para MOSTRAR una foto o un archivo.
 *
 * Se guardan con la dirección pública del servidor, que es la que bajan Meta y
 * Telegram. Desde el local esa no abre, así que ahí se pide el mismo archivo por
 * el link en el que ya están. Solo para `src` y `href`: lo que se guarda o se le
 * manda a una clienta tiene que seguir siendo la pública.
 */
export function verArchivo(url: string): string;
export function verArchivo(url: string | undefined): string | undefined;
export function verArchivo(url: string | undefined): string | undefined {
  if (!porCloudflare || !url) return url;
  const id = /\/media\/([\w-]+)$/.exec(url)?.[1];
  return id ? `/api/media/${id}` : url;
}
