// ============================================================
//  ConfigVendedoresRifa.jsx — Rifas → crear / editar rifa
//  La publicidad de cada ciudad (tres imágenes: "juega el sábado",
//  "juega mañana" y "juega hoy") y el mensaje programado a los
//  vendedores. Se guarda junto con la rifa. El programado manda la
//  publicidad sola (sin números) y una rifa nueva arranca con el último
//  mensaje y horario que se usó.
// ============================================================
import React, { useEffect, useRef, useState } from 'react';
import API from '../services/api';
import { toast } from 'react-toastify';
import { useUbicaciones } from './CampoUbicacion';

const DEMAS = '*';
const MAX_MB = 8;
const SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const VARIABLES = [['nombre', 'Nombre'], ['cuando', 'El sábado / Mañana / Hoy'], ['rifa', 'Rifa'], ['fecha', 'Fecha del sorteo'], ['precio', 'Valor del ticket'], ['precio_bs', 'Valor del ticket en Bs'], ['premio', 'Premio'], ['tasa', 'Tasa Bs'], ['tasa_pesos', 'Dólar por Zelle (pesos)'], ['tasa_efectivo', 'Dólar en efectivo (automático)'], ['tasa_bcv', 'Dólar BCV'], ['tasa_dolar', 'Bs por dólar'], ['cuentas', 'Cuentas'], ['cantidad', 'Cuántos números le quedan']];
const vacio = (c) => !c.activo && !c.mensaje && !c.fechas.length && !c.dias.length && !c.horas.length;
// Fechas como 'AAAA-MM-DD' (hora de Venezuela)
const hoyVE = () => new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
const masDias = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diaSemana = (f) => new Date(`${f}T12:00:00Z`).getUTCDay();
const corta = (f) => new Date(`${f}T12:00:00Z`).toLocaleDateString('es-VE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
function rango(desde, hasta) {
  const out = [];
  for (let f = desde; f <= hasta && out.length < 120; f = masDias(f, 1)) out.push(f);
  return out;
}

// Calendario de hoy al sorteo: se tocan los días en que sale el mensaje.
// ocupadas: { 'AAAA-MM-DD': ['Otra rifa', ...] } — días que ya tiene marcados otra rifa
function Calendario({ desde, hasta, sorteo, marcadas, ocupadas, onCambio }) {
  const meses = [];
  for (let m = desde.slice(0, 7); m <= hasta.slice(0, 7); m = masDias(`${m}-28`, 7).slice(0, 7)) meses.push(m);
  const alternar = (f) => onCambio(marcadas.includes(f) ? marcadas.filter((x) => x !== f) : [...marcadas, f].sort());
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 6 }}>
      {meses.map((m) => {
        const primero = `${m}-01`;
        const hueco = (diaSemana(primero) + 6) % 7;   // la semana empieza el lunes
        const dias = rango(primero, masDias(`${masDias(`${m}-28`, 7).slice(0, 7)}-01`, -1));
        return (
          <div key={m} style={{ flex: '1 1 250px', maxWidth: 330, background: '#fff', border: '1px solid var(--jordyn-border)', borderRadius: 12, padding: 8 }}>
            <div style={{ fontWeight: 800, fontSize: '.8rem', textAlign: 'center', marginBottom: 6 }}>
              {new Date(`${primero}T12:00:00Z`).toLocaleDateString('es-VE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/^./, (x) => x.toUpperCase())}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3 }}>
              {SEMANA.map((d) => <div key={d} style={{ fontSize: '.58rem', fontWeight: 800, color: 'var(--jordyn-muted)', textAlign: 'center' }}>{d}</div>)}
              {Array.from({ length: hueco }, (_, i) => <div key={`h${i}`} />)}
              {dias.map((f) => {
                const fuera = f < desde || f > hasta;
                const on = marcadas.includes(f);
                const otra = ocupadas[f];
                const esSorteo = f === sorteo;
                return (
                  <button key={f} type="button" disabled={fuera} onClick={() => alternar(f)} aria-pressed={on}
                    aria-label={`${corta(f)}${esSorteo ? ', día del sorteo' : ''}${otra ? `, ya lo tiene ${otra.join(' y ')}` : ''}`}
                    title={otra ? `Ya lo tiene: ${otra.join(', ')}` : esSorteo ? 'Día del sorteo' : ''}
                    style={{ position: 'relative', aspectRatio: '1 / 1', borderRadius: 8, fontSize: '.74rem', fontWeight: 800, padding: 0, cursor: fuera ? 'default' : 'pointer',
                      border: esSorteo ? '2px solid #e0a800' : `1.5px solid ${on ? 'var(--jordyn-primary)' : 'transparent'}`,
                      background: fuera ? 'transparent' : on ? 'var(--jordyn-primary)' : otra ? '#fff1e0' : 'var(--jordyn-bg2)',
                      color: fuera ? '#c9d3d3' : on ? '#fff' : 'var(--jordyn-text)' }}>
                    {Number(f.slice(8))}
                    {otra && !fuera && <span style={{ position: 'absolute', top: 2, right: 3, width: 6, height: 6, borderRadius: '50%', background: '#e67e22' }} />}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
const miniatura = (url) => (url && url.includes('/upload/') ? url.replace('/upload/', '/upload/f_auto,q_auto,c_limit,w_160/') : url);
const hora12 = (h) => new Date(`2026-01-01T${h}:00`).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit', hour12: true });
const TABLITA_VACIA = { activo: false, fechas: [], horas: [], mensaje: '' };
export const RECORDATORIO_VENDEDORES_VACIO = { activo: false, fechas: [], dias: [], horas: [], mensaje: '', tablita: TABLITA_VACIA };

// Las tres imágenes de una ciudad
const momentos = (fecha) => {
  const d = fecha ? new Date(`${fecha}T12:00:00Z`) : null;
  const dia = d ? d.toLocaleDateString('es-VE', { weekday: 'long', timeZone: 'UTC' }) : null;
  const diaMes = d ? d.toLocaleDateString('es-VE', { day: 'numeric', month: 'long', timeZone: 'UTC' }) : null;
  return [
    ['fecha', diaMes ? `Juega el ${diaMes}` : 'Juega el (fecha)…'],
    ['dia', dia ? `Juega el ${dia}` : 'Juega el día…'],
    ['manana', 'Juega mañana'],
    ['hoy', 'Juega hoy'],
  ];
};

function Imagen({ etiqueta, url, onCambio, onEjemplo }) {
  const ref = useRef();
  const [subiendo, setSubiendo] = useState(false);
  const subir = async (archivo) => {
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) { toast.error('El archivo debe ser una imagen'); return; }
    if (archivo.size > MAX_MB * 1024 * 1024) { toast.error(`La imagen pesa más de ${MAX_MB}MB`); return; }
    const fd = new FormData();
    fd.append('imagen', archivo);
    setSubiendo(true);
    try {
      const r = await API.post('/upload/decoracion', fd);
      onCambio(r.data.url);
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo subir la imagen'); }
    finally { setSubiendo(false); if (ref.current) ref.current.value = ''; }
  };
  return (
    <div style={{ flex: '1 1 0', minWidth: 0, textAlign: 'center' }}>
      <button type="button" onClick={() => ref.current?.click()} disabled={subiendo} aria-label={`Subir la imagen "${etiqueta}"`}
        style={{ width: '100%', aspectRatio: '4 / 5', borderRadius: 8, overflow: 'hidden', padding: 0, cursor: 'pointer', background: '#fff', border: `1.5px ${url ? 'solid' : 'dashed'} var(--jordyn-border2)`, color: 'var(--jordyn-primary)', fontSize: '1.2rem' }}>
        {subiendo ? <span className="jd-spinner" style={{ width: 16, height: 16, borderWidth: 2 }}></span>
          : url ? <img src={miniatura(url)} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <i className="bi bi-plus-lg"></i>}
      </button>
      <div style={{ fontSize: '.64rem', fontWeight: 700, marginTop: 3, lineHeight: 1.2 }}>{etiqueta}</div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 8, fontSize: '.62rem', fontWeight: 700 }}>
        {url && <button type="button" onClick={() => onCambio('')} style={{ border: 'none', background: 'none', padding: 0, color: '#c0392b', cursor: 'pointer' }}>Quitar</button>}
        {onEjemplo && <button type="button" onClick={onEjemplo} style={{ border: 'none', background: 'none', padding: 0, color: 'var(--jordyn-primary-d)', cursor: 'pointer' }}>Ver</button>}
      </div>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => subir(e.target.files?.[0])} />
    </div>
  );
}

// Sube UNA imagen y la pone en todas las ciudades a la vez (eliges cuál de las 4)
function SubirTodas({ fechaSorteo, onSubir }) {
  const ref = useRef();
  const [momento, setMomento] = useState('dia');
  const [subiendo, setSubiendo] = useState(false);
  const subir = async (archivo) => {
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) { toast.error('El archivo debe ser una imagen'); return; }
    if (archivo.size > MAX_MB * 1024 * 1024) { toast.error(`La imagen pesa más de ${MAX_MB}MB`); return; }
    const fd = new FormData();
    fd.append('imagen', archivo);
    setSubiendo(true);
    try {
      const r = await API.post('/upload/decoracion', fd);
      onSubir(momento, r.data.url);
      toast.success('Imagen puesta en todas las ciudades');
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo subir la imagen'); }
    finally { setSubiendo(false); if (ref.current) ref.current.value = ''; }
  };
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', margin: '2px 0 8px' }}>
      <select className="jd-input" value={momento} onChange={(e) => setMomento(e.target.value)} aria-label="Cuál imagen subir a todas las ciudades" style={{ width: 'auto', padding: '6px 8px', fontSize: '.74rem' }}>
        {momentos(fechaSorteo).map(([m, t]) => <option key={m} value={m}>{t}</option>)}
      </select>
      <button type="button" onClick={() => ref.current?.click()} disabled={subiendo} className="btn-jordyn-outline" style={{ fontSize: '.74rem', padding: '6px 12px' }}>
        {subiendo ? <span className="jd-spinner" style={{ width: 14, height: 14, borderWidth: 2 }}></span> : <><i className="bi bi-images me-1"></i>Subir esta imagen a todas las ciudades</>}
      </button>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => subir(e.target.files?.[0])} />
    </div>
  );
}

// value: { imagenes_ubicacion, recordatorio_vendedores } · onChange(cambios) · rifaId: solo al editar
// onChoques(n): cuántos envíos de esta rifa quedan a la misma hora que otro (para no dejar guardar)
export default function ConfigVendedoresRifa({ value, onChange, rifaId, fechaSorteo, onChoques }) {
  const imagenes = Array.isArray(value.imagenes_ubicacion) ? value.imagenes_ubicacion : [];
  const cfg = { ...RECORDATORIO_VENDEDORES_VACIO, ...(value.recordatorio_vendedores || {}) };
  const ubicaciones = useUbicaciones();
  const [defecto, setDefecto] = useState('');
  const [ultimo, setUltimo] = useState(null);   // lo de la última rifa configurada
  const [viejos, setViejos] = useState([]);     // plantillas anteriores del sistema
  const [otras, setOtras] = useState([]);       // días que ya tienen marcados las otras rifas
  const [listo, setListo] = useState(false);
  const [stats, setStats] = useState(null);
  const [nuevaHora, setNuevaHora] = useState('18:00');
  const [nuevaHoraT, setNuevaHoraT] = useState('08:00');
  const [ocupado, setOcupado] = useState(false);
  const [ejemplo, setEjemplo] = useState(null);
  const [telefono, setTelefono] = useState('');
  const [difMensaje, setDifMensaje] = useState('');
  const [difImagen, setDifImagen] = useState('');
  const [difConCiudad, setDifConCiudad] = useState(false);
  const refTexto = useRef();

  useEffect(() => {
    API.get('/rifas/vendedores-config/defecto')
      .then((r) => { setDefecto(r.data.mensaje || ''); setUltimo(r.data.ultimo || null); setViejos(r.data.viejos || []); setOtras(r.data.ocupadas || []); })
      .catch(() => {}).finally(() => setListo(true));
  }, []);
  // Rifa nueva: arranca con el mensaje y el horario de la última. Si ya estaba encendido
  // sin texto, se muestra el texto que se iba a enviar para poder corregirlo.
  useEffect(() => {
    if (!listo) return;
    if (!rifaId && vacio(cfg) && ultimo) onChange({ recordatorio_vendedores: { ...RECORDATORIO_VENDEDORES_VACIO, ...ultimo, mensaje: ultimo.mensaje || defecto } });
    else if (!rifaId && vacio(cfg) && defecto) onChange({ recordatorio_vendedores: { ...cfg, mensaje: defecto } });
    else if (cfg.activo && !cfg.mensaje && (ultimo?.mensaje || defecto)) onChange({ recordatorio_vendedores: { ...cfg, mensaje: ultimo?.mensaje || defecto } });
    // Quedó guardada una plantilla anterior del sistema: se muestra la de Jordyn
    else if (defecto && viejos.some((v) => v.trim() === String(cfg.mensaje || '').replace(/\r/g, '').trim())) onChange({ recordatorio_vendedores: { ...cfg, mensaje: defecto } });
  }, [listo]);
  // Configurada antes por día de la semana: se pasa a esas fechas del calendario
  useEffect(() => {
    if (!cfg.dias.length || cfg.fechas.length || !fechaSorteo) return;
    const fechas = rango(hoyVE(), String(fechaSorteo).slice(0, 10)).filter((f) => cfg.dias.includes(diaSemana(f)));
    onChange({ recordatorio_vendedores: { ...cfg, fechas, dias: [] } });
  }, [cfg.dias.length, fechaSorteo]);
  useEffect(() => {
    if (!rifaId) return;
    API.get(`/rifas/${rifaId}/vendedores-config`).then((r) => setStats(r.data)).catch(() => {});
  }, [rifaId]);

  const set = (k, v) => onChange({ recordatorio_vendedores: { ...cfg, [k]: v } });
  // Al encender sin horario: las horas de la última rifa, o las 8:00 a. m. Los días se marcan en el calendario.
  const encender = (on) => onChange({ recordatorio_vendedores: on ? {
    ...cfg, activo: true,
    horas: cfg.horas.length ? cfg.horas : (ultimo?.horas?.length ? ultimo.horas : ['08:00']),
    mensaje: cfg.mensaje || ultimo?.mensaje || defecto,
  } : { ...cfg, activo: false } });
  const filaDe = (u) => imagenes.find((x) => x.ubicacion === u) || {};
  // Precio y premio de esa ciudad (vacío = los de la rifa)
  const cambiarDato = (u, k, val) => {
    const fila = { ...filaDe(u), ubicacion: u, [k]: val };
    if (val === '' || val == null) delete fila[k];
    onChange({ imagenes_ubicacion: [...imagenes.filter((x) => x.ubicacion !== u), fila] });
  };
  const cambiarImagen = (u, momento, url) => {
    const fila = { ...filaDe(u), ubicacion: u, [momento]: url };
    if (!url) delete fila[momento];
    if (fila.imagen && momento === 'dia') delete fila.imagen;   // de cuando había una sola
    onChange({ imagenes_ubicacion: [...imagenes.filter((x) => x.ubicacion !== u), fila] });
  };
  // La misma imagen para TODAS las ciudades (y «las demás») en un solo momento, de una vez
  const subirATodas = (momento, url) => {
    const mapa = new Map(imagenes.map((x) => [x.ubicacion, x]));
    for (const u of [...ciudades, DEMAS]) {
      const fila = { ...(mapa.get(u) || {}), ubicacion: u, [momento]: url };
      if (!url) delete fila[momento];
      if (fila.imagen && momento === 'dia') delete fila.imagen;
      mapa.set(u, fila);
    }
    onChange({ imagenes_ubicacion: [...mapa.values()] });
  };
  const ciudades = [...new Set([...ubicaciones.map((u) => u.ubicacion), ...(stats?.ubicaciones || []), ...imagenes.map((x) => x.ubicacion).filter((u) => u !== DEMAS)])].sort();
  const sorteo = fechaSorteo ? String(fechaSorteo).slice(0, 10) : null;
  const desde = hoyVE();
  const hasta = sorteo && sorteo >= desde ? sorteo : masDias(desde, 45);
  const ocupadas = {};
  for (const o of otras) if (o.rifa_id !== rifaId && o.tipo !== 'tablita') for (const f of o.fechas) (ocupadas[f] ||= []).push(o.nombre);
  const dobles = cfg.fechas.filter((f) => ocupadas[f]);
  // La tablita (publicidad con los números de cada uno): su propio calendario y horas
  const tb = { ...TABLITA_VACIA, ...(cfg.tablita || {}) };
  const setTb = (k, v) => onChange({ recordatorio_vendedores: { ...cfg, tablita: { ...tb, [k]: v } } });
  const encenderTb = (on) => onChange({ recordatorio_vendedores: { ...cfg, tablita: on
    ? { ...tb, activo: true, horas: tb.horas.length ? tb.horas : ['08:00'] }
    : { ...tb, activo: false } } });

  // ── Horas ocupadas: dos envíos automáticos no pueden salir con menos de 30 minutos el mismo día
  // (de otras rifas, y en esta rifa la publicidad contra la tablita)
  const aMin = (h) => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; };
  const SEPARACION = 30;
  const horariosOtros = (tipo) => [
    ...otras.filter((o) => o.rifa_id !== rifaId).map((o) => ({ ...o, quien: `«${o.nombre}» (${o.tipo === 'tablita' ? 'tablita' : 'publicidad'})` })),
    ...(tipo === 'publicidad'
      ? (tb.activo ? [{ fechas: tb.fechas, horas: tb.horas, quien: 'la tablita de esta rifa' }] : [])
      : (cfg.activo ? [{ fechas: cfg.fechas, horas: cfg.horas, quien: 'la publicidad de esta rifa' }] : [])),
  ];
  const choque = (tipo, fecha, hora) => {
    for (const o of horariosOtros(tipo)) {
      if (!(o.fechas || []).includes(fecha)) continue;
      const h = (o.horas || []).find((x) => Math.abs(aMin(x) - aMin(hora)) < SEPARACION);
      if (h) return { fecha, hora, quien: o.quien, horaOtro: h };
    }
    return null;
  };
  const choquesDe = (tipo, fechas, horas) => fechas.flatMap((f) => horas.map((h) => choque(tipo, f, h)).filter(Boolean));
  const avisarChoque = (c) => toast.error(`A las ${hora12(c.horaOtro)} del ${corta(c.fecha)} ya sale ${c.quien}. Elige otra hora (al menos ${SEPARACION} minutos de diferencia).`, { autoClose: 6000 });
  // Horas que ya tienen otros envíos en los días marcados (para elegir otra)
  const horasOcupadas = (tipo, fechas) => {
    const m = new Map();
    for (const o of horariosOtros(tipo)) {
      if (!(o.fechas || []).some((f) => fechas.includes(f))) continue;
      for (const h of o.horas || []) m.set(h, [...new Set([...(m.get(h) || []), o.quien])]);
    }
    return [...m.entries()].sort(([a], [b]) => aMin(a) - aMin(b));
  };
  const choquesPubli = cfg.activo ? choquesDe('publicidad', cfg.fechas, cfg.horas) : [];
  const choquesTb = tb.activo ? choquesDe('tablita', tb.fechas, tb.horas) : [];
  const totalChoques = choquesPubli.length + choquesTb.length;
  useEffect(() => { onChoques?.(totalChoques); }, [totalChoques]); // eslint-disable-line

  const agregarHoraT = () => {
    if (!nuevaHoraT || tb.horas.includes(nuevaHoraT)) return;
    if (tb.horas.length >= 4) { toast.error('Máximo 4 horas al día'); return; }
    const c = choquesDe('tablita', tb.fechas, [nuevaHoraT])[0];
    if (c) { avisarChoque(c); return; }
    setTb('horas', [...tb.horas, nuevaHoraT].sort());
  };
  const agregarHora = () => {
    if (!nuevaHora || cfg.horas.includes(nuevaHora)) return;
    if (cfg.horas.length >= 4) { toast.error('Máximo 4 horas al día'); return; }
    const c = choquesDe('publicidad', cfg.fechas, [nuevaHora])[0];
    if (c) { avisarChoque(c); return; }
    set('horas', [...cfg.horas, nuevaHora].sort());
  };
  // Marcar días: un día que choca con las horas ya puestas no se marca
  const cambiarFechas = (tipo, nuevas, actuales, horas, poner) => {
    const agregadas = nuevas.filter((f) => !actuales.includes(f));
    const malos = agregadas.map((f) => horas.map((h) => choque(tipo, f, h)).find(Boolean)).filter(Boolean);
    if (malos.length === 1 && agregadas.length === 1) { avisarChoque(malos[0]); return; }
    const fuera = new Set(malos.map((m) => m.fecha));
    if (fuera.size) toast.warn(`${fuera.size} día${fuera.size === 1 ? '' : 's'} no se marcaron porque a esa hora ya sale otro envío: ${[...fuera].map(corta).join(', ')}`, { autoClose: 7000 });
    poner(nuevas.filter((f) => !fuera.has(f)));
  };
  const avisoHoras = (lista) => lista.length > 0 && (
    <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', margin: '-2px 0 8px', lineHeight: 1.5 }}>
      <b>Horas ya ocupadas esos días:</b> {lista.map(([h, quien]) => `${hora12(h)} (${quien.join(', ')})`).join(' · ')}
    </div>
  );
  const alertaChoques = (lista) => lista.length > 0 && (
    <div role="alert" style={{ fontSize: '.72rem', color: '#c0392b', fontWeight: 700, background: '#fdecea', borderRadius: 8, padding: '6px 8px', marginBottom: 8 }}>
      <i className="bi bi-exclamation-octagon-fill me-1"></i>Cambia la hora: {lista.slice(0, 4).map((c) => `${corta(c.fecha)} a las ${hora12(c.hora)} choca con ${c.quien} (${hora12(c.horaOtro)})`).join(' · ')}{lista.length > 4 ? ` y ${lista.length - 4} más` : ''}
    </div>
  );
  const insertar = (k) => {
    const el = refTexto.current;
    const actual = cfg.mensaje || defecto;
    const i = el?.selectionStart ?? actual.length;
    set('mensaje', `${actual.slice(0, i)}{${k}}${actual.slice(el?.selectionEnd ?? i)}`);
  };
  const datos = (extra) => ({ config: cfg, imagenes_ubicacion: imagenes, ...extra });

  const verEjemplo = async (ubicacion, momento) => {
    setOcupado(true);
    try { setEjemplo((await API.post(`/rifas/${rifaId}/vendedores-config/ejemplo`, datos({ ubicacion, momento }))).data); }
    catch (e) { toast.error(e.response?.data?.error || 'No se pudo crear el ejemplo'); }
    finally { setOcupado(false); }
  };
  const enviarPrueba = async () => {
    setOcupado(true);
    try {
      await API.post(`/rifas/${rifaId}/vendedores-config/prueba`, datos({ telefono, ubicacion: ciudades[0] || DEMAS }));
      toast.success('🔔 Prueba en camino a ese WhatsApp');
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo enviar la prueba'); }
    finally { setOcupado(false); }
  };

  // Difundir YA un mensaje (y/o imagen) a todos los vendedores de la rifa
  const difundir = async () => {
    if (!difMensaje.trim() && !difImagen && !difConCiudad) { toast.error('Escribe un mensaje o pon una imagen'); return; }
    if (!window.confirm('¿Enviar esto a TODOS los vendedores de la rifa ahora? Sale de a poco para no saturar WhatsApp.')) return;
    setOcupado(true);
    try {
      const r = await API.post(`/rifas/${rifaId}/vendedores-config/difundir`, { mensaje: difMensaje.trim(), imagen: difImagen || null, con_imagen_ciudad: difConCiudad });
      toast.success(`📣 En cola para ${r.data.enviados} vendedor${r.data.enviados === 1 ? '' : 'es'}${r.data.sin_telefono ? ` · ${r.data.sin_telefono} sin teléfono` : ''}`);
      setDifMensaje(''); setDifImagen(''); setDifConCiudad(false);
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo enviar'); }
    finally { setOcupado(false); }
  };

  const caja = { background: 'var(--jordyn-bg2)', border: '1px solid var(--jordyn-border)', borderRadius: 12, padding: '10px 12px', marginBottom: 10 };
  const chip = (on) => ({ border: `1.5px solid ${on ? 'var(--jordyn-primary)' : 'var(--jordyn-border2)'}`, background: on ? 'var(--jordyn-primary)' : '#fff', color: on ? '#fff' : 'var(--jordyn-text)', borderRadius: 8, padding: '5px 9px', fontSize: '.74rem', fontWeight: 700, cursor: 'pointer' });
  const fila = (u, etiqueta) => (
    <div key={u} style={{ padding: '8px 0', borderTop: '1px solid var(--jordyn-border)' }}>
      <div style={{ fontWeight: 800, fontSize: '.8rem', marginBottom: 6 }}><i className="bi bi-geo-alt-fill me-1" style={{ color: 'var(--jordyn-primary)' }}></i>{etiqueta}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, maxWidth: 300 }}>
        {momentos(fechaSorteo).map(([m, t]) => (
          <Imagen key={m} etiqueta={t} url={filaDe(u)[m] || (m === 'dia' ? filaDe(u).imagen : '')} onCambio={(url) => cambiarImagen(u, m, url)}
            onEjemplo={rifaId && !ocupado ? () => verEjemplo(u, m) : null} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, maxWidth: 420 }}>
        <input className="jd-input" type="number" inputMode="decimal" min="0" step="any" value={filaDe(u).precio ?? ''} onChange={(e) => cambiarDato(u, 'precio', e.target.value)}
          placeholder="Precio aquí (vacío = el de la rifa)" aria-label={`Precio del ticket en ${etiqueta}`} style={{ flex: '1 1 150px', padding: '6px 10px', fontSize: '.78rem' }} />
        <select className="jd-input" value={filaDe(u).moneda || 'COP'} onChange={(e) => cambiarDato(u, 'moneda', e.target.value)} aria-label={`Moneda del precio en ${etiqueta}`} style={{ flex: '0 0 100px', padding: '6px 8px', fontSize: '.78rem' }}>
          <option value="COP">pesos</option>
          <option value="USD">dólares</option>
        </select>
        <input className="jd-input" type="text" maxLength={80} value={filaDe(u).premio ?? ''} onChange={(e) => cambiarDato(u, 'premio', e.target.value)}
          placeholder="Premio aquí (ej. 2 millones)" aria-label={`Premio en ${etiqueta}`} style={{ flex: '1 1 100%', padding: '6px 10px', fontSize: '.78rem' }} />
      </div>
    </div>
  );

  return (
    <div>
      <div style={caja}>
        <div style={{ fontWeight: 800, fontSize: '.86rem' }}>Imágenes por ciudad</div>
        <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', marginBottom: 4, lineHeight: 1.4 }}>
          A cada vendedor le llega la de su ciudad, sin números (los números se mandan desde «Números por vendedor»), con el precio y el premio de su ciudad si los pones. El sistema elige sola la que toca: la de la fecha exacta una semana o más antes, la del día de la semana en los días previos, «mañana» la víspera y «hoy» el día del sorteo. Si no pones la primera, usa la del día.
        </div>
        {ciudades.length > 0 && <SubirTodas fechaSorteo={fechaSorteo} onSubir={subirATodas} />}
        {ciudades.map((u) => fila(u, u))}
        {fila(DEMAS, ciudades.length ? 'Las demás ciudades' : 'Todos los vendedores')}
        {!ciudades.length && <div style={{ fontSize: '.68rem', color: '#a07000', marginTop: 4 }}>Para separar por ciudad, ponle la ciudad a cada vendedor en Vendedores.</div>}
        {stats?.sin_ubicacion > 0 && <div style={{ fontSize: '.68rem', color: '#a07000', marginTop: 4 }}>{stats.sin_ubicacion} vendedor{stats.sin_ubicacion === 1 ? '' : 'es'} de esta rifa sin ciudad: reciben la de «las demás».</div>}
      </div>

      <div style={caja}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '.86rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={cfg.activo} onChange={(e) => encender(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--jordyn-primary)' }} />
          Enviarles la publicidad a los vendedores automáticamente
        </label>
        <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', margin: '3px 0 8px', lineHeight: 1.4 }}>Los días que marques, a esas horas, a cada vendedor de esta rifa le llega la imagen de su ciudad con este mensaje. La próxima rifa que crees arranca con este mismo mensaje y horas.</div>

        {cfg.activo && <>
          <label className="jd-label">DÍAS (TOCA EN EL CALENDARIO)</label>
          {!sorteo && <div style={{ fontSize: '.68rem', color: '#a07000', marginBottom: 6 }}>Pon la fecha del sorteo arriba para ver el calendario hasta ese día.</div>}
          <Calendario desde={desde} hasta={hasta} sorteo={sorteo} marcadas={cfg.fechas} ocupadas={ocupadas} onCambio={(f) => cambiarFechas('publicidad', f, cfg.fechas, cfg.horas, (x) => set('fechas', x))} />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: '.66rem', color: 'var(--jordyn-muted)', marginBottom: 6 }}>
            <button type="button" onClick={() => cambiarFechas('publicidad', rango(desde, hasta).filter((f) => !ocupadas[f]), cfg.fechas, cfg.horas, (x) => set('fechas', x))} style={{ ...chip(false), fontSize: '.66rem', padding: '3px 8px' }}>Todos los días libres hasta el sorteo</button>
            {cfg.fechas.length > 0 && <button type="button" onClick={() => set('fechas', [])} style={{ ...chip(false), fontSize: '.66rem', padding: '3px 8px', borderStyle: 'dashed' }}>Quitar todos</button>}
            <span><span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: '#e67e22', marginRight: 4 }} />ya lo tiene otra rifa</span>
            {sorteo && <span><span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, border: '2px solid #e0a800', marginRight: 4, verticalAlign: -1 }} />sorteo</span>}
          </div>
          {cfg.fechas.length > 0 && <div style={{ fontSize: '.7rem', marginBottom: 6 }}><b>{cfg.fechas.length} día{cfg.fechas.length === 1 ? '' : 's'}:</b> {cfg.fechas.map(corta).join(' · ')}</div>}
          {!cfg.fechas.length && <div role="alert" style={{ fontSize: '.72rem', color: '#c0392b', fontWeight: 700, marginBottom: 6 }}>Toca en el calendario los días en que sale el mensaje.</div>}
          {dobles.length > 0 && <div style={{ fontSize: '.72rem', color: '#a05a00', fontWeight: 700, background: '#fff1e0', borderRadius: 8, padding: '6px 8px', marginBottom: 8 }}>
            <i className="bi bi-exclamation-triangle-fill me-1"></i>Esos días a los vendedores les llega doble: {dobles.map((f) => `${corta(f)} (${ocupadas[f].join(', ')})`).join(' · ')}
          </div>}

          <label className="jd-label">HORAS (VENEZUELA)</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
            {cfg.horas.map((h) => (
              <span key={h} style={{ ...chip(true), cursor: 'default', display: 'inline-flex', gap: 6 }}>{hora12(h)}
                <button type="button" onClick={() => set('horas', cfg.horas.filter((x) => x !== h))} aria-label={`Quitar ${hora12(h)}`} style={{ border: 'none', background: 'none', color: '#fff', padding: 0, cursor: 'pointer' }}>×</button>
              </span>
            ))}
            <input className="jd-input" type="time" value={nuevaHora} onChange={(e) => setNuevaHora(e.target.value)} aria-label="Hora" style={{ width: 130, padding: '6px 10px' }} />
            <button type="button" onClick={agregarHora} className="btn-jordyn-outline" style={{ fontSize: '.74rem', padding: '6px 10px' }}>Agregar hora</button>
          </div>
          {!cfg.horas.length && <div role="alert" style={{ fontSize: '.72rem', color: '#c0392b', fontWeight: 700, margin: '-2px 0 8px' }}>Sin una hora no sale nada: elige la hora y toca «Agregar hora».</div>}
          {alertaChoques(choquesPubli)}
          {avisoHoras(horasOcupadas('publicidad', cfg.fechas))}

          <label className="jd-label">MENSAJE</label>
          <textarea ref={refTexto} className="jd-input" rows={9} maxLength={1500} value={cfg.mensaje} placeholder={defecto} onChange={(e) => set('mensaje', e.target.value)} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
            {VARIABLES.map(([k, t]) => <button key={k} type="button" onClick={() => insertar(k)} style={{ ...chip(false), fontSize: '.66rem', padding: '3px 7px' }}>{t}</button>)}
          </div>
          <div style={{ fontSize: '.66rem', color: 'var(--jordyn-muted)', marginTop: 4, lineHeight: 1.4 }}>
            Escríbelo como lo mandas tú; los botones ponen lo que cambia solo. «El sábado / Mañana / Hoy» se pone según el día. «Tasa Bs» es la que pongas a mano en Tasas; si no pones ninguna, sale sola (dólar colombiano ÷ dólar paralelo). Entre asteriscos va en negrita: *así*. Si escribes la palabra en MAYÚSCULAS, por ejemplo {'{CUANDO}'}, sale en mayúsculas: «EL SÁBADO».
            {defecto && cfg.mensaje !== defecto && <> <button type="button" onClick={() => set('mensaje', defecto)} style={{ border: 'none', background: 'none', padding: 0, color: 'var(--jordyn-primary-d)', fontWeight: 700, cursor: 'pointer', fontSize: 'inherit' }}>Usar la plantilla</button></>}
          </div>
        </>}

        {stats && (
          <div style={{ fontSize: '.7rem', lineHeight: 1.45, marginTop: 8, color: 'var(--jordyn-muted)' }}>
            Le llegaría a <b>{stats.con_telefono}</b> vendedor{stats.con_telefono === 1 ? '' : 'es'}.
            {stats.sin_telefono > 0 && <div style={{ color: stats.con_telefono ? '#a07000' : '#c0392b', fontWeight: 700 }}>{stats.sin_telefono} vendedor{stats.sin_telefono === 1 ? '' : 'es'} sin teléfono no {stats.sin_telefono === 1 ? 'lo recibe' : 'lo reciben'}. Ponles el teléfono en «Números por vendedor» (botón «Agregar teléfono») o en Vendedores.</div>}
            {stats.nuevos > 0 && <> <b>{stats.nuevos}</b> nunca le {stats.nuevos === 1 ? 'ha' : 'han'} escrito a este WhatsApp: {stats.nuevos === 1 ? 'sale' : 'salen'} de a poco y con tope de 30 por día. Si te escriben una vez, les llega al instante.</>}
            {!stats.conectado && <div style={{ color: '#c0392b', fontWeight: 700 }}>WhatsApp no está conectado: mientras tanto no sale nada.</div>}
            {stats.turnos.length > 0 && <div>Últimos envíos: {stats.turnos.map((t) => (t.turno.startsWith('N')
              ? `tablita ${t.turno.slice(6).replace('T', ' ')} (${t.enviados})`
              : `${t.turno.slice(5).replace('T', ' ')} (${t.enviados})`)).join(' · ')}</div>}
          </div>
        )}
      </div>

      {/* ── La tablita: publicidad con los números de cada vendedor, programada ── */}
      <div style={caja}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '.86rem', cursor: 'pointer' }}>
          <input type="checkbox" checked={tb.activo} onChange={(e) => encenderTb(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--jordyn-primary)' }} />
          Enviarles la tablita (la publicidad con SUS números) automáticamente
        </label>
        <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', margin: '3px 0 8px', lineHeight: 1.4 }}>
          Lo mismo que «Enviar a cada uno» de «Números por vendedor», pero solo: los días y a las horas que marques, a cada vendedor con teléfono le llega la imagen de su ciudad con los números que le quedan libres.
        </div>
        {tb.activo && <>
          <label className="jd-label">DÍAS DE LA TABLITA</label>
          <Calendario desde={desde} hasta={hasta} sorteo={sorteo} marcadas={tb.fechas} ocupadas={{}} onCambio={(f) => cambiarFechas('tablita', f, tb.fechas, tb.horas, (x) => setTb('fechas', x))} />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
            <button type="button" onClick={() => cambiarFechas('tablita', rango(desde, hasta), tb.fechas, tb.horas, (x) => setTb('fechas', x))} style={{ ...chip(false), fontSize: '.66rem', padding: '3px 8px' }}>Todos los días hasta el sorteo</button>
            {tb.fechas.length > 0 && <button type="button" onClick={() => setTb('fechas', [])} style={{ ...chip(false), fontSize: '.66rem', padding: '3px 8px', borderStyle: 'dashed' }}>Quitar todos</button>}
          </div>
          {tb.fechas.length > 0
            ? <div style={{ fontSize: '.7rem', marginBottom: 6 }}><b>{tb.fechas.length} día{tb.fechas.length === 1 ? '' : 's'}:</b> {tb.fechas.map(corta).join(' · ')}</div>
            : <div role="alert" style={{ fontSize: '.72rem', color: '#c0392b', fontWeight: 700, marginBottom: 6 }}>Toca en el calendario los días en que sale la tablita.</div>}
          <label className="jd-label">HORAS DE LA TABLITA (VENEZUELA)</label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
            {tb.horas.map((h) => (
              <span key={h} style={{ ...chip(true), cursor: 'default', display: 'inline-flex', gap: 6 }}>{hora12(h)}
                <button type="button" onClick={() => setTb('horas', tb.horas.filter((x) => x !== h))} aria-label={`Quitar ${hora12(h)} de la tablita`} style={{ border: 'none', background: 'none', color: '#fff', padding: 0, cursor: 'pointer' }}>×</button>
              </span>
            ))}
            <input className="jd-input" type="time" value={nuevaHoraT} onChange={(e) => setNuevaHoraT(e.target.value)} aria-label="Hora de la tablita" style={{ width: 130, padding: '6px 10px' }} />
            <button type="button" onClick={agregarHoraT} className="btn-jordyn-outline" style={{ fontSize: '.74rem', padding: '6px 10px' }}>Agregar hora</button>
          </div>
          {!tb.horas.length && <div role="alert" style={{ fontSize: '.72rem', color: '#c0392b', fontWeight: 700, margin: '-2px 0 8px' }}>Sin una hora no sale la tablita.</div>}
          {alertaChoques(choquesTb)}
          {avisoHoras(horasOcupadas('tablita', tb.fechas))}
          <label className="jd-label">TEXTO (OPCIONAL)</label>
          <textarea className="jd-input" rows={3} maxLength={900} value={tb.mensaje} onChange={(e) => setTb('mensaje', e.target.value)} placeholder="Vacío = solo la imagen, sin mensaje" />
          <div style={{ fontSize: '.66rem', color: 'var(--jordyn-muted)', marginTop: 4 }}>Si escribes algo, puedes usar las mismas palabras automáticas de arriba, como {'{CUANDO}'}, {'{tasa}'} o {'{precio}'}.</div>
        </>}
      </div>

      {rifaId && (
        <div style={caja}>
          <div style={{ fontWeight: 800, fontSize: '.8rem', marginBottom: 2 }}><i className="bi bi-megaphone-fill me-1" style={{ color: 'var(--jordyn-primary)' }}></i>Enviar un mensaje a todos los vendedores ahora</div>
          <div style={{ fontSize: '.64rem', color: 'var(--jordyn-muted)', marginBottom: 6, lineHeight: 1.4 }}>Sale ya a cada vendedor con teléfono. Puedes usar las mismas palabras automáticas (como {'{nombre}'} o {'{cuando}'}). La imagen es opcional.</div>
          <textarea className="jd-input" rows={3} maxLength={900} value={difMensaje} onChange={(e) => setDifMensaje(e.target.value)} placeholder="Escribe aquí el mensaje para todos" />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, fontSize: '.72rem', fontWeight: 600, cursor: 'pointer' }}>
            <input type="checkbox" checked={difConCiudad} onChange={(e) => setDifConCiudad(e.target.checked)} />
            Adjuntar la imagen de la rifa (la de cada sector a cada vendedor)
          </label>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
            <div style={{ width: 92, opacity: difConCiudad ? 0.4 : 1, pointerEvents: difConCiudad ? 'none' : 'auto' }}><Imagen etiqueta="Otra imagen (opcional)" url={difImagen} onCambio={setDifImagen} /></div>
            <button type="button" className="btn-jordyn" onClick={difundir} disabled={ocupado || (!difMensaje.trim() && !difImagen && !difConCiudad)} style={{ fontSize: '.78rem', padding: '8px 14px' }}><i className="bi bi-send-fill me-1"></i>Enviar a todos</button>
          </div>
        </div>
      )}

      {rifaId ? (
        <div style={caja}>
          <div style={{ fontWeight: 800, fontSize: '.8rem', marginBottom: 5 }}>Probar antes</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <input className="jd-input" type="tel" inputMode="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Tu WhatsApp: 04121234567" aria-label="Teléfono para la prueba" style={{ flex: '1 1 170px', padding: '6px 10px' }} />
            <button type="button" className="btn-jordyn-outline" onClick={enviarPrueba} disabled={ocupado || !telefono.trim()} style={{ fontSize: '.74rem', padding: '6px 10px' }}>Enviarme una prueba</button>
          </div>
          <div style={{ fontSize: '.64rem', color: 'var(--jordyn-muted)', marginTop: 4 }}>Usa lo que tienes en pantalla, aunque no hayas guardado. Toca «Ver» debajo de una imagen para ver cómo le llega a un vendedor.</div>
        </div>
      ) : (
        <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', marginBottom: 10 }}>Al guardar la rifa y asignar los vendedores, podrás ver el ejemplo y enviarte una prueba.</div>
      )}

      {ejemplo && (
        <div onClick={(e) => e.target === e.currentTarget && setEjemplo(null)} style={{ position: 'fixed', inset: 0, zIndex: 10600, background: 'rgba(8,22,22,.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 420, maxHeight: '90vh', overflowY: 'auto', padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <b style={{ fontSize: '.85rem' }}>Ejemplo: {ejemplo.vendedor}</b>
              <button type="button" onClick={() => setEjemplo(null)} aria-label="Cerrar ejemplo" style={{ border: 'none', background: 'none', fontSize: '1rem', cursor: 'pointer' }}><i className="bi bi-x-lg"></i></button>
            </div>
            {ejemplo.imagen ? <img src={ejemplo.imagen} alt={`Ejemplo de ${ejemplo.vendedor}`} style={{ width: '100%', borderRadius: 8, display: 'block' }} />
              : <div style={{ fontSize: '.74rem', color: '#a07000' }}>Sin imagen para esa ciudad ni foto de la rifa: sale solo el texto.</div>}
            <div style={{ whiteSpace: 'pre-wrap', fontSize: '.78rem', background: '#e7fbd9', borderRadius: 8, padding: 10, marginTop: 8 }}>{ejemplo.texto}</div>
          </div>
        </div>
      )}
    </div>
  );
}
