import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  openStream,
  apiBaseFaltante,
  getToken,
  setToken,
  ultimaActividad,
  type ChannelHealth,
  type Conversation,
  type CreditoOpenRouter,
  type Gasto,
  type LiveEvent,
  type Settings,
} from './api';
import { Pill, Switch, useToast } from './ui';
import { desdeLaBase } from './base';
import { ponerSonido, sonarAviso, sonidoEncendido } from './sonido';
import { avisarEnPantalla } from './avisos';
import { Inbox } from './views/Inbox';
import { Pedidos } from './views/Pedidos';
import { Catalogo } from './views/Catalogo';
import { Cursos } from './views/Cursos';
import { Campanas } from './views/Campanas';
import { Rapidos } from './views/Rapidos';
import { Metricas } from './views/Metricas';
import { Ajustes } from './views/Ajustes';

type View =
  | 'bandeja'
  | 'pedidos'
  | 'catalogo'
  | 'cursos'
  | 'campanas'
  | 'rapidos'
  | 'metricas'
  | 'ajustes';

const NAV: Array<{ id: View; label: string; glyph: string }> = [
  { id: 'bandeja', label: 'Bandeja', glyph: '💬' },
  { id: 'pedidos', label: 'Pedidos', glyph: '🧾' },
  { id: 'catalogo', label: 'Catálogo', glyph: '🍪' },
  { id: 'cursos', label: 'Cursos', glyph: '🎓' },
  { id: 'campanas', label: 'Campañas', glyph: '🎁' },
  { id: 'rapidos', label: 'Rápidos', glyph: '⚡' },
  { id: 'metricas', label: 'Métricas', glyph: '📈' },
  { id: 'ajustes', label: 'Ajustes', glyph: '⚙️' },
];

const TITLES: Record<View, string> = {
  bandeja: 'Bandeja de conversaciones',
  pedidos: 'Pedidos',
  catalogo: 'Catálogo y disponibilidad de hoy',
  cursos: 'Cursos e inscriptos',
  campanas: 'Campañas de fechas especiales',
  rapidos: 'Mensajes rápidos',
  metricas: 'Métricas',
  ajustes: 'Ajustes del bot',
};

/**
 * El orden de la bandeja: las guardadas arriba, y dentro de cada grupo la de
 * actividad mas reciente primero.
 *
 * TIENE QUE SER EL MISMO QUE EL DEL SERVIDOR (pinned DESC, actividad DESC) o la
 * lista se desordena sola. Pasaba asi: la carga inicial venia del servidor con
 * las fijadas arriba, y despues cada mensaje nuevo reordenaba TODO por
 * actividad, sin mirar el chinche. El resultado era una mezcla de los dos
 * criterios que no se parecia a ninguno: el local lo vio enseguida —una charla
 * de "ahora" abajo de una de hace 44 minutos—.
 */
const ordenarPorActividad = (lista: Conversation[]): Conversation[] =>
  [...lista].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return ultimaActividad(b) - ultimaActividad(a);
  });

export default function App() {
  const [view, setView] = useState<View>('bandeja');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [channels, setChannels] = useState<ChannelHealth[]>([]);
  const [connected, setConnected] = useState(false);
  const [gasto, setGasto] = useState<Gasto | null>(null);
  /*
    El saldo de OpenRouter. Desde el 14/10/2026 la key la paga el local, así que
    el día que llegue a cero el bot se calla: el número va en la barra de arriba
    y no adentro de la cuenta de OpenRouter, que nadie abre.
  */
  const [credito, setCredito] = useState<CreditoOpenRouter | null>(null);
  const [authError, setAuthError] = useState(false);
  /** Se incrementa con cada evento del servidor: las vistas lo usan para refrescar. */
  const [tick, setTick] = useState(0);
  /*
    Contador aparte, solo para los eventos que tocan pedidos. Antes la vista de
    Pedidos recargaba con CUALQUIER evento, y un turno del bot emite ocho o diez
    (mensaje, conversación, tecleo, pedido, log…): eran ocho GET por turno, varios
    de ellos disparados ANTES de que el pedido existiera.

    Tiene que ser un contador y no "el último evento": React junta varias
    actualizaciones en un solo render, y el bot emite el evento del pedido y un log
    en la línea siguiente. Guardando el último, el del pedido queda tapado por el
    log y la recarga no pasa nunca — justo en el caso que importa.
  */
  const [orderTick, setOrderTick] = useState(0);
  const [lastEvent, setLastEvent] = useState<LiveEvent | null>(null);
  /*
    El salto a una charla desde otra pantalla: tocar el nombre en Pedidos o en
    Cursos abre esa conversacion en la bandeja.

    Lleva un contador y no solo el id porque el mismo salto se puede pedir dos
    veces: mirar un pedido, volver, y tocar el mismo nombre otra vez. Con solo el
    id, la segunda vez el valor no cambia y el efecto de la bandeja no corre.
  */
  const [salto, setSalto] = useState<{ id: string; n: number } | null>(null);

  /*
    El cartel de "necesitan atención" lleva a verlas.

    El local: "a veces no deslizan y ha quedado uno abajo que necesita atención y
    no lo ven". La bandeja se ordena por última actividad, así que una charla
    marcada hace media hora se va al fondo justo mientras alguien espera.
  */
  const [filtroPedido, setFiltroPedido] = useState<{ filtro: string; n: number } | null>(null);
  const verLasDe = (filtro: string) => {
    setView('bandeja');
    setFiltroPedido((p) => ({ filtro, n: (p?.n ?? 0) + 1 }));
  };
  const verLasDeAtencion = () => verLasDe('atencion');
  const irAlChat = (conversationId: string) => {
    setSalto((previo) => ({ id: conversationId, n: (previo?.n ?? 0) + 1 }));
    setView('bandeja');
  };
  /** Si esta computadora hace ruido cuando una charla necesita a una persona. */
  const [sonando, setSonando] = useState(sonidoEncendido);
  const toast = useToast();

  /*
    Los globitos salen de un conteo del servidor, no de la lista cargada.

    Se contaban sobre las cien conversaciones que el panel tiene en memoria, y
    de la ciento uno en adelante una clienta marcada para atencion no entraba en
    el numero. El dia que mas importa es justo el dia en que hay mas de cien.

    Se cae con elegancia: si la consulta falla, se usa la cuenta local, que es
    la de antes. Un numero de menos es mejor que ninguno.
  */
  const [resumen, setResumen] = useState<{
    atencion: number;
    sinLeer: number;
    consultas: number;
    humano: number;
  } | null>(null);
  /*
    Refresca los contadores, como mucho una vez cada tres segundos.

    Se llama desde el arranque y desde cada evento de conversación, y un turno
    del bot emite varios: sin el techo esto serían seis consultas por turno solo
    para tres números. No es un debounce —con eventos continuos no dispararía
    nunca—: se programa una vez y no se reprograma hasta que corre.
  */
  const resumenPendiente = useRef<number | undefined>(undefined);
  const ultimoResumen = useRef(0);
  const refrescarResumen = useCallback(() => {
    if (resumenPendiente.current) return;
    const esperar = Math.max(0, 3000 - (Date.now() - ultimoResumen.current));
    resumenPendiente.current = window.setTimeout(() => {
      resumenPendiente.current = undefined;
      ultimoResumen.current = Date.now();
      void api
        .resumenDeCharlas()
        .then(setResumen)
        .catch(() => undefined);
    }, esperar);
  }, []);

  const loadShell = useCallback(async () => {
    try {
      const [convs, cfg, gastado, saldo] = await Promise.all([
        api.conversations(),
        api.settings(),
        /*
          El gasto no puede tumbar el panel: si esta consulta falla, la barra de
          arriba se queda sin el número y todo lo demás sigue andando.
        */
        api.gasto().catch(() => null),
        api.creditoOpenRouter().catch(() => null),
      ]);
      setConversations(convs);
      setSettings(cfg.settings);
      setChannels(cfg.channels);
      if (gastado) setGasto(gastado);
      /*
        Solo se pisa cuando vino un número. Con `setCredito(saldo?.credito ?? null)`
        un error de red borraría el saldo de la pantalla; el de hace un rato sigue
        siendo mejor que nada.
      */
      if (saldo?.credito) setCredito(saldo.credito);
      refrescarResumen();
      setAuthError(false);
    } catch (err) {
      if (String(err).includes('401')) setAuthError(true);
      else toast.show(`No pude cargar: ${String(err)}`);
    }
    // `toast.show` viene de un useCallback sin dependencias: es estable entre
    // renders, así que no hace falta listarlo acá.
  }, [refrescarResumen]);

  useEffect(() => {
    void loadShell();
  }, [loadShell]);

  // --- eventos en vivo ----------------------------------------------------
  const convRef = useRef<Conversation[]>([]);
  convRef.current = conversations;

  useEffect(() => {
    if (authError) return;
    const close = openStream((event) => {
      setLastEvent(event);
      // Cualquier evento que llegue es prueba de que el stream está vivo, no
      // solo el `hello`: si el punto se apagó por un corte y volvió sin que
      // llegara un `hello` nuevo, esto lo vuelve a prender.
      setConnected(true);
      switch (event.type) {
        case 'hello':
          // (Re)conexión: puede que se hayan cargado pedidos mientras no estábamos.
          setOrderTick((t) => t + 1);
          // Sin stream no hay repaso de lo último: se pide todo de nuevo.
          if (event.recargar) void loadShell();
          break;
        case 'order':
          setOrderTick((t) => t + 1);
          break;
        case 'conversation': {
          const incoming = event.conversation;
          const existing = convRef.current.find((c) => c.id === incoming.id);
          const merged: Conversation = { ...incoming, contact: existing?.contact };
          const rest = convRef.current.filter((c) => c.id !== incoming.id);
          /*
            Se inserta POR ACTIVIDAD, no arriba de todo.

            Esta línea decía `[merged, ...rest]`, y con eso el panel deshacía en
            el navegador el mismo orden que el servidor ya calcula bien. El
            evento `conversation` no lo emite solo un mensaje nuevo: también
            marcar como leída, tomar la charla, devolverla, abrir o contestar
            una consulta. O sea que abrir una conversación vieja la mandaba al
            tope, delante de una que había escrito recién.

            Es exactamente lo que reportó el local —"un mensaje de hace una hora
            y media se puso arriba"— y por qué el arreglo del ORDER BY en SQL no
            se veía: el cliente lo desordenaba de nuevo al llegar.
          */
          setConversations(ordenarPorActividad([merged, ...rest]));
          refrescarResumen();
          // Un contacto nuevo llega sin ficha: se pide la lista completa una vez.
          if (!existing) void loadShell();
          break;
        }
        case 'channel-status':
          setChannels((prev) =>
            prev.map((c) =>
              c.channel === event.channel ? { ...c, ok: event.ok, detail: event.detail } : c,
            ),
          );
          break;
        default:
          break;
      }
      setTick((t) => t + 1);
    }, setConnected);
    return close;
  }, [authError, loadShell]);


  const localAtencion = useMemo(
    () => conversations.filter((c) => c.needsAttention).length,
    [conversations],
  );
  const attention = resumen?.atencion ?? localAtencion;

  /*
    CUÁNTAS ESTÁ ATENDIENDO UNA PERSONA.

    El local lo pidió señalando la cabecera: "humano ya no figura como
    notificación, ahí aparecía (5) por ejemplo". No es que se haya sacado —
    nunca hubo una píldora de humano—, es que la de atención CONTABA otra
    cosa. Hasta hoy, cada charla escalada quedaba marcada para siempre, así
    que ese número era en los hechos "las que tiene alguien". Cuando se
    arregló que "Devolver al bot" la apague, el número bajó y con él
    desapareció el dato que ella miraba todos los días.

    Así que va aparte y con su propio color: uno es "acá hace falta alguien",
    el otro es "acá ya hay alguien". Mezclados no se puede leer ninguno.

    Sale del resumen, que cuenta contra la base entera. Sin resumen no se
    muestra: la lista cargada da un número corto justo el día que hay mucho.
  */
  const enHumano = resumen?.humano ?? 0;

  /*
    El sonidito, y el número en la solapa del navegador.

    Se dispara por FLANCO DE SUBIDA y por conversación, no por el total: si una
    charla se resuelve y otra se prende en el mismo evento, el total no se mueve
    y sin embargo hay alguien nuevo esperando. Es el mismo criterio con el que
    el servidor decide mandar el aviso al celular.

    El Set arranca sembrado y en silencio: al abrir el panel a la mañana hay
    charlas de ayer marcadas, y sonar cinco veces de entrada es la forma de que
    alguien apague el sonido el primer día.
  */
  const marcadas = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ahora = new Set(conversations.filter((c) => c.needsAttention).map((c) => c.id));
    const previas = marcadas.current;
    marcadas.current = ahora;
    if (!previas) return;
    const nuevas = conversations.filter((c) => c.needsAttention && !previas.has(c.id));
    if (!nuevas.length) return;

    sonarAviso();

    /*
      Y el cartelito del sistema, además del sonido. El local pidió las dos
      cosas: "el ruidito no alcanza, la gente no se va a dar cuenta".

      Se nombra a la clienta y el motivo, porque un aviso que dice "necesitan una
      mano" obliga a abrir el panel para saber si es urgente. Con el nombre
      adelante se decide sin moverse.
    */
    const primera = nuevas[0];
    const quien =
      primera.contact?.fullName?.trim() || primera.contact?.displayName?.trim() || 'Una clienta';
    const motivo = (primera.attentionReason ?? '').replace(/^\[[^\]]+\]\s*/, '').trim();
    void avisarEnPantalla(
      nuevas.length > 1 ? `${nuevas.length} charlas necesitan una mano` : `${quien} necesita una mano`,
      motivo || 'Tocá para abrir la bandeja',
      nuevas.length === 1 ? primera.id : undefined,
    );
  }, [conversations]);

  /*
    La solapa del navegador es media notificación gratis: el panel suele quedar
    en una pestaña de atrás, y así el número se ve sin cambiar de ventana.
  */
  useEffect(() => {
    document.title = attention > 0 ? `(${attention}) Miska Muska` : 'Miska Muska · Panel del bot';
  }, [attention]);
  const localSinLeer = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.unreadCount > 0 ? 1 : 0), 0),
    [conversations],
  );
  const unread = resumen?.sinLeer ?? localSinLeer;

  const toggleBot = async (next: boolean) => {
    if (!settings) return;
    setSettings({ ...settings, botEnabled: next });
    try {
      const saved = await api.saveSettings({ botEnabled: next });
      setSettings(saved);
      toast.show(next ? 'Bot encendido' : 'Bot apagado: nadie responde automáticamente');
    } catch (err) {
      setSettings(settings);
      toast.show(`No pude guardar: ${String(err)}`);
    }
  };

  // Publicado sin saber a qué servidor hablarle: no tiene sentido mostrar la
  // bandeja vacía y que todo falle. Se dice qué falta y cómo arreglarlo.
  if (apiBaseFaltante) return <FaltaApiUrl />;

  if (authError) return <TokenGate onSaved={() => void loadShell()} />;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src={desdeLaBase("logo.png")} alt="Miska Muska · Pastelería creativa" />
        </div>

        <nav className="nav">
          {NAV.map((item) => (
            <button
              key={item.id}
              className="nav-item"
              aria-current={view === item.id}
              onClick={() => setView(item.id)}
            >
              <span className="glyph">{item.glyph}</span>
              <span>{item.label}</span>
              {item.id === 'bandeja' && unread > 0 ? (
                <span className="nav-badge">{unread}</span>
              ) : null}
              {item.id === 'bandeja' && attention > 0 && unread === 0 ? (
                <span className="nav-badge">!</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="sidebar-foot">
          {settings ? (
            <div className="card estado-bot">
              <Switch
                checked={settings.botEnabled}
                onChange={(next) => void toggleBot(next)}
                label={settings.botEnabled ? 'Bot respondiendo' : 'Bot apagado'}
              />
            </div>
          ) : null}

          <div className="col small" style={{ gap: 5, padding: '0 4px' }}>
            {channels.map((c) => (
              <div key={c.channel} className="row" style={{ gap: 6 }}>
                <i
                  className={`dot ${!c.configured ? 'dot-off' : c.ok ? 'dot-ok' : 'dot-bad'}`}
                  title={c.detail ?? ''}
                />
                <span className="muted truncate" title={c.detail ?? ''}>
                  {c.channel}
                </span>
              </div>
            ))}
            <div className="row" style={{ gap: 6 }}>
              <i className={`dot ${connected ? 'dot-ok' : 'dot-off'}`} />
              <span className="muted">{connected ? 'en vivo' : 'sin stream'}</span>
            </div>
            {/* El sonido se apaga acá y no en Ajustes: quien lo quiere callar
                lo quiere callar AHORA, no después de buscar dónde. */}
            <button
              className="btn-sonido"
              title={
                sonando
                  ? 'Suena un aviso cuando una charla necesita a una persona. Tocá para silenciarlo.'
                  : 'El sonido está silenciado en esta computadora. Tocá para volver a escucharlo.'
              }
              aria-pressed={sonando}
              onClick={() => {
                const proximo = !sonando;
                ponerSonido(proximo);
                setSonando(proximo);
                // Al prenderlo suena una vez: es la única forma de saber que
                // anda, y de paso despierta el audio del navegador.
                if (proximo) sonarAviso();
              }}
            >
              <span>{sonando ? '🔔' : '🔕'}</span>
              <span className="muted">{sonando ? 'con sonido' : 'silenciado'}</span>
            </button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <h1>{TITLES[view]}</h1>
          <span className="spacer" />
          {attention > 0 ? (
            <button
              className="btn-pill"
              onClick={verLasDeAtencion}
              title="Ver solo las charlas que necesitan una mano"
            >
              <Pill tone="danger">
                {attention} {attention === 1 ? 'necesita' : 'necesitan'} atención
              </Pill>
            </button>
          ) : (
            <Pill tone="ok">todo al día</Pill>
          )}
          {enHumano > 0 ? (
            <button
              className="btn-pill"
              onClick={() => verLasDe('humano')}
              title="Charlas que está atendiendo alguien del equipo. Clic para verlas."
            >
              <Pill tone="rose">{enHumano} con una persona</Pill>
            </button>
          ) : null}
          {settings && !settings.botEnabled ? <Pill tone="warn">bot apagado</Pill> : null}
          {gasto ? <Gastometro gasto={gasto} onVerMas={() => setView('metricas')} /> : null}
          {credito ? (
            <Credito credito={credito} gasto={gasto} onVerMas={() => setView('metricas')} />
          ) : null}
        </header>

        {view === 'bandeja' ? (
          <Inbox
            resumen={resumen}
            conversations={conversations}
            lastEvent={lastEvent}
            tick={tick}
            onConversationsChanged={loadShell}
            salto={salto}
            filtroPedido={filtroPedido}
            toast={toast.show}
          />
        ) : (
          <div className="content">
            {view === 'pedidos' ? (
              <Pedidos tick={orderTick} onVerChat={irAlChat} toast={toast.show} />
            ) : null}
            {view === 'catalogo' ? <Catalogo toast={toast.show} /> : null}
            {view === 'cursos' ? <Cursos onVerChat={irAlChat} toast={toast.show} /> : null}
            {view === 'campanas' ? <Campanas toast={toast.show} /> : null}
            {view === 'rapidos' ? <Rapidos toast={toast.show} /> : null}
            {view === 'metricas' ? <Metricas /> : null}
            {view === 'ajustes' ? (
              <Ajustes
                settings={settings}
                channels={channels}
                onSaved={(next) => {
                  setSettings(next);
                  toast.show('Ajustes guardados');
                }}
                toast={toast.show}
              />
            ) : null}
          </div>
        )}
      </main>

      {toast.node}
    </div>
  );
}

/** El panel está publicado pero se construyó sin saber dónde vive el bot. */
/**
 * Lo que va gastando el bot en el modelo, siempre a la vista.
 *
 * Vive en la barra de arriba y no en Métricas porque el número que importa no
 * es el del cierre de mes: es el de hoy, mirado de reojo mientras se trabaja.
 * Enterrado en una pestaña, nadie lo ve hasta que llega la factura.
 *
 * Se muestra el del día, con el del mes al costado en chico. Tocarlo lleva a
 * Métricas, que es donde está el detalle por día y por conversación.
 */
function Gastometro({ gasto, onVerMas }: { gasto: Gasto; onVerMas: () => void }) {
  /*
    Cuatro decimales abajo de un centavo: una conversación cuesta fracciones de
    centavo, y "$0.00" todo el día no dice nada. Arriba de un centavo, dos, que
    es como se lee la plata.
  */
  const plata = (n: number) => (n > 0 && n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);

  /*
    El día 1 del mes, "hoy" y "el mes" son el mismo número, y con los dos
    puestos uno al lado del otro eso se lee como un error de cálculo. Lo
    reportaron como bug y no lo era: era el primero de septiembre.

    Se dice por qué en vez de mostrar el número repetido. Vuelve solo al día
    siguiente, cuando los dos vuelven a ser distintos.
    */
  const arrancoElMesHoy = Math.abs(gasto.mes - gasto.hoy) < 0.000001;
  const detalleMes = arrancoElMesHoy ? 'el mes arrancó hoy' : `mes ${plata(gasto.mes)}`;

  return (
    <button
      className="gastometro"
      onClick={onVerMas}
      title={
        `Hoy ${plata(gasto.hoy)} · Este mes ${plata(gasto.mes)} · Histórico ${plata(
          gasto.historico,
        )}` +
        (arrancoElMesHoy ? '\nHoy es el primer día del mes, por eso los dos son iguales.' : '') +
        '\nEn dólares, lo que cobra OpenRouter por el modelo. Tocá para ver el detalle.'
      }
    >
      <span className="gastometro-label">Modelo hoy</span>
      <span className="gastometro-valor">{plata(gasto.hoy)}</span>
      <span className="gastometro-mes">{detalleMes}</span>
    </button>
  );
}

/**
 * El crédito que le queda a la cuenta de OpenRouter.
 *
 * POR QUÉ ESTÁ EN LA BARRA Y NO EN MÉTRICAS: desde el 14 de octubre de 2026 la
 * API key la administra el local. Cuando el saldo llegue a cero el bot deja de
 * contestar —no se degrada, se calla— y eso un sábado a la mañana es el peor
 * día posible. El número tiene que estar delante de quien puede cargar plata,
 * todo el tiempo, sin que nadie entre a la cuenta de OpenRouter a mirarlo.
 *
 * A diferencia del gastómetro, este SÍ grita cuando corresponde: el gasto es
 * un dato de fondo, pero quedarse sin crédito apaga el bot.
 */
function Credito({
  credito,
  gasto,
  onVerMas,
}: {
  credito: CreditoOpenRouter;
  gasto: Gasto | null;
  onVerMas: () => void;
}) {
  /*
    CUÁNTOS DÍAS AGUANTA, que es la pregunta real: "quedan USD 50" no le dice
    a nadie si hay que cargar hoy o la semana que viene.

    El promedio sale del mes dividido los días corridos, y no del gasto de hoy:
    a las nueve de la mañana "hoy" es casi cero y el cálculo diría que alcanza
    para meses. Es un promedio del bot, no de la key, así que sigue valiendo
    aunque la cuenta que paga haya cambiado: lo que consume el bot es lo mismo.
  */
  const diaDelMes = new Date().getDate();
  const porDia = gasto && gasto.mes > 0 ? gasto.mes / diaDelMes : 0;
  const dias = porDia > 0 ? credito.restante / porDia : null;

  /*
    Tres días es el umbral, y no es un número redondo elegido al azar: cargar
    crédito es una transferencia que alguien tiene que hacer en horario, y un
    fin de semana largo entra entero adentro de tres días.
  */
  const urgente = dias !== null && dias < 3;
  const atento = dias !== null && dias < 7;

  const plata = (n: number) => `$${n.toFixed(2)}`;
  const cuantosDias =
    dias === null
      ? null
      : dias < 1
        ? 'menos de un día'
        : `~${Math.floor(dias)} ${Math.floor(dias) === 1 ? 'día' : 'días'}`;

  return (
    <button
      className={`gastometro credito${urgente ? ' credito-urgente' : atento ? ' credito-atento' : ''}`}
      onClick={onVerMas}
      title={
        `Crédito de OpenRouter: quedan ${plata(credito.restante)} de ${plata(credito.cargado)} cargados.` +
        (cuantosDias ? `\nAl ritmo de este mes, alcanza para ${cuantosDias}.` : '') +
        '\nCuando llega a cero el bot deja de contestar. Se carga desde la cuenta de OpenRouter.'
      }
    >
      <span className="gastometro-label">Crédito</span>
      <span className="gastometro-valor">{plata(credito.restante)}</span>
      {cuantosDias ? <span className="gastometro-mes">{cuantosDias}</span> : null}
    </button>
  );
}

function FaltaApiUrl() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 20 }}>
      <div className="card card-pad" style={{ maxWidth: 560 }}>
        <div className="brand-gate">
          <img src={desdeLaBase("logo.png")} alt="Miska Muska · Pastelería creativa" />
        </div>
        <h2 style={{ fontFamily: 'var(--font-brand)', fontSize: 18, margin: '0 0 10px' }}>
          Falta decirle al panel dónde está el bot
        </h2>
        <p className="small" style={{ marginTop: 0 }}>
          Este panel es solo la interfaz. Los datos los sirve el bot, que corre en otro lado
          (un VPS, Fly.io o Railway). Ahora mismo se construyó sin esa dirección, así que se
          está pidiendo la información a sí mismo.
        </p>

        <ol className="small" style={{ paddingLeft: 18, lineHeight: 1.8 }}>
          <li>Asegurate de que el bot esté corriendo y accesible por HTTPS.</li>
          <li>
            En Vercel: <strong>Settings → Environment Variables</strong> →{' '}
            <code>VITE_API_URL = https://tu-bot.dominio.com</code>
          </li>
          <li>
            <strong>Volvé a desplegar.</strong> Vite incrusta las variables al construir, no las
            lee al ejecutar: si no redesplegás, el cambio no tiene efecto.
          </li>
          <li>
            En el bot: <code>DASHBOARD_ORIGIN</code> tiene que ser el dominio de este panel, o el
            navegador va a bloquear las llamadas por CORS.
          </li>
        </ol>

        <p className="small muted" style={{ marginBottom: 0 }}>
          El paso a paso completo está en <code>docs/DESPLIEGUE.md</code> del repositorio.
        </p>
      </div>
    </div>
  );
}

/** Pantalla mínima cuando el servidor pide ADMIN_TOKEN. */
function TokenGate({ onSaved }: { onSaved: () => void }) {
  const [value, setValue] = useState(getToken());
  return (
    <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 16 }}>
      <form
        className="card card-pad"
        /* Ancho fijo: en un teléfono de 320 px la tarjeta se pasaba de pantalla
           y aparecía scroll horizontal en la primera pantalla del panel. */
        style={{ width: 'min(340px, 100%)' }}
        onSubmit={(e) => {
          e.preventDefault();
          setToken(value.trim());
          onSaved();
        }}
      >
        <div className="brand-gate">
          <img src={desdeLaBase("logo.png")} alt="Miska Muska · Pastelería creativa" />
        </div>
        <label className="label" htmlFor="token">
          Token del panel
        </label>
        <input
          id="token"
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="ADMIN_TOKEN del .env"
          autoFocus
        />
        <button className="btn btn-primary" style={{ marginTop: 12, width: '100%' }} type="submit">
          Entrar
        </button>
      </form>
    </div>
  );
}
