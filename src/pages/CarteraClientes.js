// ============================================================
//   CarteraClientes.js — RESUELVE TU SEMANA
//   Cartera de clientes: difusión al privado por TANDAS en orden alfabético.
//   - El sistema recuerda por dónde va (vuelta): hoy los primeros, la próxima
//     vez los siguientes, hasta cubrir todos; al terminar, vuelve a empezar.
//   - Sale por la cola anti-bloqueo (goteo + tope diario de contactos nuevos).
//   - El mensaje invita a responder y lleva línea de baja ("responde NO").
//   - Los clientes de Jordyn entran SOLOS al apartar o comprar (página, bot o
//     venta del dueño); "Traer clientes anteriores" carga el histórico sin repetir.
//   - "Enviarme una prueba" manda el mensaje solo al teléfono de Jordyn.
// ============================================================
import React, { useEffect, useState, useCallback, useRef } from 'react';
import Layout from '../components/Layout';
import API from '../services/api';
import { toast } from 'react-toastify';
import AvisoPlan from '../components/AvisoPlan';
import { esVideo, videoDe } from '../utils/publicidad';

// Variables que se llenan solas al salir cada mensaje (con su explicación)
const VARIABLES = [
  ['nombre', 'Nombre del cliente'],
  ['rifa', 'Nombre de la rifa'],
  ['premio', 'Premio'],
  ['fecha', 'Fecha del sorteo'],
  ['hora', 'Hora del sorteo'],
  ['cuando', 'Hoy / Mañana / El sábado'],
  ['precio', 'Valor del ticket'],
  ['precio_bs', 'Valor del ticket en Bs'],
  ['tasa', 'Tasa Bs'],
  ['tasa_pesos', 'Dólar por Zelle'],
  ['tasa_efectivo', 'Dólar en efectivo'],
  ['cuentas', 'Cuentas para pagar'],
  ['cantidad', 'Cuántos números quedan'],
  ['disponibles', 'Lista de números disponibles'],
];
const CLAVE_MENSAJE = 'cartera_mensaje';

const fmtFecha = (f) => {
  if (!f) return '—';
  const d = new Date(f);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-VE', { day: '2-digit', month: 'short', timeZone: 'America/Caracas' });
};

function Stat({ label, valor, color }) {
  return (
    <div style={{
      flex: '1 1 120px', background: 'var(--jordyn-bg2)', border: '1px solid var(--jordyn-border2)',
      borderRadius: 12, padding: '12px 14px', minWidth: 110,
    }}>
      <div style={{ fontSize: '1.5rem', fontWeight: 900, color: color || 'var(--jordyn-text)', lineHeight: 1 }}>{valor}</div>
      <div style={{ fontSize: '.68rem', fontWeight: 700, color: 'var(--jordyn-muted)', textTransform: 'uppercase', letterSpacing: '.5px', marginTop: 4 }}>{label}</div>
    </div>
  );
}

export default function CarteraClientes() {
  const [lista, setLista] = useState([]);
  const [q, setQ] = useState('');
  const [cargando, setCargando] = useState(true);
  const [resumen, setResumen] = useState(null);
  const [rifas, setRifas] = useState([]);

  // Formulario de envío
  const [rifaId, setRifaId] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [mensajeDefecto, setMensajeDefecto] = useState('');
  const [tamano, setTamano] = useState(25);
  const [soloCompradores, setSoloCompradores] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const mensajeRef = useRef(null);
  const [telPrueba, setTelPrueba] = useState(() => localStorage.getItem('cartera_tel_prueba') || '');
  const [probando, setProbando] = useState(false);
  const [trayendo, setTrayendo] = useState(false);

  // Alta / importación
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevoTel, setNuevoTel] = useState('');
  const [importarTexto, setImportarTexto] = useState('');
  const [importando, setImportando] = useState(false);
  const [verImportar, setVerImportar] = useState(false);

  const rifa = rifas.find((r) => r.id === rifaId) || null;

  const cargarLista = useCallback(async () => {
    try {
      const r = await API.get('/clientes', { params: { q } });
      setLista(r.data);
    } catch { toast.error('No se pudo cargar la cartera'); }
  }, [q]);

  const cargarResumen = useCallback(async () => {
    try {
      const r = await API.get('/clientes/resumen', { params: { tamano } });
      setResumen(r.data);
    } catch {}
  }, [tamano]);

  useEffect(() => {
    (async () => {
      setCargando(true);
      try {
        const [def, rifasR] = await Promise.all([
          API.get('/clientes/defecto'),
          API.get('/rifas'),
        ]);
        setMensaje(localStorage.getItem(CLAVE_MENSAJE) || def.data.mensaje);
        setMensajeDefecto(def.data.mensaje);
        setTamano(def.data.tamano || 25);
        const activas = (rifasR.data || []).filter((x) => x.activa);
        setRifas(activas);
        if (activas[0]) setRifaId(activas[0].id);
      } catch {}
      await cargarLista();
      setCargando(false);
    })();
  }, []); // eslint-disable-line

  useEffect(() => { cargarResumen(); }, [cargarResumen]);
  useEffect(() => { const t = setTimeout(cargarLista, 300); return () => clearTimeout(t); }, [cargarLista]);

  const agregar = async () => {
    if (nuevoTel.replace(/\D/g, '').length < 10) { toast.error('Teléfono no válido'); return; }
    try {
      await API.post('/clientes', { nombre: nuevoNombre, telefono: nuevoTel });
      setNuevoNombre(''); setNuevoTel('');
      toast.success('Cliente agregado');
      cargarLista(); cargarResumen();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo agregar'); }
  };

  const importar = async () => {
    if (!importarTexto.trim()) return;
    setImportando(true);
    try {
      const r = await API.post('/clientes/importar', { texto: importarTexto });
      toast.success(`${r.data.agregados} agregados · ${r.data.repetidos} repetidos · ${r.data.invalidos} inválidos`);
      setImportarTexto(''); setVerImportar(false);
      cargarLista(); cargarResumen();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo importar'); }
    setImportando(false);
  };

  const editar = async (id, cambios) => {
    try {
      await API.put(`/clientes/${id}`, cambios);
      cargarLista(); cargarResumen();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo guardar'); }
  };

  const eliminar = async (id, nombre) => {
    if (!window.confirm(`¿Eliminar a ${nombre || 'este cliente'} de la cartera?`)) return;
    try {
      await API.delete(`/clientes/${id}`);
      cargarLista(); cargarResumen();
    } catch { toast.error('No se pudo eliminar'); }
  };

  const traerHistorico = async () => {
    if (!window.confirm('Se van a traer a la cartera todos los que han apartado o comprado contigo (página, bot y tus ventas del panel). No se repiten los que ya están. ¿Continuar?')) return;
    setTrayendo(true);
    try {
      const r = await API.post('/clientes/traer-historico');
      toast.success(`${r.data.nuevos} clientes nuevos · ${r.data.actualizados} ya estaban (actualizados)`);
      cargarLista(); cargarResumen();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudieron traer los clientes'); }
    setTrayendo(false);
  };

  const usaDisponibles = /\{disponibles\}/i.test(mensaje);
  const usaRifa = /\{(?!nombre\})\w+\}/i.test(mensaje);

  // Lo que escribe Jordyn se queda guardado para la próxima vez
  useEffect(() => { if (mensaje) localStorage.setItem(CLAVE_MENSAJE, mensaje); }, [mensaje]);

  // Pone la variable donde está el cursor
  const insertarVariable = (v) => {
    const ta = mensajeRef.current;
    const texto = v === 'disponibles' ? '\n🔢 *Números disponibles:*\n{disponibles}' : `{${v}}`;
    if (!ta) { setMensaje((m) => m + texto); return; }
    const ini = ta.selectionStart ?? mensaje.length;
    const fin = ta.selectionEnd ?? mensaje.length;
    setMensaje(mensaje.slice(0, ini) + texto + mensaje.slice(fin));
    setTimeout(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = ini + texto.length; }, 0);
  };

  const enviarPrueba = async () => {
    if (telPrueba.replace(/\D/g, '').length < 10) { toast.error('Escribe tu teléfono para la prueba'); return; }
    if (!mensaje.trim() && !rifa) { toast.error('Escribe un mensaje o elige una rifa'); return; }
    if (usaRifa && !rifa) { toast.error('Elige la rifa: el mensaje usa datos de la rifa'); return; }
    setProbando(true);
    try {
      localStorage.setItem('cartera_tel_prueba', telPrueba);
      await API.post('/clientes/prueba', {
        telefono: telPrueba,
        mensaje,
        imagen_url: rifa?.imagen_url || null,
        rifa_id: rifa?.id || null,
        rifa_nombre: rifa?.nombre || '',
      });
      toast.success('Prueba en cola: te llega en un momento a tu WhatsApp');
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo enviar la prueba'); }
    setProbando(false);
  };

  const enviarTanda = async () => {
    if (!resumen?.conectado) { toast.error('WhatsApp no está conectado'); return; }
    if (!mensaje.trim() && !rifa) { toast.error('Escribe un mensaje o elige una rifa'); return; }
    if (usaRifa && !rifa) { toast.error('Elige la rifa: el mensaje usa datos de la rifa'); return; }
    const cuantos = Math.min(resumen?.proxima_tanda?.length || 0, tamano);
    if (!cuantos) { toast.info('No hay clientes a quién enviar en esta vuelta'); return; }
    if (!window.confirm(`Se va a enviar a ${cuantos} cliente(s) de la vuelta #${resumen?.vuelta}. Van a goteo por la cola anti-bloqueo. ¿Continuar?`)) return;
    setEnviando(true);
    try {
      const r = await API.post('/clientes/enviar-tanda', {
        mensaje,
        imagen_url: rifa?.imagen_url || null,
        rifa_id: rifa?.id || null,
        rifa_nombre: rifa?.nombre || '',
        tamano,
        solo_compradores: soloCompradores,
      });
      toast.success(`Tanda en cola: ${r.data.enviados} cliente(s). Faltan ${r.data.restantes} en esta vuelta.`);
      cargarLista(); cargarResumen();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo enviar'); }
    setEnviando(false);
  };

  const inputStyle = {
    width: '100%', padding: '9px 11px', borderRadius: 8, fontSize: '.85rem',
    background: 'var(--jordyn-bg)', border: '1px solid var(--jordyn-border2)', color: 'var(--jordyn-text)',
  };

  return (
    <Layout title="Cartera de clientes">
      <div style={{ padding: '0 clamp(12px, 3vw, 28px) 40px', maxWidth: 1100, margin: '0 auto' }}>
        <AvisoPlan />

        {/* ── Resumen ── */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
          <Stat label="Clientes" valor={resumen?.total ?? '—'} />
          <Stat label="Activos" valor={resumen?.activos ?? '—'} color="var(--jordyn-primary)" />
          <Stat label="Faltan en esta vuelta" valor={resumen?.pendientes_vuelta ?? '—'} color="#f0a500" />
          <Stat label="Vuelta Nº" valor={resumen?.vuelta ?? '—'} />
          <Stat label="De baja" valor={resumen?.de_baja ?? '—'} color="#e5484d" />
        </div>

        {/* ── Enviar tanda ── */}
        <div style={{
          background: 'linear-gradient(135deg, rgba(10,191,188,0.08), rgba(10,191,188,0.02))',
          border: '1px solid var(--jordyn-border2)', borderRadius: 16, padding: 18, marginBottom: 22,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <i className="bi bi-send-fill" style={{ color: 'var(--jordyn-primary)', fontSize: '1.1rem' }}></i>
            <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--jordyn-text)' }}>Enviar la próxima tanda</h3>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 12 }}>
            <div>
              <label style={{ fontSize: '.72rem', fontWeight: 700, color: 'var(--jordyn-muted)' }}>RIFA (va con su foto o video principal)</label>
              <select value={rifaId} onChange={(e) => setRifaId(e.target.value)} style={inputStyle}>
                <option value="">— Sin foto ni video (solo texto) —</option>
                {rifas.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
              </select>
              {/* Lo que le va a llegar al cliente junto con el mensaje */}
              {rifa && (rifa.imagen_url ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                  {esVideo(videoDe(rifa.imagen_url))
                    ? <video key={rifa.imagen_url} src={videoDe(rifa.imagen_url)} poster={rifa.imagen_url} controls playsInline preload="none" style={{ width: 130, maxHeight: 190, borderRadius: 8, background: '#000', display: 'block' }} />
                    : <img src={rifa.imagen_url} alt={rifa.nombre} style={{ width: 90, maxHeight: 120, objectFit: 'contain', borderRadius: 8, display: 'block' }} />}
                  <span style={{ fontSize: '.72rem', color: 'var(--jordyn-muted)' }}>
                    {esVideo(videoDe(rifa.imagen_url)) ? '🎬 Se envía este video con el mensaje' : '📷 Se envía esta foto con el mensaje'}
                  </span>
                </div>
              ) : <div style={{ fontSize: '.72rem', color: 'var(--jordyn-muted)', marginTop: 6 }}>Esta rifa no tiene foto ni video: sale solo el texto.</div>)}
            </div>
            <div>
              <label style={{ fontSize: '.72rem', fontWeight: 700, color: 'var(--jordyn-muted)' }}>CLIENTES POR TANDA</label>
              <input type="number" min={1} max={50} value={tamano}
                onChange={(e) => setTamano(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} style={inputStyle} />
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: '.72rem', fontWeight: 700, color: 'var(--jordyn-muted)' }}>MENSAJE · toca un dato para agregarlo donde está el cursor</label>
            <textarea ref={mensajeRef} value={mensaje} onChange={(e) => setMensaje(e.target.value)} rows={9}
              style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {VARIABLES.map(([v, desc]) => {
                const puesta = new RegExp(`\\{${v}\\}`, 'i').test(mensaje);
                return (
                  <button key={v} type="button" onClick={() => insertarVariable(v)} title={`{${v}}`}
                    disabled={v === 'disponibles' && usaDisponibles}
                    style={{
                      padding: '3px 10px', borderRadius: 20, fontSize: '.7rem', fontWeight: 700, cursor: 'pointer',
                      border: `1px solid ${puesta ? 'var(--jordyn-primary)' : 'var(--jordyn-border2)'}`,
                      background: puesta ? 'rgba(10,191,188,.12)' : 'var(--jordyn-bg)',
                      color: puesta ? 'var(--jordyn-primary)' : 'var(--jordyn-text)',
                    }}>
                    {puesta && <i className="bi bi-check-lg me-1"></i>}{desc}
                  </button>
                );
              })}
              {mensajeDefecto && mensaje !== mensajeDefecto && (
                <button type="button" onClick={() => setMensaje(mensajeDefecto)}
                  style={{ padding: '3px 10px', borderRadius: 20, fontSize: '.7rem', fontWeight: 700, cursor: 'pointer',
                    border: '1px dashed var(--jordyn-border2)', background: 'transparent', color: 'var(--jordyn-muted)' }}>
                  <i className="bi bi-arrow-counterclockwise me-1"></i>Mensaje original
                </button>
              )}
            </div>
            <div style={{ fontSize: '.7rem', color: 'var(--jordyn-muted)', marginTop: 6 }}>
              <i className="bi bi-magic"></i> Los datos salen solos de la rifa elegida y se ponen al momento de salir cada mensaje (los números disponibles, igual que en la página). Usa «Enviarme una prueba» para ver cómo queda.
            </div>
            <div style={{ fontSize: '.7rem', color: 'var(--jordyn-muted)', marginTop: 4 }}>
              <i className="bi bi-info-circle"></i> Se le agrega automáticamente: <i>«Responde NO si no quieres recibir más información.»</i>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '.8rem', color: 'var(--jordyn-text)', marginBottom: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={soloCompradores} onChange={(e) => setSoloCompradores(e.target.checked)} />
            Enviar solo a los que ya compraron ({resumen?.compradores ?? 0})
          </label>

          {/* A quién le toca */}
          {resumen?.proxima_tanda?.length > 0 && (
            <div style={{
              background: 'var(--jordyn-bg)', border: '1px solid var(--jordyn-border2)', borderRadius: 10,
              padding: '10px 12px', marginBottom: 12,
            }}>
              <div style={{ fontSize: '.72rem', fontWeight: 700, color: 'var(--jordyn-muted)', marginBottom: 6 }}>
                LE TOCA A ESTA TANDA ({resumen.proxima_tanda.length}):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {resumen.proxima_tanda.map((c, i) => (
                  <span key={i} style={{
                    padding: '2px 9px', borderRadius: 20, fontSize: '.72rem', fontWeight: 600,
                    background: 'var(--jordyn-bg2)', border: '1px solid var(--jordyn-border2)', color: 'var(--jordyn-text)',
                  }}>{c.nombre || c.telefono}</span>
                ))}
              </div>
            </div>
          )}

          {!resumen?.conectado && (
            <div style={{ fontSize: '.78rem', color: '#e5484d', marginBottom: 10, fontWeight: 600 }}>
              <i className="bi bi-exclamation-triangle-fill"></i> WhatsApp no está conectado.
            </div>
          )}

          {/* Prueba: solo a mi número */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
            <div style={{ flex: '1 1 180px' }}>
              <label style={{ fontSize: '.72rem', fontWeight: 700, color: 'var(--jordyn-muted)' }}>PROBAR PRIMERO · TU TELÉFONO</label>
              <input value={telPrueba} onChange={(e) => setTelPrueba(e.target.value)} placeholder="Ej: 04121234567" style={inputStyle} />
            </div>
            <button onClick={enviarPrueba} disabled={probando || !resumen?.conectado}
              className="btn-jordyn-outline" style={{ padding: '9px 14px', fontWeight: 700, flexShrink: 0 }}>
              {probando ? 'Enviando…' : <><i className="bi bi-phone me-1"></i> Enviarme una prueba</>}
            </button>
          </div>
          <div style={{ fontSize: '.7rem', color: 'var(--jordyn-muted)', marginTop: -6, marginBottom: 12 }}>
            La prueba te llega solo a ti, tal cual la vería el cliente. No cuenta como tanda.
          </div>

          <button onClick={enviarTanda} disabled={enviando || !resumen?.conectado}
            className="btn-jordyn" style={{ width: '100%', padding: '11px', fontSize: '.9rem', fontWeight: 800 }}>
            {enviando ? 'Encolando…' : <><i className="bi bi-send-fill me-1"></i> Enviar tanda (vuelta #{resumen?.vuelta ?? '—'})</>}
          </button>
        </div>

        {/* ── Agregar / importar ── */}
        <div style={{ background: 'var(--jordyn-bg2)', border: '1px solid var(--jordyn-border2)', borderRadius: 14, padding: 16, marginBottom: 18 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ fontSize: '.78rem', color: 'var(--jordyn-muted)', flex: '1 1 260px' }}>
              <i className="bi bi-magic" style={{ color: 'var(--jordyn-primary)' }}></i> Quien aparta o compra contigo (página, bot o tus ventas) <b>entra solo</b> a la cartera, sin repetirse. Los clientes de los vendedores no entran.
            </div>
            <button onClick={traerHistorico} disabled={trayendo} className="btn-jordyn" style={{ padding: '9px 14px', fontWeight: 700, flexShrink: 0 }}>
              {trayendo ? 'Trayendo…' : <><i className="bi bi-clock-history me-1"></i> Traer clientes anteriores</>}
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div style={{ flex: '2 1 160px' }}>
              <label style={{ fontSize: '.7rem', fontWeight: 700, color: 'var(--jordyn-muted)' }}>NOMBRE</label>
              <input value={nuevoNombre} onChange={(e) => setNuevoNombre(e.target.value)} placeholder="Nombre del cliente" style={inputStyle} />
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <label style={{ fontSize: '.7rem', fontWeight: 700, color: 'var(--jordyn-muted)' }}>TELÉFONO</label>
              <input value={nuevoTel} onChange={(e) => setNuevoTel(e.target.value)} placeholder="Ej: 04121234567" style={inputStyle}
                onKeyDown={(e) => e.key === 'Enter' && agregar()} />
            </div>
            <button onClick={agregar} className="btn-jordyn" style={{ padding: '9px 16px', fontWeight: 700, flexShrink: 0 }}>
              <i className="bi bi-plus-lg"></i> Agregar
            </button>
            <button onClick={() => setVerImportar((v) => !v)} className="btn-jordyn-outline" style={{ padding: '9px 14px', fontWeight: 700, flexShrink: 0 }}>
              <i className="bi bi-upload"></i> Importar lista
            </button>
          </div>

          {verImportar && (
            <div style={{ marginTop: 12 }}>
              <label style={{ fontSize: '.7rem', fontWeight: 700, color: 'var(--jordyn-muted)' }}>
                UN CLIENTE POR LÍNEA · «Nombre, teléfono» o solo el teléfono
              </label>
              <textarea value={importarTexto} onChange={(e) => setImportarTexto(e.target.value)} rows={5}
                placeholder={'María Pérez, 04121234567\nJosé, 04249876543\n04141112233'}
                style={{ ...inputStyle, resize: 'vertical', fontFamily: 'monospace' }} />
              <button onClick={importar} disabled={importando} className="btn-jordyn" style={{ marginTop: 8, padding: '8px 16px', fontWeight: 700 }}>
                {importando ? 'Importando…' : 'Importar'}
              </button>
            </div>
          )}
        </div>

        {/* ── Lista ── */}
        <div style={{ marginBottom: 10 }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Buscar por nombre, teléfono o cédula…"
            style={{ ...inputStyle, maxWidth: 320 }} />
        </div>

        {cargando ? (
          <div style={{ textAlign: 'center', padding: 40 }}><div className="jd-spinner" /></div>
        ) : lista.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--jordyn-muted)' }}>
            <i className="bi bi-people" style={{ fontSize: '2rem', display: 'block', marginBottom: 8 }}></i>
            No hay clientes todavía. Usa «Traer clientes anteriores» o agrégalos arriba.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {lista.map((c) => (
              <div key={c.id} style={{
                display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
                background: 'var(--jordyn-bg2)', border: '1px solid var(--jordyn-border2)', borderRadius: 10,
                opacity: c.activo ? 1 : 0.55,
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '.88rem', color: 'var(--jordyn-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.nombre || <span style={{ color: 'var(--jordyn-muted)', fontStyle: 'italic' }}>(sin nombre)</span>}
                    {c.comprador && <span style={{ marginLeft: 8, fontSize: '.62rem', fontWeight: 800, color: '#30a46c', background: 'rgba(48,164,108,.12)', padding: '1px 7px', borderRadius: 20 }}>COMPRÓ</span>}
                    {!c.activo && <span style={{ marginLeft: 8, fontSize: '.62rem', fontWeight: 800, color: '#e5484d' }}>DE BAJA</span>}
                  </div>
                  <div style={{ fontSize: '.74rem', color: 'var(--jordyn-muted)' }}>
                    {c.telefono}{c.cedula ? ` · C.I. ${c.cedula}` : ''} · último envío: {fmtFecha(c.ultimo_envio_at)}
                  </div>
                  {(c.rifas > 0 || c.ultima_compra_at) && (
                    <div style={{ fontSize: '.72rem', color: 'var(--jordyn-muted)' }}>
                      <i className="bi bi-ticket-perforated"></i> {c.rifas} rifa{c.rifas === 1 ? '' : 's'} · {c.numeros} número{c.numeros === 1 ? '' : 's'} pagado{c.numeros === 1 ? '' : 's'}
                      {c.ultima_compra_at && <> · última: {fmtFecha(c.ultima_compra_at)}{c.ultima_rifa ? ` (${c.ultima_rifa})` : ''}</>}
                    </div>
                  )}
                </div>
                <button onClick={() => editar(c.id, { comprador: !c.comprador })} title="Marcar que ya compró"
                  className="btn-jordyn-outline" style={{ padding: '5px 9px', fontSize: '.72rem', flexShrink: 0 }}>
                  <i className={`bi ${c.comprador ? 'bi-star-fill' : 'bi-star'}`}></i>
                </button>
                <button onClick={() => editar(c.id, { activo: !c.activo })} title={c.activo ? 'Dar de baja' : 'Reactivar'}
                  className="btn-jordyn-outline" style={{ padding: '5px 9px', fontSize: '.72rem', flexShrink: 0 }}>
                  <i className={`bi ${c.activo ? 'bi-bell-slash' : 'bi-bell'}`}></i>
                </button>
                <button onClick={() => eliminar(c.id, c.nombre)} title="Eliminar"
                  className="btn-jordyn-outline" style={{ padding: '5px 9px', fontSize: '.72rem', color: '#e5484d', flexShrink: 0 }}>
                  <i className="bi bi-trash"></i>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
