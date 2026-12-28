// ============================================================
//  AsistenteVoz.jsx — Asistente de IA por voz (SOLO panel del dueño)
//  Se monta en Layout.js. La burbuja aparece únicamente si el servidor
//  dice que el usuario tiene acceso (/api/assistant/status).
//  Nada se cambia en el sistema sin tocar «Confirmar» en una tarjeta.
// ============================================================
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import API from '../services/api';
import { canListen, canSpeak, listen, Speaker } from '../utils/speech';
import { prepararTickets } from '../utils/ticketsReserva';
import './AsistenteVoz.css';

const leer = (k, def) => { try { return localStorage.getItem(k) ?? def; } catch { return def; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* modo privado */ } };

// Cada página del panel monta su propio Layout: la conversación se guarda aquí
// para que no se pierda al cambiar de página.
const memoria = { usuario: null, estado: null, conversacion: null, mensajes: [] };

// ── Texto con formato (negritas, listas, tablas), sin HTML crudo ──
const enLinea = (t) => t.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, i) => (
  p.startsWith('**') && p.length > 4 ? <b key={i}>{p.slice(2, -2)}</b> : p.startsWith('`') && p.length > 2 ? <code key={i}>{p.slice(1, -1)}</code> : p));
const celdas = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

function Formato({ texto }) {
  const lineas = texto.split('\n');
  const out = [];
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (/^\s*\|/.test(l)) {
      const filas = [];
      for (; i < lineas.length && /^\s*\|/.test(lineas[i]); i++) if (!/^\s*\|[\s:|-]+$/.test(lineas[i])) filas.push(celdas(lineas[i]));
      i--;
      out.push(
        <div key={i} className="asis-tabla"><table>
          <thead><tr>{filas[0]?.map((c, j) => <th key={j}>{enLinea(c)}</th>)}</tr></thead>
          <tbody>{filas.slice(1).map((f, k) => <tr key={k}>{f.map((c, j) => <td key={j}>{enLinea(c)}</td>)}</tr>)}</tbody>
        </table></div>);
    } else if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const items = [], orden = /^\s*\d/.test(l);
      for (; i < lineas.length && /^\s*([-*•]|\d+[.)])\s+/.test(lineas[i]); i++) items.push(lineas[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ''));
      i--;
      const L = orden ? 'ol' : 'ul';
      out.push(<L key={i}>{items.map((x, j) => <li key={j}>{enLinea(x)}</li>)}</L>);
    } else if (l.trim()) {
      out.push(<p key={i}>{/^#{1,6}\s/.test(l) ? <b>{enLinea(l.replace(/^#{1,6}\s+/, ''))}</b> : enLinea(l)}</p>);
    }
  }
  return <>{out}</>;
}

// ── Tarjeta de un borrador ───────────────────────────────────
function Tarjeta({ d, onConfirmar, onCancelar }) {
  const { filas = [], avisos = [], comprobante_url: comprobante } = d.details || {};
  const FIN = { CONFIRMADO: ['Listo, quedó registrado', 'ok'], CANCELADO: ['Cancelado', 'gris'], ERROR: ['No se hizo', 'mal'] }[d.status];
  return (
    <div className={`asis-tarjeta ${FIN ? `asis-${FIN[1]}` : ''}`}>
      <div className="asis-tarjeta-titulo">{d.summary}</div>
      <dl>{filas.map((f, i) => <div key={i}><dt>{f.etiqueta}</dt><dd>{f.valor}</dd></div>)}</dl>
      {comprobante && <a href={comprobante} target="_blank" rel="noreferrer"><i className="bi bi-image"></i> Ver el comprobante</a>}
      {!FIN && avisos.map((a, i) => <div key={i} className="asis-aviso"><i className="bi bi-exclamation-triangle"></i> {a}</div>)}
      {d.nota && <div className="asis-aviso">{d.nota}</div>}
      {FIN ? <div className="asis-fin">{FIN[0]}</div> : (
        <div className="asis-botones">
          <button type="button" className="asis-si" disabled={!!d.ocupado} onClick={() => onConfirmar(d)}>{d.ocupado || 'Confirmar'}</button>
          <button type="button" className="asis-no" disabled={!!d.ocupado} onClick={() => onCancelar(d)}>Cancelar</button>
        </div>
      )}
    </div>
  );
}

// Lee la respuesta en vivo (SSE con fetch: EventSource no permite POST ni cabeceras)
async function leerEventos(resp, alEvento) {
  const lector = resp.body.getReader();
  const deco = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await lector.read();
    if (done) return;
    buf += deco.decode(value, { stream: true });
    const partes = buf.split('\n\n');
    buf = partes.pop();
    for (const p of partes) {
      const ev = /^event: (.+)$/m.exec(p), da = /^data: (.+)$/m.exec(p);
      if (ev && da) alEvento(ev[1], JSON.parse(da[1]));
    }
  }
}

const ESTADOS = { idle: 'Toca el círculo y habla', escuchando: 'Te escucho…', pensando: 'Pensando…', hablando: 'Toca para interrumpir' };

export default function AsistenteVoz({ usuarioId }) {
  if (memoria.usuario !== usuarioId) Object.assign(memoria, { usuario: usuarioId, estado: null, conversacion: null, mensajes: [] });
  const [acceso, setAcceso] = useState(memoria.estado);
  const [abierto, setAbierto] = useState(false);
  const [modo, setModo] = useState(() => (canListen() ? leer('assistant-mode', 'voz') : 'texto'));
  const [manosLibres, setManosLibres] = useState(() => leer('assistant-hands-free', '0') === '1');
  const [estado, setEstado] = useState('idle');
  const [mensajes, setMensajes] = useState(memoria.mensajes);
  const [oido, setOido] = useState('');
  const [consultando, setConsultando] = useState('');
  const [error, setError] = useState('');
  const [texto, setTexto] = useState('');

  // Los avisos de la voz llegan fuera de React: lo que deciden se lee de refs, no del estado
  const busyRef = useRef(false);
  const abiertoRef = useRef(false);
  const modoRef = useRef(modo); modoRef.current = modo;
  const manosRef = useRef(manosLibres); manosRef.current = manosLibres;
  const recRef = useRef(null);
  const vozRef = useRef(null);
  const abortRef = useRef(null);
  const turnoRef = useRef(null);
  const finRef = useRef(null);
  const tarjetasRef = useRef(null);
  const enChats = useLocation().pathname.startsWith('/whatsapp');   // ahí abajo está el botón de enviar
  const escucharRef = useRef(() => {});

  const cambiar = useCallback((fn) => { memoria.mensajes = fn(memoria.mensajes); setMensajes(memoria.mensajes); }, []);
  const ponerDraft = useCallback((id, cambios) => cambiar((l) => l.map((m) => (m.drafts?.some((d) => d.id === id)
    ? { ...m, drafts: m.drafts.map((d) => (d.id === id ? { ...d, ...cambios } : d)) } : m))), [cambiar]);

  const consultarAcceso = useCallback(async () => {
    try { const { data } = await API.get('/assistant/status'); memoria.estado = data; setAcceso(data); } catch { /* sin asistente */ }
  }, []);
  useEffect(() => { if (!memoria.estado) consultarAcceso(); }, [consultarAcceso]);

  const callar = useCallback(() => { vozRef.current?.stop(); vozRef.current = null; }, []);
  const soltarMicro = useCallback(() => { recRef.current?.abort(); recRef.current = null; setOido(''); }, []);

  const decir = useCallback((frase, alTerminar) => {
    callar();
    if (!canSpeak()) { alTerminar(); return; }
    const s = new Speaker({ onStart: () => setEstado('hablando') });
    vozRef.current = s;
    s.push(frase);
    s.finish(alTerminar);
  }, [callar]);

  const enviar = useCallback(async (mensaje, porVoz) => {
    if (busyRef.current || !mensaje.trim()) return;
    busyRef.current = true;
    callar();
    setError(''); setOido(''); setConsultando(''); setEstado('pensando');
    const turno = { voz: porVoz && canSpeak(), borrador: false, seguir: false };
    turnoRef.current = turno;
    cambiar((l) => [...l, { de: 'yo', texto: mensaje }, { de: 'ia', texto: '', drafts: [] }].slice(-60));
    const ultimo = (fn) => cambiar((l) => [...l.slice(0, -1), fn(l[l.length - 1])]);
    const voz = turno.voz ? new Speaker({ onStart: () => setEstado('hablando') }) : null;
    vozRef.current = voz;
    const corte = new AbortController();
    abortRef.current = corte;
    let fallo = '', completo = false;
    try {
      const resp = await fetch(`${API.defaults.baseURL}/assistant/chat`, {
        method: 'POST', signal: corte.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('jordyn_token') || ''}` },
        body: JSON.stringify({ message: mensaje, ...(memoria.conversacion ? { conversationId: memoria.conversacion } : {}), voice: porVoz }),
      });
      if (!resp.ok || !resp.body) {
        const d = await resp.json().catch(() => ({}));
        throw new Error(resp.status === 401 ? 'Tu sesión venció. Vuelve a entrar al panel.' : d.error || 'El asistente no respondió.');
      }
      await leerEventos(resp, (ev, d) => {
        if (ev === 'tool') setConsultando(d.name);
        if (ev === 'text') { setConsultando(''); ultimo((m) => ({ ...m, texto: m.texto + d.delta })); if (turno.voz) voz.push(d.delta); }
        if (ev === 'draft') { turno.borrador = true; ultimo((m) => ({ ...m, drafts: [...m.drafts, d] })); }
        if (ev === 'error') fallo = d.message;
        if (ev === 'done') { completo = true; memoria.conversacion = d.conversationId; }
      });
      if (!completo && !fallo) fallo = 'Se cortó la conexión. Intenta de nuevo.';
    } catch (e) {
      if (!corte.signal.aborted) fallo = e.name === 'TypeError' ? 'Sin conexión con el sistema. Revisa el internet.' : e.message;
    }
    busyRef.current = false;
    abortRef.current = null;
    setConsultando('');
    if (memoria.estado?.remaining > 0 && completo) { memoria.estado = { ...memoria.estado, remaining: memoria.estado.remaining - 1 }; setAcceso(memoria.estado); }

    if (!completo) {
      // El servidor descarta el mensaje que no terminó y cancela sus borradores
      ultimo((m) => ({ ...m, texto: m.texto || (fallo ? '' : 'Cancelado.'), drafts: m.drafts.map((d) => ({ ...d, status: 'CANCELADO' })) }));
      if (fallo) setError(fallo);
      if (vozRef.current === voz) callar();
      if (fallo && porVoz && abiertoRef.current && !corte.signal.aborted) decir(fallo, () => setEstado('idle'));
      else if (!recRef.current) setEstado('idle');
      return;
    }
    const alTerminar = () => {
      setEstado('idle');
      if (porVoz && abiertoRef.current && modoRef.current === 'voz' && (turno.seguir || (manosRef.current && !turno.borrador))) escucharRef.current();
    };
    if (turno.voz) voz.finish(alTerminar); else alTerminar();
  }, [callar, cambiar, decir]);

  const escuchar = useCallback(() => {
    if (busyRef.current || recRef.current || !abiertoRef.current) return;
    callar();
    setError(''); setOido('');
    let rec = null;
    const soltar = () => { if (recRef.current === rec) recRef.current = null; };
    setEstado('escuchando');
    rec = listen({
      onInterim: setOido,
      onFinal: (t) => { soltar(); enviar(t, true); },
      onError: (m) => { soltar(); setOido(''); setEstado('idle'); if (m) setError(m); },
    });
    recRef.current = rec;
  }, [callar, enviar]);
  escucharRef.current = escuchar;

  const cerrar = useCallback(() => {
    abiertoRef.current = false;
    soltarMicro(); callar(); abortRef.current?.abort();
    setEstado('idle'); setError(''); setAbierto(false);
  }, [callar, soltarMicro]);

  const abrir = () => {
    Speaker.unlock();
    abiertoRef.current = true;
    setAbierto(true);
    consultarAcceso();
    if (modo === 'voz' && acceso?.configured) escuchar();
  };

  const tocarOrbe = () => {
    Speaker.unlock();
    if (estado === 'escuchando') recRef.current?.stop();              // terminó de hablar
    else if (estado === 'pensando') { if (turnoRef.current?.seguir) turnoRef.current.seguir = false; abortRef.current?.abort(); }
    else if (estado === 'hablando') {
      callar();
      // Interrumpir: si la respuesta sigue llegando, se escucha apenas termine
      if (busyRef.current) { turnoRef.current.voz = false; turnoRef.current.seguir = true; setEstado('pensando'); } else { setEstado('idle'); escuchar(); }
    } else escuchar();
  };

  const cambiarModo = (m) => {
    soltarMicro(); callar(); setError('');
    if (!busyRef.current) setEstado('idle');
    setModo(m); guardar('assistant-mode', m);
  };

  const confirmar = async (d) => {
    Speaker.unlock(); soltarMicro(); callar();
    if (!busyRef.current) setEstado('idle');
    setError('');
    const hablado = modo === 'voz';
    try {
      let cuerpo = {};
      if (d.details?.ticket) { ponerDraft(d.id, { ocupado: 'Preparando el ticket…' }); cuerpo = { tickets: await prepararTickets(d.details.ticket) }; }
      ponerDraft(d.id, { ocupado: 'Registrando…' });
      const { data } = await API.post(`/assistant/drafts/${d.id}/confirm`, cuerpo);
      const nota = (data.avisos || []).join(' ');
      ponerDraft(d.id, { status: 'CONFIRMADO', ocupado: null, nota });
      if (hablado && abiertoRef.current && !busyRef.current) decir(`Listo, quedó registrado. ${nota}`, () => { setEstado('idle'); escucharRef.current(); });
    } catch (e) {
      // 400 = faltó algo antes de ejecutar: se puede volver a tocar. Con otro error el borrador ya no sirve.
      const http = e.response?.status;
      const m = e.response?.data?.error || (e.response || e.message === 'Network Error' ? 'No hubo respuesta: revisa en el panel si quedó hecho antes de repetirlo.' : e.message);
      ponerDraft(d.id, { ocupado: null, ...(http && http !== 400 ? { status: 'ERROR', nota: m } : {}) });
      setError(m);
      if (hablado && abiertoRef.current && !busyRef.current) decir(m, () => setEstado('idle'));
    }
  };

  const cancelar = async (d) => {
    ponerDraft(d.id, { ocupado: 'Cancelando…' });
    try { await API.post(`/assistant/drafts/${d.id}/cancel`); ponerDraft(d.id, { status: 'CANCELADO', ocupado: null }); }
    catch (e) { ponerDraft(d.id, { ocupado: null }); setError(e.response?.data?.error || 'No se pudo cancelar.'); }
  };

  useEffect(() => () => { abiertoRef.current = false; recRef.current?.abort(); vozRef.current?.stop(); abortRef.current?.abort(); }, []);
  useEffect(() => {
    if (!abierto) return undefined;
    const tecla = (e) => { if (e.key === 'Escape') cerrar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [abierto, cerrar]);
  useEffect(() => { if (abierto) finRef.current?.scrollIntoView({ block: 'end' }); }, [abierto, modo, mensajes, consultando]);

  const pendientes = mensajes.flatMap((m) => m.drafts || []).filter((d) => d.status === 'PENDIENTE');
  // Al llegar una tarjeta se baja hasta sus botones
  useEffect(() => { if (abierto && modo === 'voz' && pendientes.length) tarjetasRef.current?.scrollIntoView({ block: 'end' }); }, [abierto, modo, pendientes.length, estado]);

  if (!acceso?.enabled) return null;
  if (!abierto) {
    return (
      <button type="button" className={`asis-burbuja${enChats ? ' asis-alta' : ''}`} onClick={abrir} aria-label="Abrir el asistente de voz" title="Asistente de voz">
        <i className="bi bi-mic-fill"></i>
      </button>
    );
  }

  const respuesta = [...mensajes].reverse().find((m) => m.de === 'ia');
  const visibles = [...pendientes, ...(respuesta?.drafts || []).filter((d) => d.status !== 'PENDIENTE')];
  const tarjeta = (d) => <Tarjeta key={d.id} d={d} onConfirmar={confirmar} onCancelar={cancelar} />;

  return (
    <div className="asis-fondo" role="dialog" aria-modal="true" aria-label="Asistente de voz">
      <div className="asis-caja">
        <header>
          <span><i className="bi bi-stars"></i> Asistente</span>
          {acceso.remaining <= 10 && <small>Quedan {acceso.remaining} mensajes hoy</small>}
          <button type="button" onClick={cerrar} aria-label="Cerrar"><i className="bi bi-x-lg"></i></button>
        </header>

        {!acceso.configured && <div className="asis-error">Falta poner la clave de la IA en el servidor. Mientras tanto el asistente no puede responder.</div>}

        {modo === 'voz' ? (
          <div className={`asis-voz${pendientes.length ? ' asis-con-tarjeta' : ''}`}>
            <button type="button" className={`asis-orbe asis-${estado}`} onClick={tocarOrbe} disabled={!acceso.configured}
              aria-label={{ idle: 'Empezar a hablar', escuchando: 'Terminar de hablar', pensando: 'Cancelar', hablando: 'Interrumpir' }[estado]}>
              {estado === 'escuchando' || estado === 'hablando'
                ? <span className="asis-barras"><i /><i /><i /><i /><i /></span>
                : <i className={`bi ${estado === 'pensando' ? 'bi-three-dots' : 'bi-mic-fill'}`}></i>}
            </button>
            <div className="asis-estado" aria-live="polite">{(estado === 'pensando' && consultando) || ESTADOS[estado]}</div>
            {oido && <div className="asis-oido">“{oido}”</div>}
            {error && <div className="asis-error" role="alert">{error}</div>}
            {!oido && respuesta?.texto && <div className="asis-ultima"><Formato texto={respuesta.texto} /></div>}
            {!oido && !mensajes.length && estado !== 'pensando' && (
              <div className="asis-ultima asis-ideas">Prueba: «¿Cómo van las ventas de hoy?», «¿Quién tiene el 045 de la Fresa?» o «¿Qué comprobantes faltan por aprobar?»</div>
            )}
            <div ref={tarjetasRef} className="asis-tarjetas">{visibles.map(tarjeta)}</div>
          </div>
        ) : (
          <>
            <div className="asis-chat">
              {!canListen() && <div className="asis-aviso">Este navegador no permite dictar. Para hablarle usa Chrome, Edge o Safari.</div>}
              {!mensajes.length && <div className="asis-ultima asis-ideas">Pregunta por ventas, comprobantes, clientes, vendedores o la caja.</div>}
              {mensajes.map((m, i) => (m.de === 'yo' ? <div key={i} className="asis-yo">{m.texto}</div> : (
                <div key={i} className="asis-ia">
                  {m.texto ? <Formato texto={m.texto} /> : i === mensajes.length - 1 && estado === 'pensando' && <span className="asis-puntos">{consultando || 'Pensando…'}</span>}
                  {m.drafts.map(tarjeta)}
                </div>
              )))}
              {error && <div className="asis-error" role="alert">{error}</div>}
              <div ref={finRef} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); if (busyRef.current || !texto.trim()) return; enviar(texto.trim(), false); setTexto(''); }}>
              <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={2000} placeholder="Escribe tu pregunta…" aria-label="Mensaje" disabled={!acceso.configured} />
              {estado === 'pensando'
                ? <button type="button" onClick={() => abortRef.current?.abort()} aria-label="Detener"><i className="bi bi-stop-fill"></i></button>
                : <button type="submit" disabled={!texto.trim() || !acceso.configured} aria-label="Enviar"><i className="bi bi-send-fill"></i></button>}
            </form>
          </>
        )}

        <footer>
          {modo === 'voz' && (
            <label><input type="checkbox" checked={manosLibres} onChange={(e) => { setManosLibres(e.target.checked); guardar('assistant-hands-free', e.target.checked ? '1' : '0'); }} /> Conversación continua</label>
          )}
          {(modo === 'voz' || canListen()) && (
            <button type="button" onClick={() => cambiarModo(modo === 'voz' ? 'texto' : 'voz')}>{modo === 'voz' ? 'Ver chat escrito' : 'Volver a la voz'}</button>
          )}
        </footer>
      </div>
    </div>
  );
}
