/** Cliente HTTP del panel + tipos espejo del servidor. */

export type ChannelId = 'telegram' | 'whatsapp';
export type ConversationMode = 'bot' | 'human' | 'muted';
export type OrderStatus =
  | 'borrador'
  | 'confirmado'
  | 'en-preparacion'
  | 'listo'
  | 'entregado'
  | 'cancelado';

export interface Contact {
  id: string;
  channel: ChannelId;
  externalId: string;
  displayName: string | null;
  username: string | null;
  phone: string | null;
  fullName: string | null;
  dni: string | null;
  notes: string | null;
  isReturning: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
}

/** Modificacion de producto que tiene que contestar una persona del local. */
export interface PendingReview {
  id: string;
  producto: string;
  pedido: string;
  textoCliente: string | null;
  abiertoEn: string;
  /** null = todavia esperando respuesta del equipo. */
  resueltoEn: string | null;
  respuesta: string | null;
}

export interface Conversation {
  id: string;
  channel: ChannelId;
  externalId: string;
  contactId: string;
  mode: ConversationMode;
  lastIntent: string | null;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
  needsAttention: boolean;
  attentionReason: string | null;
  pinned: boolean;
  pendingReview: PendingReview | null;
  createdAt: string;
  updatedAt: string;
  contact?: Contact | null;
}

/**
 * Cuándo pasó algo de verdad en una charla, en milisegundos.
 *
 * Gemelo del `GREATEST(COALESCE(...))` con el que el servidor ordena la
 * bandeja, y vive acá —al lado del tipo— para que las dos puntas usen el mismo
 * criterio. `updatedAt` no sirve: lo bumpean cosas que no son un mensaje
 * (marcar como leída, tomar la charla, cerrar una consulta), y por eso una
 * charla vieja saltaba al tope apenas alguien la abría, y la hora de la lista
 * decía "hace 1 min" de una conversación donde nadie había escrito.
 */
export function ultimaActividad(c: Conversation): number {
  const t = (v: string | null | undefined) => (v ? Date.parse(v) : Number.NaN);
  const candidatos = [t(c.lastInboundAt), t(c.lastOutboundAt), t(c.createdAt)].filter((n) =>
    Number.isFinite(n),
  );
  return candidatos.length ? Math.max(...candidatos) : 0;
}

export interface Message {
  id: string;
  conversationId: string;
  channel: ChannelId;
  channelMessageId: string | null;
  direction: 'in' | 'out';
  author: 'bot' | 'human' | 'system';
  contentKind: string;
  text: string;
  /** Contenido canónico completo. Para las imágenes trae la url. */
  payload?: unknown;
  intent: string | null;
  handler: string | null;
  latencyMs: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  /** Costo real del turno en dólares, según OpenRouter. */
  costUsd: number | null;
  /** Modelo que respondió (OpenRouter puede rutear a un respaldo). */
  model: string | null;
  error: string | null;
  createdAt: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  availableToday: boolean;
  limitedEdition: boolean;
  pickupOnly: boolean;
  notes: string | null;
  /** Foto del producto, como URL pública HTTPS. El bot la manda como imagen. */
  imageUrl: string | null;
  sortOrder: number;
  /** Cuando se toco por ultima vez. Sirve para saber si la carta quedo vieja. */
  updatedAt: string;
}

export interface OrderItem {
  productId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  /** Modificacion pedida sobre este item. La decide una persona. */
  observation?: string;
  /** Quién autorizó esa modificación y con qué palabras, copiado al cerrar. */
  authorization?: { pedido: string; respuesta: string; en: string };
}

export interface Order {
  id: string;
  number: number;
  conversationId: string | null;
  contactId: string | null;
  customerName: string;
  customerDni: string | null;
  customerPhone: string | null;
  items: OrderItem[];
  total: number;
  paid: number;
  /** Cuándo entró el primer peso. Null si todavía no se cobró nada. */
  paidAt: string | null;
  status: OrderStatus;
  /** Cuándo se cargó en la facturación. Va aparte del estado: son dos ejes. */
  billedAt: string | null;
  deliveryMode: 'retira-local' | 'uber-cliente' | 'cadete-miska';
  deliveryDate: string | null;
  deliveryTime: string | null;
  address: string | null;
  recipientName: string | null;
  dedication: string | null;
  notes: string | null;
  campaignId: string | null;
  campaignSkuId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Course {
  id: string;
  name: string;
  description: string | null;
  price: number;
  location: string | null;
  modality: 'presencial' | 'online';
  imageUrl: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CourseSession {
  id: string;
  courseId: string;
  /** Como lo dice el equipo: "viernes 11/9, 17 hs". */
  label: string;
  capacity: number;
  sortOrder: number;
  /** Inscriptos que no cancelaron. Lo calcula el servidor. */
  taken?: number;
}

export type SignupStatus = 'pendiente' | 'inscripto' | 'cancelado';

/** Una fila de la planilla de inscriptos. */
export interface CourseSignup {
  id: string;
  courseId: string;
  sessionId: string | null;
  contactId: string | null;
  conversationId: string | null;
  fullName: string;
  contactInfo: string | null;
  total: number;
  paid: number;
  status: SignupStatus;
  notes: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CursoConTurnos {
  course: Course;
  sessions: CourseSession[];
}

export interface CampaignSku {
  id: string;
  campaignId: string;
  name: string;
  price: number;
  stockTotal: number;
  stockUsed: number;
  sortOrder: number;
}

export interface Campaign {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  active: boolean;
  pitch: string | null;
  skus: CampaignSku[];
}

export interface QuickReply {
  key: string;
  label: string;
  body: string;
  triggers: string[];
  autoSend: boolean;
  usageCount: number;
  preview?: string;
}

/** Lo que se ve en el cajón de respuestas del chat, cuando una persona toma la charla. */
export interface CajonDeRespuestas {
  textos: Array<{ key: string; label: string; preview: string }>;
  fotos: Array<{ id: string; label: string; url: string; grupo: string }>;
}

export interface Settings {
  botEnabled: boolean;
  activeChannels: ChannelId[];
  model: string;
  effort: string;
  escalateAfterErrors: number;
  typingMsPerChar: number;
  maxTypingMs: number;
  /** Espera, en ms, a que el cliente termine de escribir. */
  esperaMs: number;
  /** Franja en la que el bot puede tomar pedidos, HH:MM. */
  pedidosDesde: string;
  pedidosHasta: string;
  /** Horario tal cual lo cuenta el bot. Texto libre: el real es partido y cambia los domingos. */
  scheduleText: string;
  openHour: number;
  closeHour: number;
  address: string;
  transferAlias: string;
  transferHolder: string;
  /** La cuenta de los cursos, que no es la de los pedidos. */
  transferAliasCursos: string;
  transferHolderCursos: string;
  webUrl: string;
  coursesUrl: string;
  breakfastsUrl: string;
  /** La carta de pastelería como imagen, que el bot manda cuando la piden. */
  cartaUrl: string;
  /** Cuándo se subió, para avisar si quedó vieja frente a los precios. */
  cartaSubidaEn: string;
  /** La carta de cafetería, que es otra imagen. Sin precios: los dan en el local. */
  cartaCafeteriaUrl: string;
  /** Texto libre con lo que el local sabe y ninguna tabla guarda. Va al prompt. */
  conocimiento: string;
  /**
   * Desde cuándo cuenta el consumo que todavía no se cobró, en ISO 8601.
   *
   * El contador de Métricas suma todo lo consumido desde esta fecha, así que
   * es la del último cobro y hay que moverla cada vez que se factura. Si pasa
   * un mes sin cobrar, lo anterior se sigue sumando. Vacío = el mes corriente.
   */
  cobroDesde: string;
  /**
   * Hasta cuándo cuenta, cuando el período ya está cerrado para siempre.
   *
   * Vacío —lo normal— es que el contador sigue corriendo. Con fecha queda
   * congelado ahí: existe desde que la API key de OpenRouter la administra el
   * local y lo que consume el bot dejó de ser deuda nuestra. Es distinto de
   * mover `cobroDesde`, que arranca un período nuevo y borra lo que se debía.
   */
  cobroHasta: string;
}

export interface ChannelHealth {
  channel: ChannelId;
  configured: boolean;
  ok: boolean;
  detail?: string;
}

export interface MetricPoint {
  day: string;
  inbound: number;
  outbound: number;
  conversations: number;
  handoffs: number;
  orders: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Turnos del modelo, incluidos los que no mandaron nada. 0 si ese dia no se media. */
  turnos?: number;
}

export interface ResumenPedidos {
  cobradoHoy: number;
  cobradosHoy: number;
  porCobrar: number;
  sinComprobante: number;
  sinPrecio: number;
  paraHoy: number;
  masAdelante: number;
}

export interface Metrics {
  summary: {
    conversations: number;
    humanMode: number;
    needsAttention: number;
    inbound: number;
    outbound: number;
    orders: number;
    draftOrders: number;
    avgLatencyMs: number;
    costUsd: number;
    errors: number;
  };
  daily: MetricPoint[];
  intents: Array<{ intent: string; count: number }>;
  quickReplies: Array<{ key: string; label: string; usageCount: number }>;
}

/** Gasto acumulado del modelo, en dólares. */
export interface Gasto {
  hoy: number;
  mes: number;
  historico: number;
}

/**
 * Lo que hay para cobrar del período que todavía no se facturó.
 *
 * No es lo mismo que `Gasto.mes`, y por dos motivos: mira desde el corte que
 * haya en Ajustes —no desde el 1°— y sale de los turnos del modelo, que
 * incluyen los que el bot decidió no contestar y también se pagan.
 */
/**
 * Lo que Meta lleva cobrado por los mensajes de WhatsApp este mes.
 *
 * Otra moneda y otro proveedor que `Facturacion`: aquella son los dólares
 * del modelo, esta son los pesos de WhatsApp. `costo` viene en null cuando
 * todavía no se pudo consultar.
 */
export interface CostoWhatsapp {
  costo: {
    mensajes: number;
    /** Lo cobrado en el mes, EN PESOS. Meta factura esta cuenta en ARS. */
    costo: number;
    /** De esos mensajes, los que Meta cobró en cero. */
    sinCargo: number;
    /** El desglose por tipo de precio de Meta, de mayor a menor. */
    porTipo: Array<{ tipo: string; mensajes: number; costo: number }>;
    moneda: string;
    /** El mes contado, como "2026-10". Sin hora, a propósito. */
    mes: string;
    consultadoEn: string;
    /** Lo que saldría el mes entero a este ritmo, o null si no se puede saber. */
    proyeccion: number | null;
  } | null;
}

export interface Facturacion {
  /** ISO del arranque del período. */
  desde: string;
  /** ISO del cierre, cuando el período está congelado. Vacío si sigue corriendo. */
  hasta: string;
  /**
   * true si el contador está detenido: lo consumido después de `hasta` no se
   * cobra. Desde que la key de OpenRouter la paga el local, lo que gasta el
   * bot ya no es deuda, pero lo de antes tiene que quedar quieto y visible.
   */
  congelado: boolean;
  costoUsd: number;
  turnos: number;
  /** true si no hay ningún cobro registrado y por eso cuenta el mes corriente. */
  arrancoElMes: boolean;
}

/**
 * El crédito que le queda a la cuenta de OpenRouter, en dólares.
 *
 * `null` desde la API cuando no se puede saber —sin key, OpenRouter caído, la
 * consulta demorada—. NULL NO ES CERO: el panel no dibuja nada en ese caso,
 * porque "quedan $0" por una consulta fallida manda a cargar plata que ya está
 * cargada, y acostumbra a ignorar el cartel.
 */
export interface CreditoOpenRouter {
  cargado: number;
  usado: number;
  restante: number;
}

export interface ConversationDetail {
  conversation: Conversation;
  contact: Contact | null;
  messages: Message[];
  orders: Order[];
  suggestions: QuickReply[];
}

// ---------------------------------------------------------------------------

/**
 * Base de la API.
 *
 * En desarrollo queda vacía y el proxy de Vite manda `/api` al servidor local.
 * Si el panel se publica en un dominio distinto al del bot hay que definir
 * `VITE_API_URL` (ej. https://bot.miskamuska.com.ar) al hacer el build. Se deja
 * sin barra final para poder concatenar rutas que ya empiezan con `/`.
 *
 * VACÍA TAMBIÉN ES UNA RESPUESTA VÁLIDA, y esa es la corrección del 19 de
 * octubre de 2026. Desde que el panel se sirve en la VPS al lado del bot, el
 * mismo origen atiende las dos cosas y la base correcta es justamente ninguna:
 * `/api/...` relativo. Antes, con la base vacía el panel mostraba el cartel de
 * "falta configurar" y no dejaba entrar, porque el único caso contemplado era
 * el de Vercel —otro dominio— donde vacío sí quería decir mal configurado.
 *
 * Para distinguir "no lo configuraron" de "es a propósito" alcanza con mirar si
 * la variable se pasó: se construye con `VITE_API_URL=/` cuando el bot está en
 * el mismo origen. La barra sola se limpia y queda vacía igual, pero el hecho
 * de que la variable exista es la señal de que alguien lo decidió.
 */
const API_URL_CRUDA = import.meta.env.VITE_API_URL;
export const API_BASE = (API_URL_CRUDA ?? '').replace(/\/$/, '');

const url = (path: string): string => `${API_BASE}${path}`;

/**
 * true cuando el panel está publicado pero no sabe a qué servidor hablarle.
 *
 * Son dos condiciones y ninguna sobra: que no se haya pasado la variable —con
 * `/` basta para decir "mismo origen"— y que no estemos en desarrollo, donde el
 * proxy de Vite resuelve `/api` sin que haga falta configurar nada.
 */
export const apiBaseFaltante =
  !API_URL_CRUDA && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

const AYUDA_API_BASE =
  'El panel no sabe a qué servidor hablarle: se construyó sin VITE_API_URL, ' +
  'así que está pidiéndose la API a sí mismo y recibe su propio HTML.\n\n' +
  'Si el bot vive en el MISMO dominio que el panel, se construye con ' +
  'VITE_API_URL=/ y habla por rutas relativas.\n' +
  'Si vive en otro, VITE_API_URL = https://tu-bot.dominio.com\n\n' +
  'En los dos casos hay que VOLVER A PUBLICAR: Vite incrusta las variables al ' +
  'construir, no las lee en tiempo de ejecución.';

/** Token opcional del panel; se guarda en localStorage. */
export function getToken(): string {
  return localStorage.getItem('miska.token') ?? '';
}

export function setToken(token: string): void {
  if (token) localStorage.setItem('miska.token', token);
  else localStorage.removeItem('miska.token');
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Si no sabemos a dónde apuntar, no tiene sentido pedir nada: la petición
  // caería en el propio hosting del panel y volvería su index.html.
  if (apiBaseFaltante) throw new Error(AYUDA_API_BASE);

  const token = getToken();
  const res = await fetch(url(path), {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`${res.status} ${res.statusText}${detail ? ` — ${detail}` : ''}`);
  }
  if (res.status === 204) return undefined as T;

  // Si vuelve HTML donde esperábamos JSON, la petición no llegó al bot: la
  // atendió el hosting del panel y devolvió su index.html. El error nativo sería
  // "Unexpected token '<'", que no le dice nada a nadie.
  const tipo = res.headers.get('content-type') ?? '';
  if (!tipo.includes('json')) {
    throw new Error(apiBaseFaltante ? AYUDA_API_BASE : `Respuesta no-JSON desde ${url(path)} (${tipo || 'sin content-type'}).`);
  }

  return (await res.json()) as T;
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
const patch = <T>(path: string, body: unknown) =>
  request<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
const del = <T>(path: string) => request<T>(path, { method: 'DELETE' });

export const api = {
  conversations: (params: Record<string, string> = {}) =>
    get<Conversation[]>(`/api/conversations?${new URLSearchParams(params)}`),
  /** Los contadores de la barra, contra la base entera y no contra lo cargado. */
  resumenDeCharlas: () =>
    get<{ atencion: number; sinLeer: number; consultas: number; humano: number }>(
      '/api/conversations/resumen',
    ),
  conversation: (id: string) => get<ConversationDetail>(`/api/conversations/${id}`),
  markRead: (id: string) => post<{ ok: true }>(`/api/conversations/${id}/read`),
  setMode: (id: string, mode: ConversationMode) =>
    post<{ ok: true }>(`/api/conversations/${id}/mode`, { mode }),
  setPinned: (id: string, pinned: boolean) =>
    post<{ ok: true }>(`/api/conversations/${id}/pinned`, { pinned }),
  setAttention: (id: string, needsAttention: boolean, reason?: string) =>
    post<{ ok: true }>(`/api/conversations/${id}/attention`, { needsAttention, reason }),
  answerReview: (id: string, respuesta: string, devolverAlBot = true) =>
    post<{ ok: true; conversation: Conversation }>(`/api/conversations/${id}/review`, {
      respuesta,
      devolverAlBot,
    }),
  clearReview: (id: string) => del<{ ok: true }>(`/api/conversations/${id}/review`),

  sendMessage: (id: string, text: string) =>
    post<{ ok: true }>(`/api/conversations/${id}/messages`, { text }),
  sendQuickReply: (id: string, quickReplyKey: string) =>
    post<{ ok: true }>(`/api/conversations/${id}/messages`, { quickReplyKey }),
  sendPhoto: (id: string, imageUrl: string, text?: string) =>
    post<{ ok: true }>(`/api/conversations/${id}/messages`, { imageUrl, text }),
  updateContact: (id: string, patchBody: Partial<Contact>) =>
    patch<{ ok: true; contact: Contact }>(`/api/contacts/${id}`, patchBody),

  products: () => get<Product[]>('/api/products'),
  updateProduct: (id: string, body: Partial<Product>) => patch<Product>(`/api/products/${id}`, body),
  createProduct: (body: Partial<Product>) => post<Product>('/api/products', body),
  deleteProduct: (id: string) => del<{ ok: true }>(`/api/products/${id}`),
  bulkAvailability: (ids: string[], available: boolean) =>
    post<{ ok: true }>('/api/products/availability', { ids, available }),

  orders: (params: Record<string, string> = {}) =>
    get<Order[]>(`/api/orders?${new URLSearchParams(params)}`),
  /**
   * Los números de las tarjetas. Van aparte de la lista a propósito: la lista se
   * filtra por día y las tarjetas no tienen que moverse por eso. Ver el porqué
   * en `orders.resumen()` del servidor.
   */
  resumenPedidos: () => get<ResumenPedidos>('/api/orders/resumen'),
  updateOrder: (id: string, body: Partial<Order>) => patch<Order>(`/api/orders/${id}`, body),
  /**
   * Cargar un pedido a mano, desde la charla.
   *
   * La ruta existía en el servidor desde el principio y el panel no la llamaba
   * nunca: se podía editar un pedido que ya existía, pero no crear uno. Por eso
   * las ventas que cerraba una persona en el chat no entraban a ningún lado.
   */
  crearPedido: (body: Partial<Order>) => post<Order>('/api/orders', body),

  campaigns: () => get<Campaign[]>('/api/campaigns'),
  /**
   * Crear una campaña. Igual que con los pedidos, la ruta estaba y el panel no
   * la llamaba: el 23 de octubre el local cargó todo el Box Halloween y no
   * encontró dónde crear la campaña, porque no había dónde.
   */
  crearCampania: (body: Pick<Campaign, 'name' | 'startsOn' | 'endsOn' | 'pitch' | 'active'>) =>
    post<Campaign>('/api/campaigns', body),
  setCampaignActive: (id: string, active: boolean) =>
    post<{ ok: true }>(`/api/campaigns/${id}/active`, { active }),
  updateCampaign: (
    id: string,
    body: Pick<Campaign, 'name' | 'startsOn' | 'endsOn' | 'pitch'>,
  ) => patch<Campaign>(`/api/campaigns/${id}`, body),
  upsertSku: (campaignId: string, body: Partial<CampaignSku>) =>
    post<CampaignSku>(`/api/campaigns/${campaignId}/skus`, body),
  deleteSku: (campaignId: string, skuId: string) =>
    del<{ ok: true }>(`/api/campaigns/${campaignId}/skus/${skuId}`),

  /**
   * Sube una foto y devuelve su dirección pública, para guardarla en el producto.
   * Va como cuerpo binario con el content-type del archivo: un archivo por
   * request, así que el sobre de multipart no aportaría nada.
   */
  uploadMedia: (file: File) =>
    request<{ id: string; url: string; advertencia?: string }>('/api/media', {
      method: 'POST',
      body: file,
      headers: {
        'content-type': file.type,
        // encodeURIComponent porque un encabezado HTTP no admite acentos.
        'x-filename': encodeURIComponent(file.name),
      },
    }),

  courses: () => get<CursoConTurnos[]>('/api/courses'),
  createCourse: (body: Partial<Course>) => post<Course>('/api/courses', body),
  updateCourse: (id: string, body: Partial<Course>) =>
    patch<Course>(`/api/courses/${id}`, body),
  deleteCourse: (id: string) => del<{ ok: true }>(`/api/courses/${id}`),
  upsertSession: (courseId: string, body: Partial<CourseSession>) =>
    post<CourseSession>(`/api/courses/${courseId}/sessions`, body),
  deleteSession: (id: string) => del<{ ok: true }>(`/api/courses/sessions/${id}`),
  courseSignups: (courseId: string) =>
    get<CourseSignup[]>(`/api/courses/${courseId}/signups`),
  createSignup: (courseId: string, body: Partial<CourseSignup>) =>
    post<CourseSignup>(`/api/courses/${courseId}/signups`, body),
  updateSignup: (id: string, body: Partial<CourseSignup>) =>
    patch<CourseSignup>(`/api/courses/signups/${id}`, body),
  deleteSignup: (id: string) => del<{ ok: true }>(`/api/courses/signups/${id}`),

  quickReplies: () => get<QuickReply[]>('/api/quick-replies'),
  /** Todo lo que el operador puede mandar con un clic: textos y fotos, en una consulta. */
  cajonDeRespuestas: () => get<CajonDeRespuestas>('/api/respuestas-rapidas'),
  saveQuickReply: (body: Partial<QuickReply>) => post<QuickReply>('/api/quick-replies', body),
  deleteQuickReply: (key: string) => del<{ ok: true }>(`/api/quick-replies/${key}`),

  metrics: (days = 14) => get<Metrics>(`/api/metrics?days=${days}`),
  /** Lo que va gastando el bot en el modelo. Se pide en cada pantalla. */
  gasto: () => get<Gasto>('/api/gasto'),
  facturacion: () => get<Facturacion>('/api/facturacion'),
  costoWhatsapp: () => get<CostoWhatsapp>('/api/whatsapp/costo'),
  /** El saldo de OpenRouter. Se pide en cada pantalla, igual que el gasto. */
  creditoOpenRouter: () => get<{ credito: CreditoOpenRouter | null }>('/api/openrouter/credito'),

  /** Avisos al celular. La clave es pública: viaja en el JS del panel. */
  claveDeAvisos: () => get<{ clave: string }>('/api/push/clave'),
  suscribirAvisos: (body: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    etiqueta: string;
  }) => post<{ ok: true }>('/api/push/suscribir', body),
  desuscribirAvisos: (endpoint: string) =>
    request<{ ok: true }>('/api/push/suscribir', {
      method: 'DELETE',
      body: JSON.stringify({ endpoint }),
      headers: { 'content-type': 'application/json' },
    }),
  settings: () => get<{ settings: Settings; channels: ChannelHealth[] }>('/api/settings'),
  saveSettings: (body: Partial<Settings>) => patch<Settings>('/api/settings', body),
};

// ---------------------------------------------------------------------------

export type LiveEvent =
  | { type: 'hello'; at: string; recargar?: boolean }
  | { type: 'message'; conversationId: string; message: Message }
  | { type: 'conversation'; conversation: Conversation }
  | { type: 'order'; order: Order }
  | { type: 'typing'; conversationId: string; on: boolean }
  | { type: 'channel-status'; channel: string; ok: boolean; detail?: string }
  | { type: 'log'; level: 'info' | 'warn' | 'error'; message: string; data?: unknown };

/**
 * El EventSource del navegador no puede mandar encabezados, así que el token
 * viaja en el query string. Eso queda en los logs de acceso del proxy: no
 * loguees query strings, o poné el panel detrás de la autenticación del proxy.
 */
export function openStream(
  onEvent: (event: LiveEvent) => void,
  /**
   * Se avisa cuando la conexión se cae y cuando vuelve.
   *
   * Sin esto, el puntito de "en vivo" se prendía con el primer `hello` y no se
   * apagaba nunca: el panel decía conectado con el servidor caído, que en un
   * día cargado es una clienta esperando y nadie enterado.
   */
  onStatus?: (conectado: boolean) => void,
): () => void {
  // Sin saber a dónde apuntar, el EventSource pediría /api/stream al propio
  // hosting del panel, recibiría un index.html, fallaría, y reintentaría cada
  // 3 s para siempre. Un bucle de reconexión que no puede funcionar.
  if (apiBaseFaltante) return () => undefined;

  /*
    PLAN B: PREGUNTAR (29/12/2026).

    El link del local pasa por un quick tunnel de Cloudflare que retiene el
    stream: conecta, no da error y no entrega nada. Si en unos segundos no llegó
    ni el `hello`, se cierra y se usa /api/eventos, que contesta apenas pasa
    algo. No usa timers entre consultas a propósito: el navegador los frena a
    uno por minuto cuando la pestaña queda atrás.
  */
  let cerrado = false;
  let silencio: number | undefined;
  let corte: AbortController | undefined;
  const preguntar = async () => {
    let cursor = '';
    while (!cerrado) {
      const esta = new AbortController();
      corte = esta;
      // El servidor contesta a los 20 s como mucho: pasado esto, se perdió.
      const tope = window.setTimeout(() => esta.abort(), 35_000);
      try {
        const r = await request<{ events: LiveEvent[]; cursor: string; perdido: boolean }>(
          `/api/eventos?desde=${encodeURIComponent(cursor)}`,
          { signal: esta.signal },
        );
        window.clearTimeout(tope);
        if (cerrado) return;
        cursor = r.cursor;
        onStatus?.(true);
        if (r.perdido) onEvent({ type: 'hello', at: new Date().toISOString(), recargar: true });
        for (const event of r.events) {
          onEvent(event);
          // De a uno, como llegan por el stream: juntos, React muestra solo el último.
          await new Promise<void>((seguir) => {
            const canal = new MessageChannel();
            canal.port1.onmessage = () => {
              canal.port1.close();
              seguir();
            };
            canal.port2.postMessage(0);
          });
        }
      } catch {
        window.clearTimeout(tope);
        if (cerrado) return;
        onStatus?.(false);
        await new Promise((seguir) => window.setTimeout(seguir, 3000));
      }
    }
  };

  const token = getToken();
  const streamUrl = url(`/api/stream${token ? `?token=${encodeURIComponent(token)}` : ''}`);
  // Ese túnel nunca entrega el stream: ahí se pregunta de entrada.
  const porTunel = window.location.hostname.endsWith('.trycloudflare.com');
  let source: EventSource | null = porTunel ? null : new EventSource(streamUrl);
  let retry: number | undefined;

  const attach = (es: EventSource) => {
    window.clearTimeout(silencio);
    silencio = window.setTimeout(() => {
      es.close();
      source = null;
      void preguntar();
    }, 8000);
    es.onmessage = (event) => {
      window.clearTimeout(silencio);
      try {
        onEvent(JSON.parse(event.data) as LiveEvent);
      } catch {
        // Un evento malformado no debe tirar el panel.
      }
    };
    es.onerror = () => {
      window.clearTimeout(silencio);
      es.close();
      onStatus?.(false);
      // EventSource reconecta solo, pero si el servidor se reinicia conviene
      // recrearlo para volver a recibir el backlog reciente.
      retry = window.setTimeout(() => {
        source = new EventSource(streamUrl);
        attach(source);
      }, 3000);
    };
  };
  if (source) attach(source);
  else void preguntar();

  return () => {
    cerrado = true;
    corte?.abort();
    window.clearTimeout(silencio);
    if (retry) window.clearTimeout(retry);
    source?.close();
    source = null;
    // El cierre lo pide quien nos llamó (desmontaje, o el token que cambió):
    // no es una caída, pero tampoco seguimos conectados.
    onStatus?.(false);
  };
}
