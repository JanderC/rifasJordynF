// ============================================================
//   GestionRifas.js — RIFAS JORDYN
//   CAMBIOS v3:
//   - SelectorCategoria con selección individual de vendedores.
//   - Checkboxes por vendedor: se puede incluir/excluir de la rifa.
//   - checkbox maestro con estado indeterminado.
//   - El payload solo incluye los vendedores seleccionados.
//   - Series A y B mostradas por separado en rifas simultáneas.
//   - Monto pendiente calculado solo para vendedores seleccionados.
// ============================================================
import React, { useEffect, useState, useCallback, useRef } from 'react';
import Layout from '../components/Layout';
import API from '../services/api';
import { toast } from 'react-toastify';
import { TicketPreview, printTickets } from '../components/Ticket';
import TicketEditable from '../components/TicketEditable';
import { DEFAULT_DESIGN } from '../components/Ticket';
import { useAuth } from '../context/AuthContext';
import { generarImagenVendedor } from '../utils/imagenVendedor';
import { ACEPTA, esVideo, portadaDe, subirPublicidad, videoDe } from '../utils/publicidad';
import ConfigVendedoresRifa, { RECORDATORIO_VENDEDORES_VACIO } from '../components/ConfigVendedoresRifa';
import { useUbicaciones } from '../components/CampoUbicacion';

/* ─── Loterías ─── */
const LOTERIAS = [
  { grupo: 'Colombia', items: [
    'Pijao de Oro','Cafeterito','Super Astro Sol','Super Astro Luna',
  ]},
  { grupo: 'Venezuela', items: [
    'Lotería del Táchira','Lotería de Mérida','Lotería del Zulia', 'Supergana',
  ]},
  { grupo: 'Otra', items: ['Otra lotería / referencia propia'] },
];

const emptyForm = {
  nombre: '', descripcion: '', premio: '', precio: '', precio_display: '', moneda: 'COP',
  premio_secundario: '', premio_secundario_display: '',
  fecha_sorteo: '', hora_sorteo: '', loteria_ref: '', tipo: 'sencilla', cifras: 3, imagen_base64: '',
  ticket_template_id: null,
  ofertas: [],
  categoria_seleccionada_id: null,
  // Venta en línea
  imagenes: [],                    // fotos adicionales (URLs ya subidas); la principal es imagen_base64
  publicada: true,                 // sale en la página del cliente y la ofrece el bot
  premio_segundo: '',              // 2.º premio (opcional)
  premio_tercero: '',              // 3.er premio (opcional)
  premios_extra: [],               // premios especiales [{ nombre, detalle, requisito, fecha_sorteo }]
  pago_diferido: false,            // se puede apartar sin pagar
  diferido_limite_horas: 3,        // se paga hasta X horas antes del sorteo
  diferido_max_numeros: 10,        // tope de números sin pagar por persona
  venta_minima: 1,                 // números que hay que llevar, como mínimo, en cada compra en línea
  recordatorios_programados: [],   // días y horas (Venezuela) en que el bot recuerda el pago: 'AAAA-MM-DDTHH:mm'
  // Vendedores: imágenes de cada ciudad (juega el día / mañana / hoy) y el envío programado
  imagenes_ubicacion: [],
  recordatorio_vendedores: RECORDATORIO_VENDEDORES_VACIO,
  tickets_ubicacion: [],           // diseño de ticket de cada ciudad, para imprimir: [{ ubicacion, template_id }]
};

// Momento ISO ↔ valor de <input type="datetime-local"> en hora de Venezuela (UTC-4, sin cambio de hora)
const isoAHoraVE = (iso) => { const t = new Date(iso).getTime(); return Number.isFinite(t) ? new Date(t - 4 * 3600000).toISOString().slice(0, 16) : ''; };
const horaVEAIso = (v) => { const d = new Date(`${v}:00-04:00`); return isNaN(d.getTime()) ? null : d.toISOString(); };

const fmtCOP = v =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(v || 0);
const parseCOP = str => parseInt(str.replace(/\D/g, '') || '0');
// Rifas en dólares: admiten decimales y se muestran en USD
const parseMonto = (str, moneda) => (moneda === 'USD' ? parseFloat(String(str).replace(',', '.').replace(/[^\d.]/g, '')) || 0 : parseCOP(String(str)));
const fmtMonto = (v, moneda) => (moneda === 'USD' ? `$${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 }).format(Number(v) || 0)} USD` : fmtCOP(v));
const fileToBase64 = file => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = rej;
  r.readAsDataURL(file);
});

const parseFecha = (f) => {
  if (!f) return null;
  const s = String(f).replace(' ', 'T');
  // Si viene como "YYYY-MM-DD" puro → construir en hora local
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0); // mediodía local, sin riesgo
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
};
const fmtF = f => {
  const d = parseFecha(f);
  if (!d) return 'Sin fecha';
  return d.toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'America/Caracas' });
};
const fmtHora = f => {
  const d = parseFecha(f);
  if (!d) return null;
  return d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'America/Caracas' });
};

// Formatea el campo TIME (hora_sorteo) que viene como "22:00:00" → "10:00 PM"
const fmtHoraSorteo = (h) => {
  if (!h) return null;
  const s = String(h).slice(0, 5); // "22:00"
  const [hh, mm] = s.split(':').map(Number);
  if (isNaN(hh) || isNaN(mm)) return null;
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const hh12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${String(hh12).padStart(2,'0')}:${String(mm).padStart(2,'0')} ${ampm}`;
};

/* ─── Estados del grid ─── */
const ESTADO_GRID = {
  libre:           { color: '#059669', bg: 'rgba(6,214,160,0.10)',  border: 'rgba(6,214,160,0.25)',  icon: '✓', label: 'LIBRE' },
  parcial_vendido: { color: '#b37700', bg: 'rgba(240,165,0,0.12)',  border: 'rgba(240,165,0,0.28)',  icon: '½', label: '1 VENTA' },
  parcial_agotado: { color: '#c0303a', bg: 'rgba(230,57,70,0.12)',  border: 'rgba(230,57,70,0.30)',  icon: '⚡', label: 'SEMI AGOT.' },
  agotado_total:   { color: '#e63946', bg: 'rgba(230,57,70,0.22)',  border: 'rgba(230,57,70,0.45)',  icon: '✗', label: 'AGOTADO' },
  sin_asignar:     { color: '#6b9090', bg: 'rgba(10,191,188,0.06)', border: 'rgba(10,191,188,0.18)', icon: '·', label: 'SIN ASIGNAR' },
  reservado:       { color: '#7c3aed', bg: 'rgba(124,58,237,0.08)', border: 'rgba(124,58,237,0.25)', icon: '🔒', label: 'RESERVADO' },
};
const EST_RIFA_MODAL = {
  disponible: { color: '#059669', icon: '✓', label: 'DISPONIBLE' },
  vendido_1:  { color: '#b37700', icon: '½', label: '1 DE 2 VENDIDO' },
  agotado:    { color: '#e63946', icon: '✗', label: 'AGOTADO' },
};

/* ════════════════════════════════════════════════════════════
   EDITOR DE OFERTAS
════════════════════════════════════════════════════════════ */
function EditorOfertas({ ofertas = [], onChange, precioBase = 0, moneda = 'COP' }) {
  const fmtCOP = (v) => fmtMonto(v, moneda);
  const parseCOP = (v) => parseMonto(v, moneda);
  const [nuevaCant,   setNuevaCant]   = useState('');
  const [nuevoPrecio, setNuevoPrecio] = useState('');
  const [nuevaEtiq,   setNuevaEtiq]   = useState('');
  const [error,       setError]       = useState('');

  const agregarOferta = () => {
    setError('');
    const cant   = parseInt(nuevaCant);
    const precio = parseCOP(nuevoPrecio);
    if (!cant || cant < 2)      { setError('La cantidad mínima es 2'); return; }
    if (!precio || precio <= 0) { setError('El precio debe ser mayor a 0'); return; }
    if (precio >= precioBase * cant && precioBase > 0) {
      setError(`El precio de oferta (${fmtCOP(precio)}) debe ser menor que el precio normal (${fmtCOP(precioBase * cant)})`);
      return;
    }
    if (ofertas.find(o => o.cantidad === cant)) { setError(`Ya existe una oferta para ${cant} números`); return; }
    onChange([...ofertas, { cantidad: cant, precio_total: precio, etiqueta: nuevaEtiq.trim() || `Pack ${cant}` }].sort((a, b) => a.cantidad - b.cantidad));
    setNuevaCant(''); setNuevoPrecio(''); setNuevaEtiq('');
  };

  const eliminarOferta = (cant) => onChange(ofertas.filter(o => o.cantidad !== cant));
  const editarEtiqueta = (cant, val) => onChange(ofertas.map(o => o.cantidad === cant ? { ...o, etiqueta: val } : o));
  const descuento = (o) => {
    if (!precioBase) return null;
    const normal = precioBase * o.cantidad;
    return { pct: Math.round((1 - o.precio_total / normal) * 100), ahorras: normal - o.precio_total };
  };

  return (
    <div style={{ marginTop: 4 }}>
      {ofertas.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '16px', background: 'var(--jordyn-bg2)', borderRadius: 10, border: '1px dashed var(--jordyn-border)', color: 'var(--jordyn-muted)', fontSize: '.78rem', marginBottom: 12 }}>
          Sin ofertas configuradas — los clientes pagarán el precio unitario siempre.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
          {ofertas.map(o => {
            const desc = descuento(o);
            return (
              <div key={o.cantidad} style={{ background: 'rgba(10,191,188,.05)', border: '1.5px solid rgba(10,191,188,.25)', borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ background: 'var(--jordyn-primary)', color: '#fff', borderRadius: 8, padding: '4px 10px', fontWeight: 900, fontSize: '.85rem', flexShrink: 0 }}>×{o.cantidad}</div>
                <input value={o.etiqueta} onChange={e => editarEtiqueta(o.cantidad, e.target.value)}
                  style={{ flex: '1 1 110px', minWidth: 80, border: '1px solid var(--jordyn-border)', borderRadius: 7, padding: '5px 9px', fontSize: '.8rem', fontFamily: 'var(--jordyn-font)', color: 'var(--jordyn-text)', background: '#fff' }}
                  placeholder="Nombre de la oferta" />
                <div style={{ flexShrink: 0, textAlign: 'right' }}>
                  <div style={{ fontWeight: 800, color: 'var(--jordyn-primary)', fontSize: '.88rem' }}>{fmtCOP(o.precio_total)}</div>
                  {desc && <div style={{ fontSize: '.62rem', color: 'var(--jordyn-muted)' }}>Ahorra {fmtCOP(desc.ahorras)} · <span style={{ color: '#059669', fontWeight: 700 }}>−{desc.pct}%</span></div>}
                  {precioBase > 0 && <div style={{ fontSize: '.58rem', color: 'var(--jordyn-muted)', textDecoration: 'line-through' }}>Normal: {fmtCOP(precioBase * o.cantidad)}</div>}
                </div>
                <button type="button" onClick={() => eliminarOferta(o.cantidad)} style={{ background: 'rgba(230,57,70,.08)', border: '1px solid rgba(230,57,70,.3)', color: '#e63946', borderRadius: 7, padding: '4px 8px', cursor: 'pointer', fontSize: '.75rem', flexShrink: 0 }}>
                  <i className="bi bi-trash3"></i>
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ background: 'var(--jordyn-bg2)', borderRadius: 10, padding: '12px 14px', border: '1px solid var(--jordyn-border)' }}>
        <div style={{ fontSize: '.68rem', fontWeight: 700, color: 'var(--jordyn-muted)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 10 }}>
          <i className="bi bi-plus-circle-fill me-1" style={{ color: 'var(--jordyn-primary)' }}></i>Agregar oferta
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '90px 1fr 1fr auto', gap: 8, alignItems: 'end' }}>
          <div>
            <label className="jd-label" style={{ fontSize: '.6rem' }}>CANT. MÍNIMA</label>
            <input className="jd-input" type="number" min="2" max="50" value={nuevaCant} onChange={e => setNuevaCant(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), agregarOferta())} placeholder="3" style={{ textAlign: 'center', fontWeight: 800, fontSize: '1rem' }} />
          </div>
          <div>
            <label className="jd-label" style={{ fontSize: '.6rem' }}>PRECIO TOTAL</label>
            <input className="jd-input" value={nuevoPrecio} onChange={e => setNuevoPrecio(e.target.value)}
              onFocus={() => setNuevoPrecio(nuevoPrecio ? String(parseCOP(nuevoPrecio)) : '')}
              onBlur={() => nuevoPrecio && setNuevoPrecio(fmtCOP(parseCOP(nuevoPrecio)))}
              onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), agregarOferta())}
              placeholder="$25.000" style={{ fontWeight: 700 }} />
          </div>
          <div>
            <label className="jd-label" style={{ fontSize: '.6rem' }}>NOMBRE (opc.)</label>
            <input className="jd-input" value={nuevaEtiq} onChange={e => setNuevaEtiq(e.target.value)} onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), agregarOferta())} placeholder="Pack Ahorro" />
          </div>
          <button type="button" onClick={agregarOferta} className="btn-jordyn" style={{ padding: '10px 14px', fontSize: '.8rem', height: 44, alignSelf: 'end' }}>
            <i className="bi bi-plus-lg"></i>
          </button>
        </div>
        {nuevaCant && nuevoPrecio && precioBase > 0 && (() => {
          const cant = parseInt(nuevaCant), prec = parseCOP(nuevoPrecio);
          if (!cant || !prec) return null;
          const normal = precioBase * cant, pct = Math.round((1 - prec / normal) * 100), ahorras = normal - prec;
          return (
            <div style={{ marginTop: 8, padding: '6px 10px', borderRadius: 8, background: 'rgba(6,214,160,.08)', border: '1px solid rgba(6,214,160,.2)', fontSize: '.72rem', color: '#059669', fontWeight: 600 }}>
              {pct > 0 ? `✅ El cliente ahorra ${fmtCOP(ahorras)} (${pct}% descuento) comprando ${cant} números` : pct === 0 ? '⚠️ El precio es igual al precio normal — no hay descuento' : '❌ El precio de oferta es mayor al precio normal'}
            </div>
          );
        })()}
        {error && <div style={{ marginTop: 8, padding: '6px 10px', borderRadius: 8, background: 'rgba(230,57,70,.08)', border: '1px solid rgba(230,57,70,.25)', fontSize: '.72rem', color: '#e63946', fontWeight: 600 }}>⚠️ {error}</div>}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   SELECTOR DE CATEGORÍA
   Flujo:
   1. Se elige una categoría → GET /categorias-globales/:id/para-rifa
   2. Se listan todos los vendedores con sus números y series (A/B)
   3. Cada vendedor tiene un checkbox para incluirlo o no en la rifa
   4. El padre recibe vendedoresCargados (todos) y selectedIds (los marcados)
   5. Para rifas simultáneas se muestran las series A y B por separado
   6. El monto pendiente se calcula en tiempo real con el precio de la rifa
════════════════════════════════════════════════════════════ */
function SelectorCategoria({
  cifras = 3,
  precioRifa,
  categoriaId,
  onCategoriaChange,
  vendedoresCargados,
  onVendedoresCargados,
  selectedVendedorIds,
  onSelectionChange,
}) {
  const [categorias,   setCategorias]   = useState([]);
  const [cargando,     setCargando]     = useState(false);
  const [busquedaVend, setBusquedaVend] = useState('');
  const [paginaActual, setPaginaActual] = useState(1);
  const VENDEDORES_POR_PAGINA = 10;

  useEffect(() => {
    API.get('/categorias-globales').then(r => setCategorias(r.data || [])).catch(() => {});
  }, []);

  const handleSeleccionar = async (catId) => {
    if (!catId) {
      onCategoriaChange(null);
      onVendedoresCargados([]);
      onSelectionChange([]);
      return;
    }
    onCategoriaChange(catId);
    onVendedoresCargados([]);
    onSelectionChange([]);
    setBusquedaVend('');
    setPaginaActual(1);
    setCargando(true);
    try {
      const r = await API.get(`/categorias-globales/${catId}/para-rifa`);
      const vends = r.data.vendedores || [];
      onVendedoresCargados(vends);
      // Por defecto todos quedan seleccionados
      onSelectionChange(vends.map(v => v.vendedor_id));
    } catch {
      toast.error('Error cargando vendedores de la categoría');
    } finally {
      setCargando(false);
    }
  };

  const toggleVendedor = (vendedorId) => {
    if (selectedVendedorIds.includes(vendedorId)) {
      onSelectionChange(selectedVendedorIds.filter(id => id !== vendedorId));
    } else {
      onSelectionChange([...selectedVendedorIds, vendedorId]);
    }
  };

  const toggleTodos = () => {
    if (selectedVendedorIds.length === vendedoresCargados.length) {
      onSelectionChange([]);
    } else {
      onSelectionChange(vendedoresCargados.map(v => v.vendedor_id));
    }
  };

  // Solo las categorías de las mismas cifras que la rifa (en terminales no se copian números: van todas)
  const categoriasDeLaRifa = Number(cifras) === 2 ? categorias
    : categorias.filter(c => (Number(c.cifras) === 4 ? 4 : 3) === (Number(cifras) === 4 ? 4 : 3) || String(c.id) === String(categoriaId));
  const catActual  = categorias.find(c => String(c.id) === String(categoriaId));
  const esSim      = catActual?.tipo === 'simultanea';
  const todosSelec = vendedoresCargados.length > 0 && selectedVendedorIds.length === vendedoresCargados.length;
  const algunoSel  = selectedVendedorIds.length > 0 && !todosSelec;

  const totalPendiente = vendedoresCargados
    .filter(v => selectedVendedorIds.includes(v.vendedor_id))
    .reduce((acc, v) => acc + v.total_numeros * (precioRifa || 0), 0);

  return (
    <div>
      {/* Select de categoría */}
      <select
        className="jd-select"
        value={categoriaId || ''}
        onChange={e => handleSeleccionar(e.target.value || null)}
        style={{ marginBottom: 12 }}
      >
        <option value="">— Seleccionar categoría —</option>
        {categoriasDeLaRifa.map(c => (
          <option key={c.id} value={c.id}>
            {c.nombre} · {c.tipo === 'simultanea' ? '⚡ Simultánea' : '🎯 Parcial'} · {Number(c.cifras) === 4 ? 4 : 3} cifras
          </option>
        ))}
      </select>
      {Number(cifras) !== 2 && categorias.length > 0 && categoriasDeLaRifa.length === 0 && (
        <div style={{ fontSize:'.74rem', color:'#b45309', background:'rgba(240,165,0,.08)', border:'1px solid rgba(240,165,0,.3)', borderRadius:8, padding:'8px 11px', marginBottom:12 }}>
          <i className="bi bi-exclamation-triangle-fill me-1"></i>
          No hay categorías de {Number(cifras)} cifras. Créala en <strong>Números Fijos → Nueva categoría</strong> eligiendo «{Number(cifras)} cifras».
        </div>
      )}

      {/* Badge tipo + spinner */}
      {catActual && (
        <div style={{ marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{
            padding: '3px 12px', borderRadius: 20, fontSize: '0.7rem', fontWeight: 800,
            background: esSim ? '#fff0f5' : '#f0f5ff',
            border: `1.5px solid ${esSim ? '#e91e8c40' : '#4361ee40'}`,
            color: esSim ? '#e91e8c' : '#4361ee',
          }}>
            {esSim ? '⚡ Simultánea — 2 series (A+B)' : '🎯 Parcial — 1 serie'}
          </span>
          {cargando && (
            <span style={{ fontSize: '0.72rem', color: 'var(--jordyn-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
              <span className="jd-spinner" style={{ width: 14, height: 14, borderWidth: 2 }}></span>
              Cargando vendedores...
            </span>
          )}
        </div>
      )}

      {/* Aviso precio */}
      {catActual && !precioRifa && vendedoresCargados.length > 0 && (
        <div style={{ marginBottom: 10, padding: '7px 12px', background: 'rgba(240,165,0,0.07)', border: '1px dashed rgba(240,165,0,0.4)', borderRadius: 8, fontSize: '.72rem', color: 'var(--jordyn-gold)', fontWeight: 600 }}>
          <i className="bi bi-info-circle me-1"></i>
          Ingresa el precio de la rifa para ver el monto pendiente por vendedor.
        </div>
      )}

      {/* Tabla de vendedores con selección */}
      {vendedoresCargados.length > 0 && (() => {
        const q = busquedaVend.trim().toLowerCase();
        const vendedoresFiltrados = q
          ? vendedoresCargados.filter(v =>
              v.vendedor_nombre?.toLowerCase().includes(q) ||
              (v.cedula && v.cedula.toLowerCase().includes(q))
            )
          : vendedoresCargados;
        const totalPaginas = Math.ceil(vendedoresFiltrados.length / VENDEDORES_POR_PAGINA);
        const paginaSegura = Math.min(paginaActual, Math.max(1, totalPaginas));
        const inicio = (paginaSegura - 1) * VENDEDORES_POR_PAGINA;
        const vendedoresPagina = vendedoresFiltrados.slice(inicio, inicio + VENDEDORES_POR_PAGINA);
        return (
        <div style={{ background: 'rgba(124,58,237,0.04)', border: '1.5px solid rgba(124,58,237,0.2)', borderRadius: 12, overflow: 'hidden' }}>

          {/* Buscador de vendedor */}
          <div style={{ padding: '10px 14px', borderBottom: '1px solid rgba(124,58,237,0.12)', background: 'rgba(124,58,237,0.06)' }}>
            <div style={{ position: 'relative' }}>
              <i className="bi bi-search" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--jordyn-muted)', fontSize: '.8rem', pointerEvents: 'none' }}></i>
              <input
                className="jd-input"
                value={busquedaVend}
                onChange={e => { setBusquedaVend(e.target.value); setPaginaActual(1); }}
                placeholder="Buscar vendedor por nombre o cédula..."
                style={{ paddingLeft: 32, paddingRight: busquedaVend ? 32 : 12, fontSize: '.8rem' }}
              />
              {busquedaVend && (
                <button type="button" onClick={() => { setBusquedaVend(''); setPaginaActual(1); }}
                  style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--jordyn-muted)', fontSize: '.8rem', padding: 2 }}>
                  <i className="bi bi-x-lg"></i>
                </button>
              )}
            </div>
            {q && (
              <div style={{ fontSize: '.65rem', color: 'var(--jordyn-muted)', marginTop: 5 }}>
                {vendedoresFiltrados.length} de {vendedoresCargados.length} vendedor(es)
              </div>
            )}
          </div>

          {/* Cabecera con checkbox "seleccionar todos" */}
          <div style={{
            display: 'grid', gridTemplateColumns: '28px 1fr auto auto', gap: 8,
            padding: '8px 14px', background: 'rgba(124,58,237,0.1)',
            fontSize: '.62rem', fontWeight: 800, color: '#7c3aed',
            textTransform: 'uppercase', letterSpacing: '.8px',
            alignItems: 'center',
          }}>
            <input
              type="checkbox"
              checked={todosSelec}
              ref={el => { if (el) el.indeterminate = algunoSel; }}
              onChange={toggleTodos}
              style={{ cursor: 'pointer', accentColor: '#7c3aed', width: 14, height: 14 }}
              title="Seleccionar / deseleccionar todos"
            />
            <span>Vendedor</span>
            <span style={{ textAlign: 'center' }}>Números{esSim ? ' (A / B)' : ''}</span>
            <span style={{ textAlign: 'right' }}>Pendiente caja</span>
          </div>

          {/* Filas */}
          {vendedoresPagina.map(v => {
            const seleccionado = selectedVendedorIds.includes(v.vendedor_id);
            const monto        = v.total_numeros * (precioRifa || 0);
            const nums         = v.asignaciones || [];

            return (
              <div
                key={v.vendedor_id}
                onClick={() => toggleVendedor(v.vendedor_id)}
                style={{
                  display: 'grid', gridTemplateColumns: '28px 1fr auto auto', gap: 8,
                  padding: '10px 14px', borderBottom: '1px solid rgba(124,58,237,0.1)',
                  fontSize: '.8rem', alignItems: 'center',
                  background: seleccionado ? 'rgba(124,58,237,0.04)' : 'rgba(0,0,0,0.01)',
                  opacity: seleccionado ? 1 : 0.45,
                  cursor: 'pointer',
                  transition: 'opacity .15s, background .15s',
                }}
              >
                {/* Checkbox */}
                <input
                  type="checkbox"
                  checked={seleccionado}
                  onChange={() => toggleVendedor(v.vendedor_id)}
                  onClick={e => e.stopPropagation()}
                  style={{ cursor: 'pointer', accentColor: '#7c3aed', width: 14, height: 14 }}
                />

                {/* Nombre + cédula */}
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--jordyn-text)' }}>{v.vendedor_nombre}</div>
                  {v.cedula && <div style={{ fontSize: '.65rem', color: 'var(--jordyn-muted)' }}>CC {v.cedula}</div>}
                </div>

                {/* Números con series */}
                <div style={{ textAlign: 'center', maxWidth: 220 }}>
                  {v.total_numeros === 0 ? (
                    /* ── Vendedor sin números: badge informativo ── */
                    <div style={{
                      fontSize: '.68rem', color: '#b37700',
                      background: 'rgba(240,165,0,0.10)',
                      border: '1px dashed rgba(240,165,0,0.45)',
                      borderRadius: 8, padding: '4px 10px',
                      fontStyle: 'italic', lineHeight: 1.4,
                    }}>
                      Sin números aún
                      <div style={{ fontSize: '.6rem', color: 'var(--jordyn-muted)', fontStyle: 'normal', marginTop: 1 }}>
                        Agrega extras en boletería
                      </div>
                    </div>
                  ) : esSim ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'center' }}>
                      {['A', 'B'].map(serie => {
                        const ns = nums.filter(a => a.serie === serie).map(a => String(a.numero).padStart(3, '0'));
                        if (!ns.length) return null;
                        return (
                          <div key={serie} style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
                            <span style={{
                              background: serie === 'A' ? '#f0f5ff' : '#fff0f5',
                              border: `1px solid ${serie === 'A' ? '#4361ee30' : '#e91e8c30'}`,
                              color: serie === 'A' ? '#4361ee' : '#e91e8c',
                              borderRadius: 4, padding: '1px 6px', fontSize: '.62rem', fontWeight: 800, flexShrink: 0,
                            }}>{serie}</span>
                            <span style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', lineHeight: 1.5 }}>
                              {ns.join(', ')}
                            </span>
                          </div>
                        );
                      })}
                      <div style={{ fontSize: '.6rem', fontWeight: 700, color: '#7c3aed', marginTop: 2 }}>
                        {v.total_numeros} serie(s)
                      </div>
                    </div>
                  ) : (
                    <>
                      <div style={{ fontSize: '.7rem', color: 'var(--jordyn-muted)', lineHeight: 1.6 }}>
                        {nums.map(a => String(a.numero).padStart(3, '0')).join(', ')}
                      </div>
                      <div style={{ fontSize: '.6rem', fontWeight: 700, color: '#7c3aed', marginTop: 2 }}>
                        {v.total_numeros} núm.
                      </div>
                    </>
                  )}
                </div>

                {/* Monto */}
                <div style={{ textAlign: 'right' }}>
                  {precioRifa > 0 ? (
                    <div style={{ fontWeight: 800, color: seleccionado ? '#059669' : 'var(--jordyn-muted)', fontSize: '.85rem' }}>
                      {fmtCOP(monto)}
                    </div>
                  ) : (
                    <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', fontStyle: 'italic' }}>—</div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Pie: seleccionados + total + paginación */}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            padding: '10px 14px', background: 'rgba(5,150,105,0.07)',
            borderTop: '1.5px solid rgba(5,150,105,0.2)',
            flexWrap: 'wrap', gap: 6,
          }}>
            <span style={{ fontSize: '.72rem', color: 'var(--jordyn-muted)' }}>
              <i className="bi bi-people-fill me-1" style={{ color: '#7c3aed' }}></i>
              {selectedVendedorIds.length} de {vendedoresCargados.length} vendedor(es) seleccionados
              {q && vendedoresFiltrados.length !== vendedoresCargados.length && (
                <span style={{ marginLeft: 6, color: '#7c3aed', fontWeight: 700 }}>
                  · {vendedoresFiltrados.length} filtrado(s)
                </span>
              )}
            </span>
            {precioRifa > 0 && (
              <span style={{ fontWeight: 900, fontSize: '1rem', color: '#059669' }}>
                <i className="bi bi-cash-stack me-1"></i>
                {fmtCOP(totalPendiente)}
              </span>
            )}
          </div>

          {/* Paginación */}
          {totalPaginas > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '10px 14px', background: '#fff', borderTop: '1px solid rgba(124,58,237,0.1)' }}>
              <button type="button"
                onClick={() => setPaginaActual(p => Math.max(1, p - 1))}
                disabled={paginaSegura === 1}
                style={{ background: paginaSegura === 1 ? '#f0f0f0' : 'rgba(124,58,237,0.08)', border: '1.5px solid rgba(124,58,237,0.2)', color: paginaSegura === 1 ? '#bbb' : '#7c3aed', borderRadius: 7, padding: '4px 10px', cursor: paginaSegura === 1 ? 'default' : 'pointer', fontWeight: 700, fontSize: '.78rem' }}>
                ‹
              </button>
              {Array.from({ length: totalPaginas }, (_, i) => i + 1).map(p => (
                <button key={p} type="button"
                  onClick={() => setPaginaActual(p)}
                  style={{ background: p === paginaSegura ? '#7c3aed' : '#fff', border: `1.5px solid ${p === paginaSegura ? '#7c3aed' : 'rgba(124,58,237,0.2)'}`, color: p === paginaSegura ? '#fff' : '#7c3aed', borderRadius: 7, padding: '4px 10px', cursor: 'pointer', fontWeight: 700, fontSize: '.78rem', minWidth: 32 }}>
                  {p}
                </button>
              ))}
              <button type="button"
                onClick={() => setPaginaActual(p => Math.min(totalPaginas, p + 1))}
                disabled={paginaSegura === totalPaginas}
                style={{ background: paginaSegura === totalPaginas ? '#f0f0f0' : 'rgba(124,58,237,0.08)', border: '1.5px solid rgba(124,58,237,0.2)', color: paginaSegura === totalPaginas ? '#bbb' : '#7c3aed', borderRadius: 7, padding: '4px 10px', cursor: paginaSegura === totalPaginas ? 'default' : 'pointer', fontWeight: 700, fontSize: '.78rem' }}>
                ›
              </button>
              <span style={{ fontSize: '.65rem', color: 'var(--jordyn-muted)', marginLeft: 4 }}>
                Página {paginaSegura} de {totalPaginas}
              </span>
            </div>
          )}
        </div>
        );
      })()}

      {/* Sin vendedores */}
      {categoriaId && !cargando && vendedoresCargados.length === 0 && (
        <div style={{ padding: '14px', textAlign: 'center', fontSize: '.78rem', color: 'var(--jordyn-muted)', background: 'var(--jordyn-bg2)', borderRadius: 10, border: '1px dashed var(--jordyn-border)' }}>
          <i className="bi bi-exclamation-circle me-1"></i>
          Esta categoría no tiene vendedores registrados aún.
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   WhatsApp helper
════════════════════════════════════════════════════════════ */
function buildWhatsAppVentaDirecta({ numero, rifa, comprador, vendedor }) {
  const hora = fmtHora(rifa?.fecha_sorteo);
  const msg =
    `🎰 *RIFAS JORDYN* — Confirmación de compra\n\n` +
    `Hola *${comprador?.nombre || comprador}* 👋 tu número fue registrado exitosamente:\n\n` +
    `🎟 Número: *${numero}*\n` +
    `🏆 Premio: ${rifa?.premio || ''}\n` +
    `🎪 Rifa: ${rifa?.rifa_nombre || rifa?.nombre || ''}\n` +
    (rifa?.loteria_ref ? `🎲 Lotería: ${rifa.loteria_ref}\n` : '') +
    `📅 Sorteo: ${fmtF(rifa?.fecha_sorteo)}\n` +
    (hora ? `🕐 Hora del sorteo: ${hora}\n` : '') +
    `💰 Precio pagado: ${fmtMonto(rifa?.precio || 0, rifa?.moneda)}\n` +
    `👤 Atendido por: ${vendedor || 'Admin'}\n\n` +
    `✅ _Tu número está confirmado. ¡Mucha suerte!_\n` +
    `🌐 rifasjordyn.com`;
  const num = comprador?.telefono?.replace(/\D/g, '') || '';
  return num ? `https://wa.me/${num}?text=${encodeURIComponent(msg)}` : `https://wa.me/?text=${encodeURIComponent(msg)}`;
}

/* ════════════════════════════════════════════════════════════
   MODAL DETALLE DE NÚMERO
════════════════════════════════════════════════════════════ */
function NumeroDetalleModal({ numero, data, onClose, onRefresh, user }) {
  const [tab,          setTab]          = useState('info');
  const [rifaSel,      setRifaSel]      = useState(null);
  const [form,         setForm]         = useState({ nombre: '', cedula: '', correo: '', telefono: '' });
  const [selling,      setSelling]      = useState(false);
  const [ventaExitosa, setVentaExitosa] = useState(false);

  const rifas       = data?.rifas || [];
  const disponibles = rifas.filter(r => r.disponible);

  useEffect(() => { if (disponibles.length === 1) setRifaSel(disponibles[0]); }, [disponibles.length]);
  useEffect(() => {
    const fn = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [onClose]);

  const fmt = p => p ? new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 }).format(p) : '$0';

  const handleVender = async () => {
    if (!rifaSel)            return toast.error('Selecciona una rifa');
    if (!form.nombre.trim()) return toast.error('El nombre del comprador es requerido');
    if (!form.cedula.trim()) return toast.error('La cédula del comprador es obligatoria');
    setSelling(true);
    try {
      await API.post('/numeros/vender', {
        rifa_id:          rifaSel.rifa_id,
        numero,
        nombre_comprador: form.nombre.trim(),
        cedula:           form.cedula.trim(),
        correo:           form.correo.trim() || undefined,
        telefono:         form.telefono.trim(),
      });
      toast.success(`✅ ¡Número ${numero} vendido en ${rifaSel.rifa_nombre}!`);
      setVentaExitosa(true);
      setTab('ticket');
      onRefresh?.();
    } catch (err) {
      toast.error(err.response?.data?.message || err.response?.data?.error || 'Error al registrar venta');
    } finally { setSelling(false); }
  };

  const handlePrint     = () => { if (!rifaSel) return; printTickets([rifaSel], numero, form, user?.nombre); };
  const handleTabChange = (t) => { if (t !== 'ticket') setVentaExitosa(false); setTab(t); };

  const tabs = [
    { id: 'info',   icon: 'bi-info-circle-fill',       label: 'DETALLE' },
    ...(disponibles.length > 0 ? [{ id: 'vender', icon: 'bi-cart-plus-fill', label: 'VENDER' }] : []),
    { id: 'ticket', icon: 'bi-ticket-perforated-fill', label: 'BOLETO' },
  ];

  const estadoGlobal = rifas.every(r => r.estado === 'agotado') ? 'agotado_total'
    : rifas.some(r => r.estado === 'agotado') ? 'parcial_agotado'
    : rifas.some(r => r.estado === 'vendido_1') ? 'parcial_vendido' : 'libre';
  const ecfg = ESTADO_GRID[estadoGlobal] || ESTADO_GRID.libre;

  return (
    <div onClick={e => e.target === e.currentTarget && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 10100, background: 'rgba(10,30,30,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div style={{ width: '100%', maxWidth: 680, maxHeight: '88vh', background: '#fff', border: '1px solid var(--jordyn-border)', borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 32px 80px rgba(10,191,188,0.25)' }}>

        {/* Header */}
        <div style={{ background: 'linear-gradient(135deg, var(--jordyn-primary), var(--jordyn-primary-d))', padding: '14px 18px', display: 'flex', alignItems: 'center', gap: '14px', flexShrink: 0 }}>
          <div style={{ fontFamily: "'Poppins',sans-serif", fontWeight: 900, fontSize: '3rem', color: '#fff', letterSpacing: '10px', lineHeight: 1, paddingLeft: '6px', textShadow: '0 0 24px rgba(255,255,255,0.3)', flexShrink: 0 }}>{numero}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '.58rem', color: 'rgba(255,255,255,0.7)', letterSpacing: '3px', marginBottom: 5, fontWeight: 600 }}>NÚMERO SELECCIONADO</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              <span style={{ background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.35)', color: '#fff', borderRadius: 20, padding: '2px 10px', fontSize: '.6rem', fontWeight: 700 }}>{ecfg.icon} {ecfg.label}</span>
              {rifas.map(r => { const rcfg = EST_RIFA_MODAL[r.estado] || EST_RIFA_MODAL.disponible; return (
                <span key={r.rifa_id} style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)', color: '#fff', borderRadius: 20, padding: '2px 10px', fontSize: '.58rem', fontWeight: 600 }}>{r.rifa_nombre}: {rcfg.label}</span>
              ); })}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', borderRadius: 8, padding: '6px 11px', cursor: 'pointer', fontSize: '1rem', flexShrink: 0 }}>
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', borderBottom: '1px solid var(--jordyn-border)', flexShrink: 0, background: 'var(--jordyn-bg2)' }}>
          {tabs.map(t => (
            <button key={t.id} onClick={() => handleTabChange(t.id)}
              style={{ flex: 1, padding: '10px 8px', background: tab === t.id ? '#fff' : 'transparent', border: 'none', borderBottom: tab === t.id ? '2px solid var(--jordyn-primary)' : '2px solid transparent', color: tab === t.id ? 'var(--jordyn-primary)' : 'var(--jordyn-muted)', cursor: 'pointer', fontFamily: "'Poppins',sans-serif", fontWeight: 700, fontSize: '.76rem', letterSpacing: '0.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, transition: 'all .15s' }}>
              <i className={`bi ${t.icon}`}></i>{t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '18px' }}>

          {/* TAB INFO */}
          {tab === 'info' && (
            <div>
              {rifas.map((r, ri) => {
                const rcfg = EST_RIFA_MODAL[r.estado] || EST_RIFA_MODAL.disponible;
                const accentColor = ri === 0 ? 'var(--jordyn-primary)' : 'var(--jordyn-gold)';
                return (
                  <div key={r.rifa_id} style={{ background: 'var(--jordyn-bg2)', border: `1px solid ${rcfg.color}30`, borderRadius: 10, marginBottom: 10, overflow: 'hidden' }}>
                    <div style={{ background: `linear-gradient(90deg,${accentColor}0d,transparent)`, padding: '10px 14px', borderBottom: '1px solid var(--jordyn-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '0.95rem', color: accentColor }}>{r.rifa_nombre}</div>
                        <div style={{ fontSize: '.6rem', color: 'var(--jordyn-muted)', marginTop: 2 }}>🏆 {r.premio} · {fmtMonto(r.precio, r.moneda)}</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ background: `${rcfg.color}15`, border: `1px solid ${rcfg.color}35`, color: rcfg.color, borderRadius: 20, padding: '2px 12px', fontSize: '.6rem', fontWeight: 700 }}>{rcfg.icon} {rcfg.label}</div>
                        <div style={{ fontSize: '.58rem', color: 'var(--jordyn-muted)', marginTop: 3 }}>{r.veces_vendido} / 2 vendidos</div>
                      </div>
                    </div>
                    {r.compras?.length > 0 && (
                      <div style={{ padding: '8px 14px' }}>
                        {r.compras.map((c, ci) => (
                          <div key={ci} style={{ padding: '4px 0', borderBottom: '1px solid var(--jordyn-border)', fontSize: '.72rem', display: 'flex', justifyContent: 'space-between' }}>
                            <span style={{ color: 'var(--jordyn-text)', fontWeight: 600 }}>{c.nombre_comprador}</span>
                            <span style={{ color: 'var(--jordyn-muted)' }}>{c.cedula}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {disponibles.length > 0 && (
                <button onClick={() => handleTabChange('vender')} className="btn-jordyn w-100" style={{ marginTop: 6, fontSize: '0.92rem', padding: '.68rem' }}>
                  <i className="bi bi-cart-plus-fill me-2"></i>VENDER ESTE NÚMERO
                </button>
              )}
            </div>
          )}

          {/* TAB VENDER */}
          {tab === 'vender' && (
            <div>
              {disponibles.length > 1 && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: '.7rem', fontWeight: 700, color: 'var(--jordyn-muted)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 8 }}>SELECCIONA LA RIFA</div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {disponibles.map(r => (
                      <button key={r.rifa_id} onClick={() => setRifaSel(r)}
                        style={{ flex: 1, padding: '10px 12px', textAlign: 'left', background: rifaSel?.rifa_id === r.rifa_id ? 'rgba(10,191,188,0.10)' : 'var(--jordyn-bg2)', border: `2px solid ${rifaSel?.rifa_id === r.rifa_id ? 'var(--jordyn-primary)' : 'var(--jordyn-border)'}`, borderRadius: 10, cursor: 'pointer', transition: 'all .15s' }}>
                        <div style={{ fontWeight: 800, fontSize: '0.88rem', color: rifaSel?.rifa_id === r.rifa_id ? 'var(--jordyn-primary)' : 'var(--jordyn-text)' }}>{r.rifa_nombre}</div>
                        <div style={{ fontSize: '.6rem', color: 'var(--jordyn-muted)', marginTop: 2 }}>{r.premio}</div>
                        <div style={{ fontSize: '.66rem', color: 'var(--jordyn-green)', marginTop: 3, fontWeight: 700 }}>
                          {fmtMonto(r.precio, r.moneda)}{r.veces_vendido === 1 && <span style={{ color: 'var(--jordyn-gold)', marginLeft: 6 }}>· ya tiene 1 venta</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div style={{ marginBottom: 14 }}>
                <label className="jd-label">NOMBRE DEL COMPRADOR *</label>
                <input className="jd-input" placeholder="Nombre completo" value={form.nombre} onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))} autoFocus />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
                <div>
                  <label className="jd-label">CÉDULA * <span style={{ marginLeft: 4, background: 'rgba(230,57,70,0.12)', color: 'var(--jordyn-red)', fontSize: '.52rem', padding: '1px 5px', borderRadius: 3, fontWeight: 700 }}>OBLIGATORIO</span></label>
                  <input className="jd-input" placeholder="Ej: 12345678" value={form.cedula} onChange={e => setForm(p => ({ ...p, cedula: e.target.value.replace(/\D/g, '').slice(0, 15) }))} type="tel" inputMode="numeric" />
                </div>
                <div>
                  <label className="jd-label">CORREO <span style={{ fontSize: '.58rem', color: 'var(--jordyn-muted)', fontWeight: 400, textTransform: 'none' }}>(opcional)</span></label>
                  <input className="jd-input" placeholder="correo@email.com" value={form.correo} onChange={e => setForm(p => ({ ...p, correo: e.target.value.trim() }))} type="email" />
                </div>
              </div>
              <div style={{ marginBottom: 20 }}>
                <label className="jd-label">TELÉFONO (con código de país)</label>
                <input className="jd-input" placeholder="+58..." value={form.telefono} onChange={e => setForm(p => ({ ...p, telefono: e.target.value }))} />
                <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', marginTop: 4 }}>
                  <i className="bi bi-info-circle me-1"></i>Incluye el código de país para habilitar WhatsApp (ej: +584141234567)
                </div>
              </div>
              <button className="btn-jordyn w-100" onClick={handleVender} disabled={selling}>
                {selling ? <><span className="jd-spinner" style={{ width: 16, height: 16, borderWidth: 2 }}></span> Registrando...</> : <><i className="bi bi-check2-circle me-2"></i>REGISTRAR VENTA</>}
              </button>
            </div>
          )}

          {/* TAB TICKET */}
          {tab === 'ticket' && rifaSel && (
            <div>
              {ventaExitosa && (
                <div style={{ background: 'linear-gradient(135deg,#0a3320,#0d4228)', border: '1.5px solid rgba(37,211,102,.45)', borderRadius: 14, padding: '16px 18px', marginBottom: 18 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                    <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'rgba(37,211,102,.2)', border: '1.5px solid rgba(37,211,102,.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem', flexShrink: 0 }}>✅</div>
                    <div>
                      <div style={{ fontSize: '.6rem', color: 'rgba(37,211,102,.7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1.5px' }}>Venta registrada</div>
                      <div style={{ fontSize: '.95rem', color: '#fff', fontWeight: 800 }}>¡Número {numero} vendido!</div>
                    </div>
                  </div>
                  <a href={buildWhatsAppVentaDirecta({ numero, rifa: rifaSel, comprador: form, vendedor: user?.nombre })}
                    target="_blank" rel="noopener noreferrer"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, background: 'linear-gradient(135deg,#25d366,#128c7e)', color: '#fff', borderRadius: 12, padding: '13px 20px', fontFamily: 'var(--jordyn-font)', fontWeight: 700, fontSize: '.92rem', textDecoration: 'none', width: '100%', boxShadow: '0 6px 20px rgba(37,211,102,.35)' }}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                    {form.telefono ? `Enviar comprobante a ${form.nombre.split(' ')[0]}` : 'Compartir comprobante por WhatsApp'}
                  </a>
                </div>
              )}
              <TicketPreview rifa={rifaSel} numero={numero} comprador={form} vendedor={user?.nombre} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 12 }}>
                <button className="btn-jordyn w-100" onClick={handlePrint}><i className="bi bi-printer-fill me-2"></i>IMPRIMIR BOLETO</button>
              </div>
            </div>
          )}
          {tab === 'ticket' && !rifaSel && (
            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--jordyn-muted)', fontSize: '.85rem' }}>Selecciona una rifa para ver el boleto</div>
          )}
        </div>
      </div>
    </div>
  );
}


/* ════════════════════════════════════════════════════════════
   MODAL BOLETERÍA — Gestión de números por vendedor en una rifa
════════════════════════════════════════════════════════════ */
// Cifras con que se muestran/validan los números de una rifa.
// Cifras de los números de la rifa: terminal 00–99, normal 000–999, cuatro cifras 0000–9999.
const digitosRifa = (rifa) => ([2, 4].includes(Number(rifa?.cifras)) ? Number(rifa.cifras) : 3);

function ModalBoleteria({ rifa, onClose }) {
  const [data,          setData]          = useState(null);
  const [loading,       setLoading]       = useState(true);
  const [vendedorAbierto, setVendedorAbierto] = useState(null);
  const [saving,        setSaving]        = useState(false);
  const [busquedaVend,  setBusquedaVend]  = useState('');

  // NUEVO: búsqueda por número
  const [modoBusqueda, setModoBusqueda] = useState('vendedor'); // 'vendedor' | 'numero'
  const [busquedaNum,  setBusquedaNum]  = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await API.get(`/rifas/${rifa.id}/boleteria-vendedores`);
      setData(r.data);
    } catch { toast.error('Error cargando boletería'); }
    finally { setLoading(false); }
  }, [rifa.id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const fn = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [onClose]);

  const handleAsignar = async (vendedorId, numeros, serie) => {
    setSaving(true);
    try {
      const r = await API.post(`/rifas/${rifa.id}/boleteria-vendedores/${vendedorId}`, { numeros, serie });
      const { insertados, colisiones } = r.data;
      if (insertados.length) toast.success(`✅ ${insertados.length} número(s) asignado(s)`);
      if (colisiones.length) toast.warning(`⚠️ ${colisiones.length} sin espacio: ${colisiones.map(c=>c.numero).join(', ')}`);
      await load();
    } catch (err) { toast.error(err.response?.data?.error || 'Error asignando números'); }
    finally { setSaving(false); }
  };

  const handleQuitarNumero = async (vendedorId, numero, serie, origen) => {
    setSaving(true);
    try {
      await API.delete(`/rifas/${rifa.id}/boleteria-vendedores/${vendedorId}/numero`, { data: { numero, serie, origen } });
      toast.success(`Número ${numero}${origen === 'extra' ? ' (extra)' : ''} liberado`);
      await load();
    } catch (err) { toast.error(err.response?.data?.error || 'Error liberando número'); }
    finally { setSaving(false); }
  };

  // Quitar varios números del vendedor de una vez (los seleccionados o todos)
  const handleQuitarVarios = async (vendedorId, items) => {
    setSaving(true);
    try {
      const r = await API.delete(`/rifas/${rifa.id}/boleteria-vendedores/${vendedorId}/numeros`, { data: { numeros: items } });
      toast.success(`${r.data.quitados} número(s) liberado(s)`);
      await load();
      return true;
    } catch (err) { toast.error(err.response?.data?.error || 'Error liberando números'); return false; }
    finally { setSaving(false); }
  };

  const esSimultanea = data?.es_simultanea;

  return (
    <div onClick={e => e.target === e.currentTarget && onClose()}
      style={{ position:'fixed', inset:0, zIndex:9999, background:'rgba(10,30,30,.6)', backdropFilter:'blur(5px)', display:'flex', alignItems:'center', justifyContent:'center', padding:'1rem' }}>
      <div style={{ width:'100%', maxWidth:900, maxHeight:'93vh', background:'#fff', borderRadius:16, overflow:'hidden', display:'flex', flexDirection:'column', boxShadow:'0 24px 72px rgba(10,191,188,.22)' }}>

        {/* Header */}
        <div style={{ background:'linear-gradient(135deg,#7c3aed,#9333ea)', padding:'1rem 1.5rem', display:'flex', alignItems:'center', justifyContent:'space-between', flexShrink:0 }}>
          <div>
            <div style={{ color:'#fff', fontWeight:800, fontSize:'1.05rem', display:'flex', alignItems:'center', gap:8 }}>
              <i className="bi bi-ticket-perforated-fill"></i>
              ADMINISTRACION DE TICKETS DE LA RIFA — {rifa.nombre}
            </div>
            <div style={{ color:'rgba(255,255,255,.75)', fontSize:'.7rem', marginTop:2 }}>
              {esSimultanea ? '⚡ Rifa Simultánea · Series A y B' : '🎯 Rifa Parcial · Serie A'}
              {data && ` · ${data.vendedores?.length || 0} vendedor(es)`}
            </div>
          </div>
          <button onClick={onClose} style={{ background:'rgba(255,255,255,.2)', border:'none', color:'#fff', borderRadius:8, padding:'6px 12px', cursor:'pointer', fontSize:'.95rem' }}>
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        {/* Buscador (vendedor o número) */}
        {!loading && data && data.vendedores.length > 0 && (
          <div style={{ padding:'.75rem 1.25rem', borderBottom:'1px solid var(--jordyn-border)', background:'var(--jordyn-bg2)', flexShrink:0 }}>

            {/* Toggle modo de búsqueda */}
            <div style={{ display:'flex', gap:6, marginBottom:8 }}>
              <button
                type="button"
                onClick={() => { setModoBusqueda('vendedor'); setBusquedaNum(''); }}
                style={{
                  flex:1, padding:'6px 10px',
                  background: modoBusqueda === 'vendedor' ? 'var(--jordyn-primary,#0abfbc)' : '#fff',
                  color:      modoBusqueda === 'vendedor' ? '#fff' : 'var(--jordyn-text)',
                  border: `1.5px solid ${modoBusqueda === 'vendedor' ? 'var(--jordyn-primary,#0abfbc)' : 'var(--jordyn-border)'}`,
                  borderRadius:6, cursor:'pointer',
                  fontSize:'.78rem', fontWeight:700,
                  fontFamily:'inherit',
                  display:'flex', alignItems:'center', justifyContent:'center', gap:6,
                }}>
                <i className="bi bi-person-fill"></i> Por vendedor
              </button>
            </div>

            {/* Input según modo */}
            {modoBusqueda === 'vendedor' ? (
              <div style={{ position:'relative' }}>
                <i className="bi bi-search" style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)', color:'var(--jordyn-muted)', fontSize:'.85rem', pointerEvents:'none' }}></i>
                <input
                  className="jd-input"
                  value={busquedaVend}
                  onChange={e => { setBusquedaVend(e.target.value); setVendedorAbierto(null); }}
                  placeholder="Buscar vendedor por nombre o cédula..."
                  style={{ paddingLeft:36, paddingRight: busquedaVend ? 36 : 12 }}
                />
                {busquedaVend && (
                  <button onClick={() => setBusquedaVend('')}
                    style={{ position:'absolute', right:10, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', cursor:'pointer', color:'var(--jordyn-muted)', fontSize:'.85rem', lineHeight:1, padding:2 }}>
                    <i className="bi bi-x-lg"></i>
                  </button>
                )}
              </div>
            ) : (
              <div style={{ position:'relative' }}>
                <i className="bi bi-hash" style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)', color:'var(--jordyn-muted)', fontSize:'1rem', pointerEvents:'none' }}></i>
                <input
                  className="jd-input"
                  value={busquedaNum}
                  onChange={e => setBusquedaNum(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Escribe el número (ej. 123) para ver qué vendedor lo tiene…"
                  inputMode="numeric"
                  style={{
                    paddingLeft:36,
                    paddingRight: busquedaNum ? 36 : 12,
                    fontFamily:'monospace',
                    fontSize:'1rem',
                    letterSpacing: '3px',
                    fontWeight: 700,
                  }}
                />
                {busquedaNum && (
                  <button onClick={() => setBusquedaNum('')}
                    style={{ position:'absolute', right:10, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', cursor:'pointer', color:'var(--jordyn-muted)', fontSize:'.85rem', lineHeight:1, padding:2 }}>
                    <i className="bi bi-x-lg"></i>
                  </button>
                )}
              </div>
            )}

            {modoBusqueda === 'numero' && (
              <div style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', marginTop:6, fontStyle:'italic' }}>
                🔍 Solo consulta — no modifica nada
              </div>
            )}
          </div>
        )}

        {/* Body */}
        <div style={{ flex:1, overflowY:'auto', padding:'1.25rem' }}>
          {loading ? (
            <div style={{ display:'flex', justifyContent:'center', padding:'3rem' }}>
              <div className="jd-spinner" style={{ width:40, height:40 }}></div>
            </div>
          ) : !data ? null : data.vendedores.length === 0 ? (
            <div style={{ textAlign:'center', padding:'3rem', color:'var(--jordyn-muted)' }}>
              <div style={{ fontSize:'2.5rem', marginBottom:12 }}>👥</div>
              <div style={{ fontWeight:700, marginBottom:6 }}>Sin vendedores asignados</div>
              <div style={{ fontSize:'.82rem' }}>Esta rifa no tiene vendedores. Edita la rifa para agregar una categoría con vendedores.</div>
            </div>
          ) : modoBusqueda === 'numero' ? (
            <ResultadoBusquedaNumero
              rifa={rifa}
              numero={busquedaNum}
              vendedores={data.vendedores}
              esSimultanea={esSimultanea}
              onAbrirVendedor={(vid) => {
                setModoBusqueda('vendedor');
                setBusquedaVend('');
                setVendedorAbierto(vid);
              }}
            />
          ) : (() => {
            const q = busquedaVend.trim().toLowerCase();
            const filtrados = q
              ? data.vendedores.filter(v =>
                  v.vendedor_nombre?.toLowerCase().includes(q) ||
                  (v.cedula && v.cedula.toLowerCase().includes(q)) ||
                  (v.ubicacion && v.ubicacion.toLowerCase().includes(q))
                )
              : data.vendedores;
            return filtrados.length === 0 ? (
              <div style={{ textAlign:'center', padding:'2.5rem', color:'var(--jordyn-muted)' }}>
                <div style={{ fontSize:'2rem', marginBottom:10 }}>🔍</div>
                <div style={{ fontWeight:700, marginBottom:4 }}>Sin resultados</div>
                <div style={{ fontSize:'.82rem' }}>No hay vendedores que coincidan con "{busquedaVend}"</div>
              </div>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                {q && (
                  <div style={{ fontSize:'.72rem', color:'var(--jordyn-muted)', padding:'4px 2px' }}>
                    {filtrados.length} de {data.vendedores.length} vendedor(es)
                  </div>
                )}
                {filtrados.map(v => (
                  <PanelVendedorBoleteria
                    key={v.vendedor_id}
                    vendedor={v}
                    rifa={rifa}
                    esSimultanea={esSimultanea}
                    disponiblesA={data.disponibles_a || []}
                    disponiblesB={data.disponibles_b || []}
                    abierto={vendedorAbierto === v.vendedor_id}
                    onToggle={() => setVendedorAbierto(prev => prev === v.vendedor_id ? null : v.vendedor_id)}
                    onAsignar={(nums, serie) => handleAsignar(v.vendedor_id, nums, serie)}
                    onQuitar={(num, serie, origen) => handleQuitarNumero(v.vendedor_id, num, serie, origen)}
                    onQuitarVarios={(items) => handleQuitarVarios(v.vendedor_id, items)}
                    saving={saving}
                  />
                ))}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

/* ── Sub-componente: resultado de búsqueda de número en boletería ──
   SOLO LECTURA: muestra qué vendedor(es) tienen ese número, en qué
   serie (A/B) y de qué origen (categoría global vs extra de esta rifa).
   No toca la BD, no modifica nada. */
function ResultadoBusquedaNumero({ numero, rifa, vendedores, esSimultanea, onAbrirVendedor }) {
  const dig = digitosRifa(rifa);
  // Sin texto → mensaje guía
  if (!numero || !numero.trim()) {
    return (
      <div style={{ textAlign:'center', padding:'3rem 1rem', color:'var(--jordyn-muted)' }}>
        <div style={{ fontSize:'2.5rem', marginBottom:12 }}>🔢</div>
        <div style={{ fontWeight:700, marginBottom:6, color:'var(--jordyn-text)' }}>
          Buscar número
        </div>
        <div style={{ fontSize:'.82rem', maxWidth:360, margin:'0 auto' }}>
          Escribe un número arriba para ver qué vendedor(es) lo tienen asignado en esta rifa.
        </div>
      </div>
    );
  }

  // Normalizar el número buscado a las cifras de la rifa (00–99 / 000–999)
  const numNorm = /^\d+$/.test(numero.trim()) ? numero.trim().padStart(dig, '0') : numero.trim();

  // Buscar en todos los vendedores. Cada hit incluye el vendedor + la entrada de numeros_fijos
  const hits = [];
  for (const v of vendedores) {
    for (const n of (v.numeros_fijos || [])) {
      if (String(n.numero).padStart(dig, '0') === numNorm) {
        hits.push({ vendedor: v, asignacion: n });
      }
    }
  }

  // Sin resultado
  if (hits.length === 0) {
    return (
      <div style={{ textAlign:'center', padding:'2.5rem 1rem', color:'var(--jordyn-muted)' }}>
        <div style={{ fontSize:'2.5rem', marginBottom:12 }}>🔍</div>
        <div style={{ fontWeight:800, marginBottom:6, color:'var(--jordyn-text)', fontSize:'1rem' }}>
          Número {numNorm} no asignado
        </div>
        <div style={{ fontSize:'.82rem', maxWidth:380, margin:'0 auto' }}>
          Este número no está asignado a ningún vendedor en esta rifa.
          Podría estar disponible o haber sido vendido a un cliente directo.
        </div>
      </div>
    );
  }

  // Estilos de badges
  const badgeSerie = (serie) => ({
    background: serie === 'A' ? '#0abfbc' : '#7c3aed',
    color: '#fff',
    padding: '2px 9px',
    borderRadius: 4,
    fontSize: '.7rem',
    fontWeight: 800,
    letterSpacing: 1,
    fontFamily: 'monospace',
  });

  const badgeOrigen = (origen) => ({
    background: origen === 'extra' ? 'rgba(59,130,246,.12)' : 'rgba(124,58,237,.08)',
    color:      origen === 'extra' ? '#2563eb' : '#7c3aed',
    border:    `1px solid ${origen === 'extra' ? 'rgba(59,130,246,.3)' : 'rgba(124,58,237,.2)'}`,
    padding: '2px 8px',
    borderRadius: 4,
    fontSize: '.65rem',
    fontWeight: 700,
    letterSpacing: .5,
    textTransform: 'uppercase',
  });

  return (
    <div>
      {/* Encabezado del resultado */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(124,58,237,.08), rgba(124,58,237,.03))',
        border: '1.5px solid rgba(124,58,237,.25)',
        borderRadius: 10,
        padding: '12px 16px',
        marginBottom: 14,
        display: 'flex', alignItems: 'center', gap: 14,
      }}>
        <div style={{
          fontSize: '1.8rem',
          fontFamily: 'monospace',
          fontWeight: 900,
          color: '#7c3aed',
          letterSpacing: 4,
          background: '#fff',
          border: '2px solid #7c3aed',
          padding: '4px 14px',
          borderRadius: 8,
          lineHeight: 1,
        }}>
          {numNorm}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '.72rem', color: '#7c3aed', fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase' }}>
            Resultado de búsqueda
          </div>
          <div style={{ fontSize: '.92rem', fontWeight: 700, color: 'var(--jordyn-text)', marginTop: 2 }}>
            {hits.length === 1
              ? `1 asignación encontrada`
              : `${hits.length} asignaciones encontradas`}
            {esSimultanea && hits.length > 1 && <span style={{ color: 'var(--jordyn-muted)', fontWeight: 500 }}> (Series A y B)</span>}
          </div>
        </div>
      </div>

      {/* Cards de cada vendedor que lo tiene */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {hits.map(({ vendedor: v, asignacion: a }, idx) => (
          <div key={`${v.vendedor_id}-${a.serie}-${a.origen}-${idx}`} style={{
            background: '#fff',
            border: '1.5px solid var(--jordyn-border)',
            borderRadius: 10,
            padding: '12px 16px',
            display: 'flex', alignItems: 'center', gap: 14,
            transition: 'box-shadow .15s, border-color .15s',
          }}
          onMouseEnter={e => {
            e.currentTarget.style.borderColor = '#7c3aed';
            e.currentTarget.style.boxShadow = '0 3px 12px rgba(124,58,237,.12)';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.borderColor = 'var(--jordyn-border)';
            e.currentTarget.style.boxShadow = 'none';
          }}>

            {/* Avatar con inicial */}
            <div style={{
              width: 42, height: 42, borderRadius: '50%',
              background: 'linear-gradient(135deg, #7c3aed, #9333ea)',
              color: '#fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontWeight: 900, fontSize: '1.05rem',
              flexShrink: 0,
            }}>
              {v.vendedor_nombre?.charAt(0).toUpperCase() || '?'}
            </div>

            {/* Info del vendedor */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontWeight: 700,
                fontSize: '.92rem',
                color: 'var(--jordyn-text)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}>
                {v.vendedor_nombre}
              </div>
              <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', marginTop: 2 }}>
                {v.cedula ? `C.I: ${v.cedula}` : 'Sin cédula'}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                {esSimultanea && <span style={badgeSerie(a.serie)}>Serie {a.serie}</span>}
                <span style={badgeOrigen(a.origen)}>
                  {a.origen === 'extra' ? '➕ Extra de esta rifa' : '📂 Categoría global'}
                </span>
              </div>
            </div>

            {/* Botón ver panel completo */}
            <button
              onClick={() => onAbrirVendedor(v.vendedor_id)}
              title="Abrir el panel del vendedor"
              style={{
                background: '#fff',
                border: '1.5px solid #7c3aed',
                color: '#7c3aed',
                borderRadius: 7,
                padding: '7px 12px',
                cursor: 'pointer',
                fontSize: '.72rem',
                fontWeight: 700,
                fontFamily: 'inherit',
                whiteSpace: 'nowrap',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                flexShrink: 0,
              }}
              onMouseEnter={e => { e.currentTarget.style.background = '#7c3aed'; e.currentTarget.style.color = '#fff'; }}
              onMouseLeave={e => { e.currentTarget.style.background = '#fff';    e.currentTarget.style.color = '#7c3aed'; }}
            >
              <i className="bi bi-eye"></i> Ver panel
            </button>
          </div>
        ))}
      </div>

      {/* Aviso de solo lectura */}
      <div style={{
        marginTop: 16,
        padding: '8px 12px',
        background: 'rgba(124,58,237,.04)',
        border: '1px dashed rgba(124,58,237,.25)',
        borderRadius: 6,
        fontSize: '.7rem',
        color: 'var(--jordyn-muted)',
        textAlign: 'center',
        fontStyle: 'italic',
      }}>
        ℹ️ Esta es solo una consulta. Para modificar la asignación, abre el panel del vendedor.
      </div>
    </div>
  );
}

/* ── Números por vendedor: compartir o imprimir la lista de cada uno ──────────
   Para que el vendedor reciba sus números ya ordenados (imagen para WhatsApp) o para
   imprimir en una misma hoja los números de todos los vendedores, uno tras otro. */
const escHtml = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));

function numerosDeVendedor(v, dig, soloDisponibles = false) {
  const lista = (v.numeros_fijos || [])
    .filter(n => !soloDisponibles || n.disponible !== false)
    .map(n => ({ numero: String(n.numero).padStart(dig, '0'), serie: n.serie || 'A' }));
  const series = [...new Set(lista.map(n => n.serie))].sort();
  return series.map(serie => ({ serie, numeros: [...new Set(lista.filter(n => n.serie === serie).map(n => n.numero))].sort() }));
}

function textoVendedor(rifa, v, dig, esSim) {
  const grupos = numerosDeVendedor(v, dig);
  const total = grupos.reduce((t, g) => t + g.numeros.length, 0);
  const filas = (nums) => { const out = []; for (let i = 0; i < nums.length; i += 6) out.push(nums.slice(i, i + 6).join(' · ')); return out.join('\n'); };
  const hora = fmtHoraSorteo(rifa.hora_sorteo);
  return [
    `🎟️ *${rifa.nombre}*`,
    `📅 Sorteo: ${fmtF(rifa.fecha_sorteo)}${hora ? ` · ${hora}` : ''}${rifa.loteria_ref ? ` · ${rifa.loteria_ref}` : ''}`,
    `🏆 Premio: ${rifa.premio || ''}`,
    `💰 Precio: ${fmtMonto(rifa.precio, rifa.moneda)} c/u`,
    '',
    `👤 Vendedor: *${v.vendedor_nombre}* — ${total} número${total === 1 ? '' : 's'}`,
    '',
    ...grupos.flatMap(g => [...(esSim ? [`*Serie ${g.serie}* (${g.numeros.length})`] : []), filas(g.numeros), '']),
  ].join('\n').trim();
}

// Bloque compacto de un vendedor: su nombre y sus números en cuadrícula.
// Van uno debajo del otro para que quepan varios vendedores en cada hoja.
function bloqueVendedorHtml(v, dig, esSim) {
  const grupos = numerosDeVendedor(v, dig);
  const total = grupos.reduce((t, g) => t + g.numeros.length, 0);
  return `<section class="vend">
    <div class="cab"><b>${escHtml(v.vendedor_nombre)}</b><span>${total} número${total === 1 ? '' : 's'}</span></div>
    ${grupos.map(g => `<div class="grupo">${esSim ? `<h2>Serie ${g.serie} · ${g.numeros.length}</h2>` : ''}<div class="nums">${g.numeros.map(n => `<span>${n}</span>`).join('')}</div></div>`).join('')}
  </section>`;
}

function imprimirHojas(rifa, vendedores, dig, esSim) {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) { toast.error('El navegador bloqueó la ventana de impresión'); return; }
  const hora = fmtHoraSorteo(rifa.hora_sorteo);
  const totalNums = vendedores.reduce((t, v) => t + numerosDeVendedor(v, dig).reduce((s, g) => s + g.numeros.length, 0), 0);
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Números por vendedor · ${escHtml(rifa.nombre)}</title>
    <style>
      *{box-sizing:border-box} body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:0;padding:18px}
      header{border-bottom:2px solid #111;padding-bottom:6px;margin-bottom:8px}
      h1{font-size:18px;margin:0 0 3px} header p{font-size:11px;margin:0;color:#333}
      .vend{break-inside:avoid;page-break-inside:avoid;border-bottom:1px dashed #999;padding:6px 0 7px}
      .cab{display:flex;align-items:baseline;gap:8px;margin-bottom:4px}
      .cab b{font-size:14px;text-transform:uppercase} .cab span{font-size:10px;color:#555;text-transform:uppercase;letter-spacing:1px}
      h2{font-size:10px;margin:3px 0 2px;text-transform:uppercase;color:#333}
      .nums{display:grid;grid-template-columns:repeat(auto-fill,minmax(42px,1fr));gap:3px}
      .nums span{border:1.2px solid #111;border-radius:4px;text-align:center;font-weight:bold;font-size:12px;padding:2px 0;letter-spacing:1px}
      @media print{body{padding:0} @page{size:portrait;margin:8mm}}
    </style></head><body>
    <header><h1>${escHtml(rifa.nombre)}</h1>
      <p>Sorteo: <b>${escHtml(fmtF(rifa.fecha_sorteo))}${hora ? ` · ${hora}` : ''}</b>${rifa.loteria_ref ? ` · ${escHtml(rifa.loteria_ref)}` : ''} · Premio: <b>${escHtml(rifa.premio || '')}</b> · Precio: <b>${escHtml(fmtMonto(rifa.precio, rifa.moneda))}</b> · ${vendedores.length} vendedor${vendedores.length === 1 ? '' : 'es'} · ${totalNums} números</p></header>
    ${vendedores.map(v => bloqueVendedorHtml(v, dig, esSim)).join('')}
    <script>window.onload=()=>setTimeout(()=>window.print(),400)<\/script></body></html>`);
  win.document.close();
}

function ModalCompartirVendedores({ rifa, onClose }) {
  const [data, setData]       = useState(null);
  const [busq, setBusq]       = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [copiado, setCopiado] = useState(null);
  const [previa, setPrevia]   = useState(null);   // imagen del vendedor lista para compartir
  const [estados, setEstados] = useState({});     // vendedor_id → su último envío por el WhatsApp del sistema
  const [editTel, setEditTel] = useState(null);   // { id, valor } del teléfono que se está escribiendo
  const [confirmar, setConfirmar] = useState(false);
  const [progreso, setProgreso]   = useState(null);   // { hechos, total } mientras se preparan las imágenes
  const turnoImagen = useRef(0);
  const dig = digitosRifa(rifa);
  const cargarEstados = useCallback(() => {
    API.get(`/rifas/${rifa.id}/envios-vendedores`)
      .then(r => setEstados(Object.fromEntries(r.data.map(e => [e.vendedor_id, e]))))
      .catch(() => {});
  }, [rifa.id]);
  const cargarVendedores = useCallback(() => {
    API.get(`/rifas/${rifa.id}/boleteria-vendedores`)
      .then(r => setData(r.data))
      .catch(() => { toast.error('No se pudieron cargar los números de los vendedores'); setData({ vendedores: [] }); });
  }, [rifa.id]);
  useEffect(() => {
    cargarVendedores();
    cargarEstados();
    const reloj = setInterval(cargarEstados, 20000);
    return () => clearInterval(reloj);
  }, [cargarVendedores, cargarEstados]);
  const esSim = !!data?.es_simultanea;
  const vendedores = (data?.vendedores || [])
    .filter(v => (v.numeros_fijos || []).length)
    .sort((a, b) => (!a.ubicacion - !b.ubicacion) || String(a.ubicacion || '').localeCompare(String(b.ubicacion || '')) || String(a.vendedor_nombre).localeCompare(String(b.vendedor_nombre)));
  const ubicaciones = [...new Set(vendedores.map(v => v.ubicacion).filter(Boolean))];
  const t = busq.trim().toLowerCase();
  const filtrando = !!(t || ubicacion);
  const vista = vendedores.filter(v =>
    (!t || String(v.vendedor_nombre).toLowerCase().includes(t)) && (!ubicacion || (v.ubicacion || '') === ubicacion));

  // Compartir abre la imagen ya hecha: el iPhone solo deja compartir archivos justo
  // después de tocar un botón, y armarla tarda demasiado para hacerlo de una vez.
  const cerrarPrevia = () => {
    turnoImagen.current += 1;
    setPrevia(p => { if (p?.url) URL.revokeObjectURL(p.url); return null; });
  };
  // Todos juntos de menor a mayor, sin decir la serie. Si tiene el mismo número
  // en las dos series, sale dos veces.
  const juntar = (lista) => lista.flatMap(g => g.numeros).sort();
  const disponiblesDe = (v) => juntar(numerosDeVendedor(v, dig, true));
  // La publicidad de su ciudad para hoy ("juega el sábado", "mañana" u "hoy"); si falta,
  // otra de su ciudad, luego la de las demás y por último la foto de la rifa
  const flyerDe = (v) => {
    const lista = data?.imagenes_ubicacion || [];
    const hoy = new Date(Date.now() - 4 * 3600000).toISOString().slice(0, 10);
    const faltan = Math.round((new Date(`${String(rifa.fecha_sorteo).slice(0, 10)}T12:00:00Z`) - new Date(`${hoy}T12:00:00Z`)) / 864e5);
    const momento = faltan <= 0 ? 'hoy' : faltan === 1 ? 'manana' : faltan >= 7 ? 'fecha' : 'dia';
    const de = (f) => f && (f[momento] || f.dia || f.fecha || f.imagen || f.manana || f.hoy);
    const k = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    const ciudad = k(v.ubicacion);
    // Si es un video, aquí se usa su portada (los números van sobre una imagen)
    return portadaDe((ciudad && de(lista.find(x => k(x.ubicacion) === ciudad)))
      || de(lista.find(x => x.ubicacion === '*')) || rifa.imagen_url);
  };

  const enviarUno = async (v) => {
    const { blob } = await generarImagenVendedor({ numeros: disponiblesDe(v), dig, imagen: flyerDe(v) });
    const imagen = await new Promise((resolve, reject) => {
      const lector = new FileReader();
      lector.onload = () => resolve(lector.result);
      lector.onerror = reject;
      lector.readAsDataURL(blob);
    });
    await API.post(`/rifas/${rifa.id}/vendedores/${v.vendedor_id}/enviar-numeros`, { imagen });
  };
  const enviarVarios = async (lista) => {
    setConfirmar(false);
    setProgreso({ hechos: 0, total: lista.length });
    let fallos = 0;
    for (let i = 0; i < lista.length; i++) {
      try { await enviarUno(lista[i]); } catch { fallos += 1; }
      setProgreso({ hechos: i + 1, total: lista.length });
    }
    setProgreso(null);
    cargarEstados();
    if (fallos) toast.error(`${fallos} no se pudieron poner en cola. Intenta de nuevo con esos vendedores`);
    if (lista.length > fallos) toast.success(`${lista.length - fallos} en cola para salir por WhatsApp`);
  };
  const guardarTelefono = async () => {
    try {
      const r = await API.put(`/vendedores/${editTel.id}`, { telefono: editTel.valor });
      setData(d => ({ ...d, vendedores: d.vendedores.map(v => v.vendedor_id === editTel.id ? { ...v, telefono: r.data.vendedor.telefono } : v) }));
      setEditTel(null);
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo guardar el teléfono'); }
  };

  const compartir = async (v) => {
    const numeros = disponiblesDe(v);
    const libres = numeros.length;
    if (!libres) { toast.info(`${v.vendedor_nombre} ya no tiene números disponibles`); return; }
    const asignados = juntar(numerosDeVendedor(v, dig)).length;
    const turno = ++turnoImagen.current;
    setPrevia({ v, cargando: true, libres, asignados });
    try {
      const { blob, conFoto } = await generarImagenVendedor({ numeros, dig, imagen: flyerDe(v) });
      if (turno !== turnoImagen.current) return;
      const nombre = `Numeros ${rifa.nombre} ${v.vendedor_nombre}.jpg`.replace(/[\\/:*?"<>|]/g, '');
      setPrevia({ v, libres, asignados, url: URL.createObjectURL(blob), archivo: new File([blob], nombre, { type: 'image/jpeg' }), conFoto });
    } catch {
      if (turno !== turnoImagen.current) return;
      setPrevia(null);
      toast.error('No se pudo crear la imagen');
    }
  };
  const compartirImagen = async () => {
    try { await navigator.share({ files: [previa.archivo], title: `${rifa.nombre} · ${previa.v.vendedor_nombre}` }); }
    catch (e) { if (e?.name !== 'AbortError') toast.error('No se pudo compartir. Descarga la imagen y envíala por WhatsApp'); }
  };
  const paraEnviar = vista.filter(v => v.telefono && disponiblesDe(v).length);
  const sinTelefono = vista.filter(v => !v.telefono && disponiblesDe(v).length).length;
  const nuevos = paraEnviar.filter(v => !estados[v.vendedor_id] || estados[v.vendedor_id].frio).length;
  const ESTADO_ENVIO = {
    en_cola:           ['En cola', '#b37700'],
    enviando:          ['Enviando…', '#b37700'],
    esperando_cliente: ['Espera por el tope diario', '#b37700'],
    enviado:           ['Enviado', '#128c7e'],
    error:             ['No salió', '#c0392b'],
  };

  const copiar = async (v) => {
    try { await navigator.clipboard.writeText(textoVendedor(rifa, v, dig, esSim)); setCopiado(v.vendedor_id); setTimeout(() => setCopiado(null), 2000); toast.success(`Números de ${v.vendedor_nombre} copiados`); }
    catch { toast.error('No se pudo copiar'); }
  };

  return (
    <div onClick={e => e.target === e.currentTarget && onClose()}
      style={{ position:'fixed', inset:0, zIndex:10500, background:'rgba(8,22,22,0.75)', backdropFilter:'blur(6px)', display:'flex', alignItems:'center', justifyContent:'center', padding:'1rem' }}>
      <div style={{ background:'#fff', borderRadius:16, width:'100%', maxWidth:620, maxHeight:'90vh', display:'flex', flexDirection:'column', overflow:'hidden', boxShadow:'0 24px 60px rgba(0,0,0,.3)' }}>
        <div style={{ background:'linear-gradient(135deg,#0a3d62,#0abfbc)', color:'#fff', padding:'14px 18px', display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:10 }}>
          <div>
            <div style={{ fontWeight:800, fontSize:'1rem' }}><i className="bi bi-share-fill me-2"></i>Números por vendedor</div>
            <div style={{ fontSize:'.74rem', opacity:.85, marginTop:2 }}>{rifa.nombre} · envía a cada uno su imagen o imprime todos juntos en pocas hojas</div>
          </div>
          <button onClick={onClose} aria-label="Cerrar" style={{ background:'rgba(255,255,255,.2)', border:'none', color:'#fff', width:30, height:30, borderRadius:'50%', cursor:'pointer' }}><i className="bi bi-x-lg"></i></button>
        </div>
        <div style={{ padding:'12px 18px', borderBottom:'1px solid var(--jordyn-border)', display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' }}>
          <div style={{ position:'relative', flex:'1 1 200px' }}>
            <i className="bi bi-search" style={{ position:'absolute', left:11, top:'50%', transform:'translateY(-50%)', color:'var(--jordyn-muted)', fontSize:'.85rem' }}></i>
            <input className="jd-input" value={busq} onChange={e => setBusq(e.target.value)} placeholder="Buscar vendedor…" aria-label="Buscar vendedor" style={{ paddingLeft:32 }} />
          </div>
          {ubicaciones.length > 0 && (
            <select className="jd-select" value={ubicacion} onChange={e => { setUbicacion(e.target.value); setConfirmar(false); }} aria-label="Filtrar por ciudad o ubicación" style={{ flex:'1 1 150px', width:'auto' }}>
              <option value="">Todas las ubicaciones</option>
              {ubicaciones.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          )}
          <button disabled={!paraEnviar.length || !!progreso} onClick={() => setConfirmar(true)} title="Le llega a cada vendedor su imagen desde el WhatsApp del sistema"
            style={{ background:'#128c7e', border:'none', color:'#fff', borderRadius:8, padding:'8px 12px', cursor:'pointer', fontSize:'.78rem', fontWeight:700, opacity: paraEnviar.length ? 1 : .55 }}>
            <i className="bi bi-send-fill me-1"></i>{progreso ? `Preparando ${progreso.hechos} de ${progreso.total}…` : `Enviar a cada uno (${paraEnviar.length})`}
          </button>
          <button className="btn-jordyn" disabled={!vista.length} onClick={() => imprimirHojas(rifa, vista, dig, esSim)} title="Todos los vendedores seguidos, varios por hoja" style={{ fontSize:'.78rem' }}>
            <i className="bi bi-printer-fill me-1"></i>Imprimir {filtrando ? `estos ${vista.length}` : `todos (${vendedores.length})`}
          </button>
        </div>
        {confirmar && (
          <div style={{ padding:'12px 18px', background:'#f0fbf8', borderBottom:'1px solid var(--jordyn-border)', fontSize:'.8rem', lineHeight:1.5 }}>
            <b>¿Enviar la imagen a {paraEnviar.length} vendedor{paraEnviar.length === 1 ? '' : 'es'}?</b> Le llega a cada uno desde el WhatsApp del sistema, con sus números disponibles.
            {nuevos > 0 && <> Los que nunca le han escrito a ese WhatsApp salen de uno en uno, con unos minutos entre cada uno y solo de día, para que no lo bloqueen.</>}
            {sinTelefono > 0 && <> {sinTelefono} sin teléfono no {sinTelefono === 1 ? 'lo recibirá' : 'lo recibirán'}.</>}
            <div style={{ display:'flex', gap:8, marginTop:8 }}>
              <button onClick={() => enviarVarios(paraEnviar)} style={{ background:'#128c7e', border:'none', color:'#fff', borderRadius:8, padding:'7px 14px', cursor:'pointer', fontSize:'.78rem', fontWeight:700 }}>Sí, enviar</button>
              <button onClick={() => setConfirmar(false)} style={{ background:'#fff', border:'1.5px solid var(--jordyn-border)', borderRadius:8, padding:'7px 14px', cursor:'pointer', fontSize:'.78rem', fontWeight:700 }}>Cancelar</button>
            </div>
          </div>
        )}
        <div style={{ overflowY:'auto', padding:'10px 18px 16px' }}>
          {!data ? (
            <div style={{ display:'flex', justifyContent:'center', padding:'2rem' }}><div className="jd-spinner" style={{ width:32, height:32 }}></div></div>
          ) : vista.length === 0 ? (
            <div style={{ textAlign:'center', padding:'2rem 1rem', color:'var(--jordyn-muted)', fontSize:'.85rem' }}>{vendedores.length ? 'Ningún vendedor coincide' : 'Esta rifa no tiene números asignados a vendedores'}</div>
          ) : vista.map(v => {
            const grupos = numerosDeVendedor(v, dig);
            const total = grupos.reduce((s, g) => s + g.numeros.length, 0);
            const todos = grupos.flatMap(g => g.numeros);
            const envio = estados[v.vendedor_id];
            const [textoEnvio, colorEnvio] = ESTADO_ENVIO[envio?.estado] || [];
            return (
              <div key={v.vendedor_id} style={{ border:'1px solid var(--jordyn-border)', borderRadius:12, padding:'10px 12px', marginBottom:8 }}>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                  <div style={{ minWidth:0 }}>
                    <b style={{ fontSize:'.9rem' }}>{v.vendedor_nombre}</b>
                    {v.ubicacion && <span style={{ marginLeft:6, fontSize:'.68rem', color:'var(--jordyn-muted)' }}><i className="bi bi-geo-alt-fill"></i> {v.ubicacion}</span>}
                    <span style={{ marginLeft:8, background:'rgba(124,58,237,.12)', color:'#7c3aed', borderRadius:20, padding:'1px 8px', fontSize:'.7rem', fontWeight:800 }}>{total}</span>
                    {esSim && <span style={{ marginLeft:6, fontSize:'.68rem', color:'var(--jordyn-muted)' }}>{grupos.map(g => `${g.serie}: ${g.numeros.length}`).join(' · ')}</span>}
                  </div>
                  <div style={{ display:'flex', gap:6 }}>
                    <button onClick={() => compartir(v)} title="Crear la imagen con sus números para WhatsApp"
                      style={{ background:'rgba(37,211,102,.1)', border:'1.5px solid rgba(37,211,102,.5)', color:'#128c7e', borderRadius:8, padding:'5px 10px', cursor:'pointer', fontSize:'.74rem', fontWeight:700 }}>
                      <i className="bi bi-image me-1"></i>Compartir
                    </button>
                    <button onClick={() => copiar(v)} title="Copiar la lista en texto"
                      style={{ background:'#fff', border:'1.5px solid var(--jordyn-border)', color:'var(--jordyn-text)', borderRadius:8, padding:'5px 10px', cursor:'pointer', fontSize:'.74rem', fontWeight:700 }}>
                      <i className={`bi ${copiado === v.vendedor_id ? 'bi-check2' : 'bi-clipboard'} me-1`}></i>{copiado === v.vendedor_id ? 'Copiado' : 'Copiar'}
                    </button>
                    <button onClick={() => imprimirHojas(rifa, [v], dig, esSim)} title="Imprimir su hoja"
                      style={{ background:'rgba(240,165,0,.08)', border:'1.5px solid rgba(240,165,0,.4)', color:'#b37700', borderRadius:8, padding:'5px 10px', cursor:'pointer', fontSize:'.74rem', fontWeight:700 }}>
                      <i className="bi bi-printer me-1"></i>Hoja
                    </button>
                  </div>
                </div>
                <div style={{ fontSize:'.74rem', color:'var(--jordyn-muted)', marginTop:6, letterSpacing:.5, lineHeight:1.6, wordBreak:'break-word' }}>
                  {todos.slice(0, 30).join(' · ')}{todos.length > 30 ? ` … y ${todos.length - 30} más` : ''}
                </div>
                <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', marginTop:6, fontSize:'.74rem' }}>
                  {editTel?.id === v.vendedor_id ? (
                    <>
                      <input className="jd-input" type="tel" inputMode="tel" autoFocus value={editTel.valor} onChange={e => setEditTel(p => ({ ...p, valor: e.target.value }))}
                        placeholder="04121234567 o 573001234567" aria-label={`Teléfono de ${v.vendedor_nombre}`} style={{ flex:'1 1 170px', padding:'6px 10px', fontSize:'.8rem' }} />
                      <button onClick={guardarTelefono} style={{ background:'#128c7e', border:'none', color:'#fff', borderRadius:8, padding:'6px 10px', cursor:'pointer', fontWeight:700 }}>Guardar</button>
                      <button onClick={() => setEditTel(null)} aria-label="Cancelar" style={{ background:'none', border:'none', cursor:'pointer', color:'var(--jordyn-muted)' }}><i className="bi bi-x-lg"></i></button>
                    </>
                  ) : (
                    <>
                      <button onClick={() => setEditTel({ id: v.vendedor_id, valor: v.telefono || '' })} style={{ background:'none', border:'none', padding:0, cursor:'pointer', color: v.telefono ? 'var(--jordyn-muted)' : '#7c3aed', fontWeight:700 }}>
                        <i className={`bi ${v.telefono ? 'bi-telephone' : 'bi-plus-circle'} me-1`}></i>{v.telefono || 'Agregar teléfono'}
                      </button>
                      {v.telefono && disponiblesDe(v).length > 0 && (
                        <button disabled={!!progreso} onClick={() => enviarVarios([v])} style={{ background:'none', border:'none', padding:0, cursor:'pointer', color:'#128c7e', fontWeight:700 }}>
                          <i className="bi bi-send me-1"></i>Enviar
                        </button>
                      )}
                      {textoEnvio && <span title={envio.error || undefined} style={{ color:colorEnvio, fontWeight:700 }}>{textoEnvio}</span>}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {previa && (
        <div onClick={e => e.target === e.currentTarget && cerrarPrevia()}
          style={{ position:'fixed', inset:0, zIndex:10600, background:'rgba(8,22,22,0.88)', display:'flex', alignItems:'center', justifyContent:'center', padding:'1rem' }}>
          <div style={{ background:'#fff', borderRadius:16, width:'100%', maxWidth:440, maxHeight:'92vh', display:'flex', flexDirection:'column', overflow:'hidden' }}>
            <div style={{ padding:'11px 14px', display:'flex', justifyContent:'space-between', alignItems:'center', gap:8, borderBottom:'1px solid var(--jordyn-border)' }}>
              <div style={{ minWidth:0 }}>
                <b style={{ fontSize:'.88rem', overflowWrap:'anywhere' }}>{previa.v.vendedor_nombre}</b>
                <div style={{ fontSize:'.7rem', color:'var(--jordyn-muted)' }}>{previa.libres} disponibles de {previa.asignados} asignados</div>
              </div>
              <button onClick={cerrarPrevia} aria-label="Cerrar" style={{ background:'rgba(0,0,0,.06)', border:'none', width:28, height:28, borderRadius:'50%', cursor:'pointer', flexShrink:0 }}><i className="bi bi-x-lg"></i></button>
            </div>
            <div style={{ overflowY:'auto', flex:1, minHeight:0, background:'#f2f4f4', padding:previa.url ? 10 : 0 }}>
              {previa.url
                ? <img src={previa.url} alt={`Números de ${previa.v.vendedor_nombre}`} style={{ width:'100%', display:'block', borderRadius:8 }} />
                : <div style={{ display:'flex', justifyContent:'center', padding:'3rem' }}><div className="jd-spinner" style={{ width:32, height:32 }}></div></div>}
            </div>
            {previa.url && (
              <div style={{ padding:'10px 14px 12px', borderTop:'1px solid var(--jordyn-border)' }}>
                {!previa.conFoto && <div style={{ fontSize:'.72rem', color:'#b37700', marginBottom:8 }}>{rifa.imagen_url ? 'No se pudo cargar la publicidad de la rifa: la imagen salió sin ella.' : 'Esta rifa no tiene publicidad cargada.'}</div>}
                <div style={{ display:'flex', gap:8 }}>
                  {navigator.canShare?.({ files: [previa.archivo] }) && (
                    <button onClick={compartirImagen} style={{ flex:1, background:'#128c7e', border:'none', color:'#fff', borderRadius:8, padding:'9px 10px', cursor:'pointer', fontSize:'.82rem', fontWeight:700 }}>
                      <i className="bi bi-whatsapp me-1"></i>Compartir
                    </button>
                  )}
                  <a href={previa.url} download={previa.archivo.name} style={{ flex:1, textAlign:'center', textDecoration:'none', background:'#fff', border:'1.5px solid var(--jordyn-border)', color:'var(--jordyn-text)', borderRadius:8, padding:'8px 10px', fontSize:'.82rem', fontWeight:700 }}>
                    <i className="bi bi-download me-1"></i>Descargar
                  </a>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Reparto aleatorio "surtido" ──────────────────────────────
   Elige `cant` números al azar pero repartidos por todas las centenas
   (000–099, 100–199 … 900–999; en 4 cifras por millares, en 2 por decenas):
   cada número va a la centena donde el vendedor tiene MENOS números (contando los
   que ya tenía), así un vendedor de 10 queda con uno por centena y uno de 15 con
   uno por centena más 5 repartidos. Si una centena se agotó, se sigue con las demás. */
export function repartirPorCentenas(disponibles, cant, dig, yaTiene = []) {
  const tam = 10 ** dig / 10;                                   // tamaño de cada grupo (centena)
  const grupo = (n) => Math.min(9, Math.floor(Number(n) / tam));
  const libres = Array.from({ length: 10 }, () => []);
  for (const n of disponibles) libres[grupo(n)].push(String(n).padStart(dig, '0'));
  const tiene = Array(10).fill(0);
  for (const n of yaTiene) tiene[grupo(n)]++;
  const elegidos = [];
  while (elegidos.length < cant) {
    const conLibres = libres.map((l, g) => g).filter(g => libres[g].length);
    if (!conLibres.length) break;
    const minimo = Math.min(...conLibres.map(g => tiene[g]));
    const empatados = conLibres.filter(g => tiene[g] === minimo);
    const g = empatados[Math.floor(Math.random() * empatados.length)];   // entre empatados, al azar
    const i = Math.floor(Math.random() * libres[g].length);
    elegidos.push(libres[g].splice(i, 1)[0]);
    tiene[g]++;
  }
  return elegidos;
}

/* ── Sub-componente: panel de un vendedor en boletería ──
   Muestra fijos + extras mezclados, con badge azul "EXTRA" para
   los números que solo aplican a esta rifa (no afectan categorías). */
function PanelVendedorBoleteria({ vendedor, rifa, esSimultanea, disponiblesA, disponiblesB, abierto, onToggle, onAsignar, onQuitar, onQuitarVarios, saving }) {
  const dig = digitosRifa(rifa);
  // Números marcados para borrar (clave: numero|serie|origen)
  const [paraBorrar, setParaBorrar] = useState(new Set());
  const claveDe = (n) => `${n.numero}|${n.serie}|${n.origen}`;
  const [tabSerie,      setTabSerie]      = useState('A'); // tab activa para agregar (A o B)
  const [modoAgregar,   setModoAgregar]   = useState('aleatorio'); // 'aleatorio' | 'manual'
  const [cantAleatorio, setCantAleatorio] = useState('');
  const [seleccionados, setSeleccionados] = useState(new Set());

  // Números que ya tiene este vendedor en esta rifa, agrupados por serie.
  // Cada item conserva `origen` ('fijo' | 'extra') para mostrar el badge.
  const todos = (vendedor.numeros_fijos || []).map(n => ({
    numero: String(n.numero).padStart(dig, '0'),
    serie:  n.serie || 'A',
    origen: n.origen || 'fijo',
  }));

  const fijosA      = todos.filter(n => n.serie === 'A');
  const fijosB      = todos.filter(n => n.serie === 'B');
  const totalFijos  = todos.length;
  const totalExtras = todos.filter(n => n.origen === 'extra').length;

  // Para calcular disponibles, comparamos solo por número
  const numsA = fijosA.map(n => n.numero);
  const numsB = fijosB.map(n => n.numero);

  const disponiblesActivos = tabSerie === 'A'
    ? disponiblesA.filter(n => !numsA.includes(String(n).padStart(dig, '0')))
    : disponiblesB.filter(n => !numsB.includes(String(n).padStart(dig, '0')));

  // ── Selección para borrar varios ──
  const marcados = todos.filter(n => paraBorrar.has(claveDe(n)));
  const todosMarcados = totalFijos > 0 && marcados.length === totalFijos;
  const toggleBorrar = (item) => setParaBorrar(prev => {
    const next = new Set(prev);
    const k = claveDe(item);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next;
  });
  const marcarGrupo = (items) => setParaBorrar(prev => {
    const next = new Set(prev);
    const yaTodos = items.every(n => next.has(claveDe(n)));
    items.forEach(n => { if (yaTodos) next.delete(claveDe(n)); else next.add(claveDe(n)); });
    return next;
  });
  const handleBorrarMarcados = async () => {
    if (!marcados.length) return;
    const fijosN = marcados.filter(n => n.origen !== 'extra').length;
    const aviso = fijosN > 0
      ? `\n\nOjo: ${fijosN} ${fijosN === 1 ? 'es número fijo' : 'son números fijos'} del vendedor: también ${fijosN === 1 ? 'se quita' : 'se quitan'} de sus números fijos en la categoría de esta rifa.`
      : '';
    if (!window.confirm(`¿Quitarle ${marcados.length === totalFijos ? `TODOS los números (${marcados.length})` : `${marcados.length} número(s)`} a ${vendedor.vendedor_nombre} en esta rifa?${aviso}`)) return;
    const ok = await onQuitarVarios(marcados.map(({ numero, serie, origen }) => ({ numero, serie, origen })));
    if (ok) setParaBorrar(new Set());
  };

  const toggleSeleccion = (n) => {
    setSeleccionados(prev => {
      const next = new Set(prev);
      if (next.has(n)) next.delete(n); else next.add(n);
      return next;
    });
  };

  const handleAgregarAleatorio = async () => {
    const cant = parseInt(cantAleatorio);
    if (!cant || cant < 1) { toast.error('Ingresa una cantidad válida'); return; }
    if (cant > disponiblesActivos.length) { toast.error(`Solo hay ${disponiblesActivos.length} disponibles`); return; }
    // Al azar pero surtidos: repartidos por centenas, teniendo en cuenta los que ya tiene en esa serie
    const picks = repartirPorCentenas(disponiblesActivos, cant, dig, tabSerie === 'A' ? numsA : numsB);
    await onAsignar(picks, tabSerie);
    setCantAleatorio('');
  };

  const handleAgregarManual = async () => {
    if (seleccionados.size === 0) { toast.error('Selecciona al menos un número'); return; }
    const nums = [...seleccionados].map(n => String(n).padStart(dig, '0'));
    await onAsignar(nums, tabSerie);
    setSeleccionados(new Set());
  };

  const colorSerie = (s) => s === 'A'
    ? { bg:'#f0f5ff', border:'#4361ee44', color:'#4361ee' }
    : { bg:'#fff0f5', border:'#e91e8c44', color:'#e91e8c' };

  const badgeExtra = {
    background:'#0ea5e9', color:'#fff', fontSize:'.55rem',
    fontWeight:900, letterSpacing:.5, padding:'1px 4px',
    borderRadius:4, lineHeight:1.1, marginLeft:4, textTransform:'uppercase',
  };

  // Render de un chip de número con badge si es extra
  const renderChip = (item, cs) => {
    const esExtra = item.origen === 'extra';
    const marcado = paraBorrar.has(claveDe(item));
    const stylesChip = marcado
      ? { bg:'#ffe9eb', border:'#e63946', color:'#c0303a' }
      : esExtra
        ? { bg:'#ecfeff', border:'#0ea5e9', color:'#0369a1' }
        : cs;
    return (
      <div key={`${item.numero}-${item.serie}-${item.origen}`}
        role="checkbox" aria-checked={marcado} tabIndex={0}
        onClick={() => toggleBorrar(item)}
        onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggleBorrar(item); } }}
        style={{
          display:'flex', alignItems:'center', gap:3, cursor:'pointer', userSelect:'none',
          background:stylesChip.bg,
          border:`1.5px solid ${stylesChip.border}`,
          boxShadow: marcado ? '0 0 0 2px rgba(230,57,70,.18)' : 'none',
          borderRadius:8, padding:'3px 8px', position:'relative',
        }}
        title={`${marcado ? 'Quitar de la selección' : 'Seleccionar para borrar'} · ${esExtra ? 'número extra de esta rifa' : 'número fijo del vendedor'}`}>
        {marcado && <i className="bi bi-check-circle-fill" style={{ fontSize:'.7rem', color:'#e63946' }}></i>}
        <span style={{ fontWeight:900, fontSize:'.82rem', color:stylesChip.color, letterSpacing:1 }}>
          {item.numero}
        </span>
        {esExtra && <span style={badgeExtra}>EXTRA</span>}
        <button onClick={e => { e.stopPropagation(); onQuitar(item.numero, item.serie, item.origen); }} disabled={saving}
          style={{ background:'none', border:'none', color:'#e63946', cursor:'pointer', padding:'0 2px', fontSize:'.7rem', opacity:saving?0.4:0.7, lineHeight:1 }}
          title={`Quitar ${item.numero} ${item.serie}${esExtra ? ' (extra)' : ''}`}>
          ✕
        </button>
      </div>
    );
  };

  return (
    <div style={{ border:'1.5px solid rgba(124,58,237,.2)', borderRadius:12, overflow:'hidden' }}>

      {/* Cabecera del vendedor — clic para abrir/cerrar */}
      <div onClick={onToggle} style={{ display:'flex', alignItems:'center', gap:12, padding:'12px 16px', background: abierto ? 'rgba(124,58,237,.06)' : '#fff', cursor:'pointer', userSelect:'none' }}>
        <div style={{ width:36, height:36, borderRadius:'50%', background:'linear-gradient(135deg,#7c3aed,#9333ea)', display:'flex', alignItems:'center', justifyContent:'center', color:'#fff', fontWeight:900, fontSize:'.9rem', flexShrink:0 }}>
          {vendedor.vendedor_nombre?.charAt(0).toUpperCase()}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontWeight:700, fontSize:'.92rem', color:'var(--jordyn-text)' }}>{vendedor.vendedor_nombre}</div>
          {vendedor.cedula && <div style={{ fontSize:'.65rem', color:'var(--jordyn-muted)' }}>CC {vendedor.cedula}</div>}
        </div>

        {/* Resumen de series */}
        <div style={{ display:'flex', gap:6, flexWrap:'wrap', justifyContent:'flex-end', alignItems:'center' }}>
          {esSimultanea ? (
            <>
              {fijosA.length > 0 && (
                <span style={{ ...colorSerie('A'), borderRadius:20, padding:'3px 10px', fontSize:'.68rem', fontWeight:800, border:`1px solid ${colorSerie('A').border}`, background:colorSerie('A').bg, color:colorSerie('A').color }}>
                  A: {fijosA.length}
                </span>
              )}
              {fijosB.length > 0 && (
                <span style={{ ...colorSerie('B'), borderRadius:20, padding:'3px 10px', fontSize:'.68rem', fontWeight:800, border:`1px solid ${colorSerie('B').border}`, background:colorSerie('B').bg, color:colorSerie('B').color }}>
                  B: {fijosB.length}
                </span>
              )}
              {totalFijos === 0 && <span style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', fontStyle:'italic' }}>Sin números</span>}
            </>
          ) : (
            <span style={{ background:'rgba(124,58,237,.08)', border:'1px solid rgba(124,58,237,.2)', borderRadius:20, padding:'3px 10px', fontSize:'.68rem', fontWeight:800, color:'#7c3aed' }}>
              {totalFijos} número(s)
            </span>
          )}
          {totalExtras > 0 && (
            <span style={{ background:'#0ea5e9', color:'#fff', borderRadius:20, padding:'3px 10px', fontSize:'.65rem', fontWeight:900, letterSpacing:.5 }}>
              +{totalExtras} EXTRA
            </span>
          )}
        </div>

        <i className={`bi bi-chevron-${abierto ? 'up' : 'down'}`} style={{ color:'var(--jordyn-muted)', flexShrink:0 }}></i>
      </div>

      {/* Panel expandido */}
      {abierto && (
        <div style={{ borderTop:'1px solid rgba(124,58,237,.1)', background:'#fafafa' }}>

          {/* ── Sección: Números actuales (fijos + extras) ── */}
          <div style={{ padding:'14px 16px', borderBottom:'1px solid rgba(124,58,237,.08)' }}>
            <div style={{ fontSize:'.65rem', fontWeight:800, color:'#7c3aed', textTransform:'uppercase', letterSpacing:'1px', marginBottom:10, display:'flex', alignItems:'center', gap:6, flexWrap:'wrap' }}>
              <i className="bi bi-ticket-perforated-fill"></i> NÚMEROS DEL VENDEDOR EN ESTA RIFA
              <span style={{ background:'rgba(124,58,237,.1)', borderRadius:20, padding:'1px 8px', fontWeight:700 }}>{totalFijos}</span>
              {totalExtras > 0 && (
                <span style={{ background:'#0ea5e9', color:'#fff', borderRadius:20, padding:'1px 8px', fontWeight:800, fontSize:'.6rem' }}>
                  {totalExtras} extra(s)
                </span>
              )}
            </div>

            {/* Leyenda visual cuando hay extras */}
            {totalExtras > 0 && (
              <div style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', marginBottom:10, background:'#fff', padding:'6px 10px', borderRadius:8, border:'1px dashed #0ea5e955' }}>
                <i className="bi bi-info-circle" style={{ color:'#0ea5e9', marginRight:4 }}></i>
                Los <strong style={{ color:'#0369a1' }}>números EXTRA</strong> solo aplican a esta rifa y no aparecen en los números fijos del vendedor.
              </div>
            )}

            {/* Borrar varios: seleccionar todos, por grupo o tocando cada número */}
            {totalFijos > 0 && (
              <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom:10, padding:'8px 10px', borderRadius:10,
                background: marcados.length ? '#fff5f5' : '#fff', border:`1px solid ${marcados.length ? '#ffcccc' : 'rgba(124,58,237,.15)'}` }}>
                <label style={{ display:'inline-flex', alignItems:'center', gap:6, fontSize:'.74rem', fontWeight:700, color:'var(--jordyn-text)', cursor:'pointer' }}>
                  <input type="checkbox" checked={todosMarcados} onChange={() => setParaBorrar(todosMarcados ? new Set() : new Set(todos.map(claveDe)))}
                    style={{ width:16, height:16, accentColor:'#e63946' }} />
                  Seleccionar todos ({totalFijos})
                </label>
                {totalExtras > 0 && totalExtras < totalFijos && (
                  <button type="button" onClick={() => marcarGrupo(todos.filter(n => n.origen === 'extra'))}
                    style={{ background:'#ecfeff', border:'1px solid #0ea5e9', color:'#0369a1', borderRadius:20, padding:'2px 10px', fontSize:'.68rem', fontWeight:700, cursor:'pointer' }}>
                    Solo extras ({totalExtras})
                  </button>
                )}
                {esSimultanea && fijosA.length > 0 && fijosB.length > 0 && ['A','B'].map(sr => (
                  <button key={sr} type="button" onClick={() => marcarGrupo(sr === 'A' ? fijosA : fijosB)}
                    style={{ background:colorSerie(sr).bg, border:`1px solid ${colorSerie(sr).border}`, color:colorSerie(sr).color, borderRadius:20, padding:'2px 10px', fontSize:'.68rem', fontWeight:700, cursor:'pointer' }}>
                    Serie {sr} ({(sr === 'A' ? fijosA : fijosB).length})
                  </button>
                ))}
                <span style={{ fontSize:'.68rem', color:'var(--jordyn-muted)' }}>
                  {marcados.length ? `${marcados.length} seleccionado${marcados.length === 1 ? '' : 's'}` : 'o toca los números que quieras borrar'}
                </span>
                {marcados.length > 0 && (
                  <span style={{ marginLeft:'auto', display:'inline-flex', gap:6 }}>
                    <button type="button" onClick={() => setParaBorrar(new Set())} disabled={saving}
                      style={{ background:'transparent', border:'1px solid var(--jordyn-border)', color:'var(--jordyn-muted)', borderRadius:8, padding:'5px 10px', fontSize:'.72rem', fontWeight:700, cursor:'pointer' }}>
                      Cancelar
                    </button>
                    <button type="button" onClick={handleBorrarMarcados} disabled={saving}
                      style={{ background:'#e63946', border:'none', color:'#fff', borderRadius:8, padding:'5px 12px', fontSize:'.72rem', fontWeight:800, cursor:'pointer', opacity: saving ? .6 : 1 }}>
                      <i className="bi bi-trash3-fill me-1"></i>Borrar {marcados.length}
                    </button>
                  </span>
                )}
              </div>
            )}

            {totalFijos === 0 ? (
              <div style={{ fontSize:'.78rem', color:'var(--jordyn-muted)', fontStyle:'italic', padding:'8px 0' }}>
                Este vendedor no tiene números en esta rifa todavía.
              </div>
            ) : esSimultanea ? (
              <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                {['A','B'].map(serie => {
                  const items = serie === 'A' ? fijosA : fijosB;
                  if (!items.length) return null;
                  const cs = colorSerie(serie);
                  return (
                    <div key={serie}>
                      <div style={{ fontSize:'.6rem', fontWeight:800, color:cs.color, textTransform:'uppercase', letterSpacing:'1px', marginBottom:6, display:'flex', alignItems:'center', gap:5 }}>
                        <span style={{ background:cs.bg, border:`1px solid ${cs.border}`, borderRadius:4, padding:'1px 7px', color:cs.color }}>SERIE {serie}</span>
                        {items.length} números
                      </div>
                      <div style={{ display:'flex', flexWrap:'wrap', gap:5 }}>
                        {items.map(item => renderChip(item, cs))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ display:'flex', flexWrap:'wrap', gap:5 }}>
                {fijosA.map(item => renderChip(item, { bg:'rgba(124,58,237,.07)', border:'rgba(124,58,237,.2)', color:'#7c3aed' }))}
              </div>
            )}
          </div>

          {/* ── Sección: Agregar números ── */}
          <div style={{ padding:'14px 16px' }}>
            <div style={{ fontSize:'.65rem', fontWeight:800, color:'#059669', textTransform:'uppercase', letterSpacing:'1px', marginBottom:12, display:'flex', alignItems:'center', gap:6, flexWrap:'wrap' }}>
              <i className="bi bi-plus-circle-fill"></i> AGREGAR NÚMEROS EXTRA A ESTA RIFA
              <span style={{ fontSize:'.6rem', color:'var(--jordyn-muted)', fontWeight:600, letterSpacing:0, textTransform:'none' }}>
                (no se agregan a los fijos del vendedor)
              </span>
            </div>

            {/* Tabs de serie (solo en simultánea) */}
            {esSimultanea && (
              <div style={{ display:'flex', gap:6, marginBottom:14 }}>
                {['A','B'].map(s => {
                  const cs = colorSerie(s);
                  const disp = s === 'A'
                    ? disponiblesA.filter(n => !numsA.includes(String(n).padStart(dig, '0'))).length
                    : disponiblesB.filter(n => !numsB.includes(String(n).padStart(dig, '0'))).length;
                  return (
                    <button key={s} onClick={() => { setTabSerie(s); setSeleccionados(new Set()); setCantAleatorio(''); }}
                      style={{
                        flex:1, padding:'8px', borderRadius:8, cursor:'pointer', fontWeight:700, fontSize:'.82rem',
                        background: tabSerie===s ? cs.bg : '#fff',
                        border: `1.5px solid ${tabSerie===s ? cs.color : 'var(--jordyn-border)'}`,
                        color: tabSerie===s ? cs.color : 'var(--jordyn-muted)',
                      }}>
                      Serie {s} <span style={{ fontSize:'.7rem', opacity:.8 }}>({disp} disp.)</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Tabs modo: aleatorio / manual */}
            <div style={{ display:'flex', gap:6, marginBottom:14 }}>
              {['aleatorio','manual'].map(m => (
                <button key={m} onClick={() => { setModoAgregar(m); setSeleccionados(new Set()); }}
                  style={{
                    flex:1, padding:'7px', borderRadius:8, cursor:'pointer', fontWeight:600, fontSize:'.78rem',
                    background: modoAgregar===m ? 'rgba(5,150,105,.08)' : '#fff',
                    border: `1.5px solid ${modoAgregar===m ? 'rgba(5,150,105,.4)' : 'var(--jordyn-border)'}`,
                    color: modoAgregar===m ? '#059669' : 'var(--jordyn-muted)',
                  }}>
                  {m === 'aleatorio' ? '🎲 Aleatorio' : '☑️ Seleccionar'}
                </button>
              ))}
            </div>

            {disponiblesActivos.length === 0 ? (
              <div style={{ textAlign:'center', padding:'16px', background:'rgba(230,57,70,.05)', border:'1px dashed rgba(230,57,70,.3)', borderRadius:10, fontSize:'.78rem', color:'#e63946' }}>
                {esSimultanea ? `No hay números disponibles para Serie ${tabSerie}` : 'No hay números disponibles para asignar'}
              </div>
            ) : modoAgregar === 'aleatorio' ? (
              <div style={{ display:'flex', gap:8, alignItems:'flex-end' }}>
                <div style={{ flex:1 }}>
                  <label style={{ fontSize:'.62rem', fontWeight:700, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'1px', display:'block', marginBottom:5 }}>
                    Cantidad ({disponiblesActivos.length} disponibles{esSimultanea ? ` · Serie ${tabSerie}` : ''})
                  </label>
                  <input className="jd-input" type="number" min="1" max={disponiblesActivos.length}
                    value={cantAleatorio} onChange={e => setCantAleatorio(e.target.value)}
                    placeholder={`1 – ${disponiblesActivos.length}`}
                    style={{ fontWeight:700, fontSize:'1rem', textAlign:'center' }} />
                  <div style={{ fontSize:'.62rem', color:'var(--jordyn-muted)', marginTop:4 }}>
                    Surtidos: se reparten entre {dig === 2 ? 'las decenas (00, 10, 20…)' : dig === 4 ? 'los millares (0000, 1000, 2000…)' : 'las centenas (000, 100, 200…)'}
                  </div>
                </div>
                <button onClick={handleAgregarAleatorio} disabled={saving || !cantAleatorio}
                  style={{ background:'linear-gradient(135deg,#059669,#047857)', border:'none', color:'#fff', borderRadius:9, padding:'10px 20px', cursor:saving?'wait':'pointer', fontWeight:700, fontSize:'.85rem', opacity:saving||!cantAleatorio?0.6:1, display:'flex', alignItems:'center', gap:6, height:44 }}>
                  {saving ? <span className="jd-spinner" style={{ width:14,height:14,borderWidth:2 }}></span> : <><i className="bi bi-shuffle"></i> Asignar</>}
                </button>
              </div>
            ) : (
              <div>
                <div style={{ fontSize:'.65rem', color:'var(--jordyn-muted)', marginBottom:8 }}>
                  Selecciona los números a asignar · {seleccionados.size} marcados
                </div>
                <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(52px,1fr))', gap:5, maxHeight:220, overflowY:'auto', padding:'4px', border:'1px solid var(--jordyn-border)', borderRadius:10, background:'#fff', marginBottom:10 }}>
                  {disponiblesActivos.map(n => {
                    const nStr = String(n).padStart(dig, '0');
                    const sel  = seleccionados.has(nStr);
                    const cs   = esSimultanea ? colorSerie(tabSerie) : { bg:'rgba(5,150,105,.08)', border:'rgba(5,150,105,.3)', color:'#059669' };
                    return (
                      <div key={nStr} onClick={() => toggleSeleccion(nStr)}
                        style={{ aspectRatio:'1', display:'flex', alignItems:'center', justifyContent:'center', borderRadius:8, cursor:'pointer', fontWeight:800, fontSize:'.75rem', letterSpacing:1, userSelect:'none', transition:'all .1s',
                          background: sel ? cs.color : '#fff',
                          border: `1.5px solid ${sel ? cs.color : 'var(--jordyn-border)'}`,
                          color: sel ? '#fff' : 'var(--jordyn-text)',
                          transform: sel ? 'scale(1.08)' : 'scale(1)',
                          boxShadow: sel ? `0 3px 10px ${cs.color}44` : 'none',
                        }}>
                        {nStr}
                      </div>
                    );
                  })}
                </div>
                <div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}>
                  {seleccionados.size > 0 && (
                    <button onClick={() => setSeleccionados(new Set())}
                      style={{ background:'none', border:'1px solid var(--jordyn-border)', color:'var(--jordyn-muted)', borderRadius:8, padding:'8px 14px', cursor:'pointer', fontSize:'.78rem' }}>
                      Limpiar
                    </button>
                  )}
                  <button onClick={handleAgregarManual} disabled={saving || seleccionados.size===0}
                    style={{ background:'linear-gradient(135deg,#059669,#047857)', border:'none', color:'#fff', borderRadius:9, padding:'8px 20px', cursor:saving||seleccionados.size===0?'not-allowed':'pointer', fontWeight:700, fontSize:'.82rem', opacity:saving||seleccionados.size===0?0.5:1, display:'flex', alignItems:'center', gap:6 }}>
                    {saving ? <span className="jd-spinner" style={{ width:13,height:13,borderWidth:2 }}></span> : <><i className="bi bi-check2-all"></i> Asignar {seleccionados.size > 0 ? seleccionados.size : ''} número(s)</>}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   MODAL DE NÚMEROS DE LA RIFA
════════════════════════════════════════════════════════════ */
function ModalNumeros({ rifa, onClose, user }) {
  const [numeros,      setNumeros]      = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [filtro,       setFiltro]       = useState('todos');
  const [busqueda,     setBusqueda]     = useState('');
  const [modalNumero,  setModalNumero]  = useState(null);
  const [modalData,    setModalData]    = useState(null);
  const [loadingModal, setLoadingModal] = useState(false);

  const loadNumeros = useCallback(async () => {
    setLoading(true);
    try {
      const [globalRes, asignadosRes] = await Promise.all([
        API.get('/numeros/estado-global'),
        API.get('/numeros/vendedor/mis-numeros'),
      ]);
      const asignadosMap = {};
      asignadosRes.data.forEach(a => {
        if (!asignadosMap[a.rifa_id]) asignadosMap[a.rifa_id] = new Set();
        asignadosMap[a.rifa_id].add(a.numero);
      });
      const conAsignacion = globalRes.data.map(n => ({
        ...n,
        es_sin_asignar: n.estado_global === 'libre' && Object.values(asignadosMap).every(s => !s.has(n.numero)),
        estado_display: n.estado_global === 'libre' && Object.values(asignadosMap).every(s => !s.has(n.numero)) ? 'sin_asignar' : n.estado_global,
      }));
      setNumeros(conAsignacion);
    } catch { toast.error('Error cargando números'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { loadNumeros(); }, [loadNumeros]);

  const handleClickNumero = async (n) => {
    if (modalNumero === n.numero) { setModalNumero(null); setModalData(null); return; }
    setModalNumero(n.numero); setModalData(null); setLoadingModal(true);
    try {
      const r = await API.get(`/numeros/verificar/${n.numero}`);
      setModalData(r.data);
    } catch { toast.error('Error cargando detalle'); }
    finally { setLoadingModal(false); }
  };

  const conteos = { todos: 0, libre: 0, parcial_vendido: 0, parcial_agotado: 0, agotado_total: 0, sin_asignar: 0, reservado: 0 };
  numeros.forEach(n => { conteos.todos++; conteos[n.estado_display] = (conteos[n.estado_display] || 0) + 1; });

  const filtered = numeros.filter(n => {
    if (busqueda) return n.numero.includes(busqueda.padStart(3, '0').slice(-3));
    if (filtro === 'sin_asignar') return n.es_sin_asignar;
    if (filtro !== 'todos' && n.estado_global !== filtro) return false;
    return true;
  });

  const total  = numeros.length || 1;
  const pctPV  = (conteos.parcial_vendido / total * 100).toFixed(1);
  const pctPA  = (conteos.parcial_agotado / total * 100).toFixed(1);
  const pctAT  = (conteos.agotado_total   / total * 100).toFixed(1);
  const pctTot = ((conteos.parcial_vendido + conteos.parcial_agotado + conteos.agotado_total) / total * 100).toFixed(0);

  const FILTROS = [
    { key: 'todos',           label: 'Todos',        count: conteos.todos,           color: 'var(--jordyn-text)' },
    { key: 'libre',           label: 'Libres',       count: conteos.libre,           color: '#059669' },
    { key: 'parcial_vendido', label: '1 venta',      count: conteos.parcial_vendido, color: '#b37700' },
    { key: 'parcial_agotado', label: 'Semi agotado', count: conteos.parcial_agotado, color: '#c0303a' },
    { key: 'agotado_total',   label: 'Agotado',      count: conteos.agotado_total,   color: 'var(--jordyn-red)' },
    { key: 'sin_asignar',     label: 'Sin asignar',  count: conteos.sin_asignar,     color: 'var(--jordyn-muted)' },
  ];

  return (
    <>
      <div onClick={e => e.target === e.currentTarget && !modalNumero && onClose()}
        style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(10,30,30,0.55)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
        <div style={{ width: '100%', maxWidth: 860, maxHeight: '93vh', background: '#fff', borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 72px rgba(10,191,188,0.22)' }}>

          <div style={{ background: 'linear-gradient(135deg, var(--jordyn-primary), var(--jordyn-primary-d))', color: '#fff', padding: '1rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1.05rem' }}><i className="bi bi-grid-3x3-gap me-2"></i>NÚMEROS — {rifa.nombre}</div>
              <div style={{ fontSize: '0.7rem', opacity: 0.85, marginTop: 3 }}>{conteos.libre} libres · {conteos.parcial_vendido} con 1 venta · {conteos.agotado_total} agotados · {pctTot}% vendido</div>
            </div>
            <button onClick={onClose} style={{ background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontSize: '1rem' }}>
              <i className="bi bi-x-lg"></i>
            </button>
          </div>

          <div style={{ padding: '0.75rem 1.25rem', borderBottom: '1px solid var(--jordyn-border)', flexShrink: 0, background: 'var(--jordyn-bg2)' }}>
            <div style={{ height: 8, background: '#e9ecef', borderRadius: 8, overflow: 'hidden', display: 'flex', gap: 1 }}>
              <div style={{ width: `${pctPV}%`, background: 'linear-gradient(90deg,#d49000,#f0a500)', transition: 'width .8s ease' }}></div>
              <div style={{ width: `${pctPA}%`, background: 'linear-gradient(90deg,#a02020,#e63946)', transition: 'width .8s ease' }}></div>
              <div style={{ width: `${pctAT}%`, background: 'var(--jordyn-red)', transition: 'width .8s ease' }}></div>
            </div>
          </div>

          <div style={{ padding: '0.6rem 1.25rem', borderBottom: '1px solid var(--jordyn-border)', display: 'flex', gap: '6px', flexWrap: 'wrap', flexShrink: 0, alignItems: 'center', background: '#fff' }}>
            {FILTROS.map(f => (
              <button key={f.key} onClick={() => setFiltro(f.key)}
                style={{ background: filtro === f.key ? f.color : '#fff', border: `1.5px solid ${filtro === f.key ? f.color : 'var(--jordyn-border)'}`, color: filtro === f.key ? '#fff' : 'var(--jordyn-muted)', borderRadius: 20, padding: '3px 11px', fontSize: '.68rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all .15s' }}>
                {f.label} <span style={{ opacity: .75 }}>({f.count})</span>
              </button>
            ))}
            <div style={{ display: 'flex', gap: 6, marginLeft: 'auto', alignItems: 'center' }}>
              <input className="jd-input" style={{ maxWidth: 90, textAlign: 'center', fontWeight: 800, letterSpacing: 5, fontSize: '1rem', padding: '.3rem .5rem' }} placeholder="000" value={busqueda} onChange={e => setBusqueda(e.target.value.replace(/\D/g, '').slice(0, 3))} maxLength={3} />
              <button className="btn-jordyn-outline" onClick={loadNumeros} style={{ padding: '5px 10px' }}><i className="bi bi-arrow-clockwise"></i></button>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '0.9rem 1.25rem' }}>
            {loading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '4rem' }}><div className="jd-spinner" style={{ width: 40, height: 40 }}></div></div>
            ) : (
              <>
                <div className="numero-grid">
                  {filtered.map(n => {
                    const cfg      = ESTADO_GRID[n.estado_display] || ESTADO_GRID.libre;
                    const isActive = modalNumero === n.numero;
                    return (
                      <div key={n.numero} onClick={() => handleClickNumero(n)} title={n.numero}
                        style={{ aspectRatio: '1', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '.68rem', borderRadius: 6, cursor: 'pointer', transition: 'all .12s', border: `1.5px ${n.estado_display === 'sin_asignar' ? 'dashed' : 'solid'} ${isActive ? 'var(--jordyn-primary)' : cfg.border}`, background: isActive ? 'rgba(10,191,188,0.18)' : cfg.bg, color: isActive ? 'var(--jordyn-primary)' : cfg.color, transform: isActive ? 'scale(1.2)' : undefined, zIndex: isActive ? 5 : undefined, position: isActive ? 'relative' : undefined, boxShadow: isActive ? '0 0 12px rgba(10,191,188,0.4)' : undefined, userSelect: 'none' }}>
                        {loadingModal && isActive ? '⟳' : n.numero}
                      </div>
                    );
                  })}
                </div>
                {filtered.length === 0 && <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--jordyn-muted)', fontSize: '.85rem' }}>Sin resultados para este filtro</div>}
              </>
            )}
          </div>
        </div>
      </div>
      {modalNumero && modalData && (
        <NumeroDetalleModal numero={modalNumero} data={modalData} onClose={() => { setModalNumero(null); setModalData(null); }} onRefresh={loadNumeros} user={user} />
      )}
    </>
  );
}

/* ════════════════════════════════════════════════════════════
   MODAL — Enviar el resultado (ganadores) a los vendedores
   Foto + descripción + selección de a quién mandar (por ciudad)
════════════════════════════════════════════════════════════ */
function ModalResultado({ rifa, onClose, modo = 'resultado' }) {
  const esNotif = modo === 'notificar';   // notificar: imagen por ciudad automática, sin subir foto ni elegir ciudad
  const refFoto = useRef();
  const [imagen, setImagen] = useState('');
  const [subiendo, setSubiendo] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [stats, setStats] = useState(null);
  const [sel, setSel] = useState(null);          // null = todas · Set de claves de ciudad ('' = sin ciudad)
  const [momSel, setMomSel] = useState(['fecha']);   // notificar: cuáles imágenes de la ciudad mandar (por defecto la 1ra)
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    API.get(`/rifas/${rifa.id}/vendedores-config`).then((r) => setStats(r.data)).catch(() => setStats(null));
  }, [rifa.id]);

  // Etiquetas de las 4 imágenes por ciudad (igual que en «Imágenes por ciudad»)
  const fsorteo = rifa.fecha_sorteo ? String(rifa.fecha_sorteo).slice(0, 10) : null;
  const dSorteo = fsorteo ? new Date(`${fsorteo}T12:00:00Z`) : null;
  const momentosImg = [
    ['fecha', dSorteo ? `Juega el ${dSorteo.toLocaleDateString('es-VE', { day: 'numeric', month: 'long', timeZone: 'UTC' })}` : 'La 1ra (fecha exacta)'],
    ['dia', dSorteo ? `Juega el ${dSorteo.toLocaleDateString('es-VE', { weekday: 'long', timeZone: 'UTC' })}` : 'La del día de la semana'],
    ['manana', 'Juega mañana'],
    ['hoy', 'Juega hoy'],
  ];
  const alternarMom = (m) => setMomSel((prev) => (prev.includes(m) ? prev.filter((x) => x !== m) : [...prev, m]));

  const ciudades = stats?.ubicaciones_detalle || [];
  const claveDe = (c) => c.ubicacion || '';
  const etiquetaDe = (c) => c.ubicacion || 'Sin ciudad';
  const todas = sel === null;
  const marcada = (c) => todas || sel.has(claveDe(c));
  const alternar = (c) => {
    const k = claveDe(c);
    const base = todas ? new Set(ciudades.map(claveDe)) : new Set(sel);
    if (base.has(k)) base.delete(k); else base.add(k);
    setSel(base.size === ciudades.length ? null : base);   // todas marcadas = "todas"
  };

  const seleccionadas = todas ? ciudades : ciudades.filter((c) => sel.has(claveDe(c)));
  const totalRecibe = seleccionadas.reduce((s, c) => s + c.con_telefono, 0);
  const sinTelefono = seleccionadas.reduce((s, c) => s + (c.total - c.con_telefono), 0);

  const subirFoto = async (archivo) => {
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) { toast.error('El archivo debe ser una imagen'); return; }
    if (archivo.size > 8 * 1024 * 1024) { toast.error('La imagen pesa más de 8MB'); return; }
    const fd = new FormData(); fd.append('imagen', archivo);
    setSubiendo(true);
    try { const r = await API.post('/upload/decoracion', fd); setImagen(r.data.url); }
    catch (e) { toast.error(e.response?.data?.error || 'No se pudo subir la imagen'); }
    finally { setSubiendo(false); if (refFoto.current) refFoto.current.value = ''; }
  };

  const enviar = async () => {
    if (!esNotif && !imagen && !mensaje.trim()) { toast.error('Carga la foto del resultado o escribe un mensaje'); return; }
    if (!esNotif && !todas && (!sel || sel.size === 0)) { toast.error('Selecciona al menos una ciudad'); return; }
    if (esNotif && !momSel.length) { toast.error('Elige al menos una imagen'); return; }
    if (stats && !stats.conectado) { toast.error('WhatsApp no está conectado.'); return; }
    if (!window.confirm(`¿Enviar a ${totalRecibe} vendedor${totalRecibe === 1 ? '' : 'es'}? Sale de a poco para no saturar WhatsApp.`)) return;
    setEnviando(true);
    try {
      const body = esNotif
        ? { mensaje: mensaje.trim(), con_imagen_ciudad: true, momentos_imagen: momSel }   // a cada uno la imagen de su ciudad
        : { mensaje: mensaje.trim(), imagen: imagen || null };
      if (!esNotif && !todas) body.ubicaciones = [...sel];
      const r = await API.post(`/rifas/${rifa.id}/vendedores-config/difundir`, body);
      toast.success(`📣 En cola para ${r.data.enviados} vendedor${r.data.enviados === 1 ? '' : 'es'}${r.data.sin_telefono ? ` · ${r.data.sin_telefono} sin teléfono` : ''}`);
      onClose();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo enviar'); }
    finally { setEnviando(false); }
  };

  const chip = (on) => ({ border: `1.5px solid ${on ? 'var(--jordyn-primary)' : 'var(--jordyn-border2)'}`, background: on ? 'var(--jordyn-primary)' : '#fff', color: on ? '#fff' : 'var(--jordyn-text)', borderRadius: 999, padding: '5px 12px', fontSize: '.76rem', fontWeight: 700, cursor: 'pointer' });

  return (
    <div onClick={(e) => e.target === e.currentTarget && !enviando && onClose()}
      style={{ position: 'fixed', inset: 0, zIndex: 10600, background: 'rgba(8,22,22,0.78)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <div style={{ width: '100%', maxWidth: 520, maxHeight: '92vh', overflowY: 'auto', background: 'var(--jordyn-surface)', border: '1px solid var(--jordyn-border)', borderRadius: 18, boxShadow: '0 32px 80px rgba(10,191,188,0.22)' }}>

        {/* Header */}
        <div style={{ background: esNotif ? 'linear-gradient(135deg,#1e40af,#2563eb)' : 'linear-gradient(135deg,#0a7f7d,#0abfbc)', padding: '1rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1rem', color: '#fff', display: 'flex', alignItems: 'center', gap: 8 }}><i className={`bi ${esNotif ? 'bi-bell-fill' : 'bi-trophy-fill'}`}></i>{esNotif ? 'Notificar a los vendedores' : 'Enviar resultado y ganadores'}</div>
            <div style={{ fontSize: '0.72rem', color: 'rgba(255,255,255,0.8)', marginTop: 2 }}>{rifa.nombre}</div>
          </div>
          <button onClick={onClose} disabled={enviando} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', color: '#fff', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontSize: '0.95rem' }}><i className="bi bi-x-lg"></i></button>
        </div>

        {/* Body */}
        <div style={{ padding: '1.25rem 1.5rem' }}>

          {/* Imagen: notificar usa la de cada ciudad (automática); resultado sube una foto fija */}
          {esNotif ? (
            <>
              <div style={{ background: 'rgba(37,99,235,0.07)', border: '1px solid rgba(37,99,235,0.22)', borderRadius: 10, padding: '0.7rem 0.9rem', marginBottom: 12, fontSize: '.74rem', color: 'var(--jordyn-muted)', lineHeight: 1.55 }}>
                <i className="bi bi-images me-1" style={{ color: '#2563eb' }}></i>A cada vendedor le llega <b>la foto o el video de su ciudad</b> (lo que configuraste en «Fotos o videos por ciudad»), con el texto de abajo. No tienes que subir nada ni elegir ciudades.
              </div>
              <label className="jd-label">¿CUÁL IMAGEN LES MANDO?</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                {momentosImg.map(([m, t]) => (
                  <button type="button" key={m} onClick={() => alternarMom(m)} style={{ ...chip(momSel.includes(m)), textTransform: 'none' }}>
                    {momSel.includes(m) && <i className="bi bi-check-lg me-1"></i>}{t}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: '.66rem', color: 'var(--jordyn-muted)', marginBottom: 14, lineHeight: 1.45 }}>
                A cada vendedor le llega esa(s) imagen(es) de su ciudad. Si marcas varias, le llegan varias. Si una ciudad no tiene esa imagen, se usa otra que tenga. {momSel.length > 1 && <b>Le llegarán {momSel.length} imágenes a cada uno.</b>}
              </div>
            </>
          ) : (
            <>
              <label className="jd-label">FOTO DEL RESULTADO</label>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 14 }}>
                <button type="button" onClick={() => refFoto.current?.click()} disabled={subiendo} aria-label="Cargar la foto del resultado"
                  style={{ width: 120, aspectRatio: '4 / 5', borderRadius: 12, overflow: 'hidden', padding: 0, cursor: 'pointer', background: '#fff', border: `1.5px ${imagen ? 'solid' : 'dashed'} var(--jordyn-border2)`, color: 'var(--jordyn-primary)', fontSize: '1.4rem', flexShrink: 0 }}>
                  {subiendo ? <span className="jd-spinner" style={{ width: 18, height: 18, borderWidth: 2 }}></span>
                    : imagen ? <img src={imagen} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <i className="bi bi-image"></i>}
                </button>
                <div style={{ fontSize: '.72rem', color: 'var(--jordyn-muted)', lineHeight: 1.5, flex: 1 }}>
                  Toca el recuadro para cargar la imagen del resultado o del ganador. Esa misma imagen se le envía a los vendedores que elijas abajo.
                  {imagen && <div style={{ marginTop: 6 }}><button type="button" onClick={() => setImagen('')} style={{ border: 'none', background: 'none', padding: 0, color: '#c0392b', cursor: 'pointer', fontWeight: 700, fontSize: '.72rem' }}>Quitar imagen</button></div>}
                </div>
                <input ref={refFoto} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => subirFoto(e.target.files?.[0])} />
              </div>
            </>
          )}

          {/* Descripción */}
          <label className="jd-label">{esNotif ? 'MENSAJE' : 'DESCRIPCIÓN / MENSAJE'}</label>
          <textarea className="jd-input" rows={3} maxLength={900} value={mensaje} onChange={(e) => setMensaje(e.target.value)}
            placeholder={esNotif ? 'Ej: ¡Hola {nombre}! Confírmame cuántos números quieres para la próxima semana 🙌' : 'Ej: ¡Este es el resultado oficial de la Lotería del Táchira! Gracias por su venta 🙌'} />
          <div style={{ fontSize: '.66rem', color: 'var(--jordyn-muted)', margin: '4px 0 14px' }}>{esNotif ? 'Puedes usar las palabras automáticas como ' : 'Opcional. Puedes usar las palabras automáticas como '}{'{nombre}'}.</div>

          {/* A quién mandar: solo en resultado (notificar va a todos, cada uno con su ciudad) */}
          {!esNotif && <>
            <label className="jd-label">¿A QUIÉN SE LO MANDO?</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              <button type="button" onClick={() => setSel(null)} style={chip(todas)}>
                <i className="bi bi-people-fill me-1"></i>Todos los vendedores
              </button>
              {ciudades.map((c) => (
                <button type="button" key={claveDe(c)} onClick={() => alternar(c)} style={chip(!todas && marcada(c))}>
                  {etiquetaDe(c)} <span style={{ opacity: .7, fontWeight: 600 }}>({c.con_telefono})</span>
                </button>
              ))}
            </div>
            {!stats && <div style={{ fontSize: '.7rem', color: 'var(--jordyn-muted)' }}>Cargando vendedores…</div>}
            {stats && !ciudades.length && <div style={{ fontSize: '.7rem', color: '#a07000' }}>Esta rifa aún no tiene vendedores con números.</div>}
          </>}

          {/* Resumen */}
          {stats && (
            <div style={{ fontSize: '.74rem', lineHeight: 1.5, marginTop: 8, color: 'var(--jordyn-muted)' }}>
              Le llegaría a <b style={{ color: 'var(--jordyn-text)' }}>{totalRecibe}</b> vendedor{totalRecibe === 1 ? '' : 'es'}{esNotif || todas ? '' : ` de ${seleccionadas.length} ciudad${seleccionadas.length === 1 ? '' : 'es'}`}.
              {sinTelefono > 0 && <span style={{ color: '#a07000', fontWeight: 700 }}> {sinTelefono} sin teléfono no {sinTelefono === 1 ? 'lo recibe' : 'lo reciben'}.</span>}
              {!stats.conectado && <div style={{ color: '#c0392b', fontWeight: 700 }}>WhatsApp no está conectado: mientras tanto no sale nada.</div>}
            </div>
          )}

          {!esNotif && (
            <div style={{ marginTop: 12, fontSize: '.7rem' }}>
              <a href={`/resultados?rifa=${rifa.id}`} style={{ color: 'var(--jordyn-primary-d)', fontWeight: 700, textDecoration: 'none' }}><i className="bi bi-box-arrow-up-right me-1"></i>Publicarlo en la página del cliente o enviarlo al grupo</a>
            </div>
          )}

          {/* Acciones */}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
            <button type="button" onClick={onClose} disabled={enviando} className="btn-jordyn-outline" style={{ padding: '8px 16px', fontSize: '.82rem' }}>Cancelar</button>
            <button type="button" onClick={enviar} disabled={enviando || subiendo || (!esNotif && !imagen && !mensaje.trim()) || (esNotif && !momSel.length) || totalRecibe === 0} className="btn-jordyn" style={{ padding: '8px 18px', fontSize: '.82rem' }}>
              {enviando ? <span className="jd-spinner" style={{ width: 14, height: 14, borderWidth: 2 }}></span> : <><i className="bi bi-send-fill me-1"></i>Enviar</>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   PÁGINA PRINCIPAL — GestionRifas
════════════════════════════════════════════════════════════ */
/* ════════════════════════════════════════════════════════════
   MODAL — Programar desactivación automática
════════════════════════════════════════════════════════════ */
function ModalProgramarDesactivacion({ rifa, onClose, onSaved }) {
  const pad  = n => String(n).padStart(2, '0');
  const tz   = 'America/Caracas'; // UTC-4 fijo, sin DST

  // Construye el string "YYYY-MM-DDTHH:MM" en hora Caracas
  const toInputVal = (dateObj) => {
    const d = new Date(dateObj.toLocaleString('en-US', { timeZone: tz }));
    return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  // Valor inicial: si ya tiene programación → esa fecha; si no → hoy a las 23:59
  const initVal = () => {
    if (rifa.desactivar_en) return toInputVal(new Date(rifa.desactivar_en));
    const hoy = new Date();
    hoy.setHours(23, 59, 0, 0);
    return toInputVal(hoy);
  };

  // Mínimo: 5 minutos desde ahora en Caracas
  const minVal = () => {
    const d = new Date(Date.now() + 5 * 60 * 1000);
    return toInputVal(d);
  };

  const [fechaHora,  setFechaHora]  = useState(initVal);
  const [saving,     setSaving]     = useState(false);
  const [cancelando, setCancelando] = useState(false);

  const yaProgr = rifa.desactivar_en ? new Date(rifa.desactivar_en) : null;

  // Preview legible del valor seleccionado
  const preview = (() => {
    if (!fechaHora) return null;
    try {
      const [date, time] = fechaHora.split('T');
      const [y, m, d] = date.split('-').map(Number);
      const [hh, mm]  = time.split(':').map(Number);
      // Caracas = UTC-4, convertir a UTC sumando 4 horas
      const utcDate = new Date(Date.UTC(y, m-1, d, hh + 4, mm));
      return utcDate.toLocaleString('es-CO', {
        weekday:'long', day:'2-digit', month:'long',
        year:'numeric', hour:'2-digit', minute:'2-digit',
        hour12:true, timeZone: tz,
      });
    } catch { return null; }
  })();

  // Convierte el valor del input (hora Caracas) a ISO UTC
  const toISO = val => {
    const [date, time] = val.split('T');
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm]  = time.split(':').map(Number);
    return new Date(Date.UTC(y, m-1, d, hh + 4, mm)).toISOString();
  };

  const handleGuardar = async () => {
    if (!fechaHora) return toast.error('Selecciona una fecha y hora');
    setSaving(true);
    try {
      await API.put(`/rifas/${rifa.id}/programar-desactivacion`, { desactivar_en: toISO(fechaHora) });
      toast.success('✅ Desactivación programada');
      onSaved(); onClose();
    } catch (err) { toast.error(err.response?.data?.error || 'Error al programar'); }
    finally { setSaving(false); }
  };

  const handleCancelar = async () => {
    setCancelando(true);
    try {
      await API.put(`/rifas/${rifa.id}/programar-desactivacion`, { desactivar_en: null });
      toast.info('Programación cancelada');
      onSaved(); onClose();
    } catch (err) { toast.error(err.response?.data?.error || 'Error'); }
    finally { setCancelando(false); }
  };

  return (
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{ position:'fixed',inset:0,zIndex:10600,background:'rgba(8,22,22,0.8)',backdropFilter:'blur(7px)',display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem' }}
    >
      <div style={{ width:'100%',maxWidth:460,background:'var(--jordyn-surface)',border:'1px solid var(--jordyn-border)',borderRadius:18,overflow:'hidden',boxShadow:'0 32px 80px rgba(230,57,70,0.2)' }}>

        {/* Header */}
        <div style={{ background:'linear-gradient(135deg,#7c0a14,#e63946)',padding:'1rem 1.5rem',display:'flex',justifyContent:'space-between',alignItems:'center' }}>
          <div>
            <div style={{ fontWeight:800,fontSize:'1rem',color:'#fff',display:'flex',alignItems:'center',gap:8 }}>
              <i className="bi bi-clock-fill"></i>Programar desactivación
            </div>
            <div style={{ fontSize:'0.72rem',color:'rgba(255,255,255,0.75)',marginTop:2 }}>{rifa.nombre}</div>
          </div>
          <button onClick={onClose} style={{ background:'rgba(255,255,255,0.2)',border:'none',color:'#fff',borderRadius:8,padding:'6px 12px',cursor:'pointer',fontSize:'0.95rem' }}>
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        {/* Body */}
        <div style={{ padding:'1.5rem' }}>

          {/* Programación vigente */}
          {yaProgr && (
            <div style={{ background:'rgba(240,165,0,0.08)',border:'1px solid rgba(240,165,0,0.3)',borderRadius:10,padding:'0.75rem 1rem',marginBottom:'1.2rem',fontSize:'0.78rem',color:'#b37700',display:'flex',alignItems:'center',gap:10 }}>
              <i className="bi bi-clock-history" style={{ fontSize:'1.1rem',flexShrink:0 }}></i>
              <div>
                <div style={{ fontWeight:700,marginBottom:2 }}>Programación activa</div>
                <div style={{ fontSize:'0.72rem' }}>
                  {yaProgr.toLocaleString('es-CO',{ weekday:'long',day:'2-digit',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true,timeZone:tz })}
                </div>
              </div>
            </div>
          )}

          {/* Info */}
          <div style={{ background:'rgba(10,191,188,0.06)',border:'1px solid rgba(10,191,188,0.18)',borderRadius:10,padding:'0.75rem 1rem',marginBottom:'1.25rem',fontSize:'0.76rem',color:'var(--jordyn-muted)',lineHeight:1.65 }}>
            <i className="bi bi-info-circle-fill me-2" style={{ color:'var(--jordyn-primary)' }}></i>
            La rifa se <strong>desactivará automáticamente</strong> en la fecha y hora elegida.
            Se cierran las ventas, pero la rifa <strong>sigue en la página del cliente</strong>: ya no se ven los números disponibles y sale el mensaje «¡Suerte para todos!». Para quitarla de la página, archívala o quítale la publicación. Puedes volver a activarla cuando quieras.
          </div>

          {/* Input */}
          <div style={{ marginBottom:'1.25rem' }}>
            <label style={{ display:'block',fontSize:'0.72rem',fontWeight:700,color:'var(--jordyn-muted)',textTransform:'uppercase',letterSpacing:1,marginBottom:6 }}>
              Fecha y hora de desactivación
            </label>
            <input
              type="datetime-local"
              className="jd-input"
              value={fechaHora}
              min={minVal()}
              onChange={e => setFechaHora(e.target.value)}
              style={{ width:'100%',boxSizing:'border-box',fontWeight:700,fontSize:'1rem' }}
            />
            {preview && (
              <div style={{ marginTop:8,padding:'8px 12px',background:'rgba(230,57,70,0.06)',border:'1px solid rgba(230,57,70,0.2)',borderRadius:8,fontSize:'0.78rem',color:'#c0303a',fontWeight:600,display:'flex',alignItems:'center',gap:8 }}>
                <i className="bi bi-calendar-x-fill" style={{ flexShrink:0 }}></i>
                Se desactivará el <strong style={{ marginLeft:4 }}>{preview}</strong>
              </div>
            )}
          </div>

          {/* Botones */}
          <div style={{ display:'flex',flexDirection:'column',gap:8 }}>
            <button
              className="btn-jordyn"
              onClick={handleGuardar}
              disabled={saving || !fechaHora}
              style={{ background:'linear-gradient(135deg,#7c0a14,#e63946)',fontSize:'0.88rem' }}
            >
              {saving
                ? <><span className="jd-spinner" style={{ width:16,height:16,borderWidth:2 }}></span> Programando...</>
                : <><i className="bi bi-clock-fill me-1"></i>Confirmar programación</>}
            </button>

            {yaProgr && (
              <button
                className="btn-jordyn-outline"
                onClick={handleCancelar}
                disabled={cancelando}
                style={{ fontSize:'0.82rem',color:'#b37700',borderColor:'rgba(240,165,0,0.4)' }}
              >
                {cancelando ? 'Cancelando...' : <><i className="bi bi-x-circle me-1"></i>Cancelar programación</>}
              </button>
            )}

            <button className="btn-jordyn-outline" onClick={onClose} style={{ fontSize:'0.82rem' }}>
              Cerrar sin cambios
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   BUSCADOR DE NÚMERO GANADOR
   Input inline dentro del card de rifa. Al escribir 3 dígitos
   busca entre los vendedores (fijos + extras) y muestra quién
   tiene ese número. Si es simultánea muestra ambas series.
   También muestra si se vendió por la página o por WhatsApp
   (con el cliente que lo compró) y si está en una reserva.
════════════════════════════════════════════════════════════ */
function BuscadorGanador({ rifa, vends, colorVend, onAbrirVendedor }) {
  const dig = digitosRifa(rifa);
  const [busqueda, setBusqueda] = useState('');
  const [resultado, setResultado] = useState(null);
  const [buscando, setBuscando] = useState(false);

  const buscar = useCallback(async (numero) => {
    if (numero.length !== dig || !/^\d+$/.test(numero)) {
      setResultado(null);
      return;
    }
    setBuscando(true);
    try {
      // boleteria-vendedores trae fijos + extras juntos; resultados/quien trae las ventas
      // en línea (página y WhatsApp), las anotadas en el panel y las reservas en curso
      const [r, q] = await Promise.all([
        API.get(`/rifas/${rifa.id}/boleteria-vendedores`),
        API.get('/wa-chat/resultados/quien', { params: { rifa_id: rifa.id, numero } }).catch(() => null),
      ]);
      const data = r.data;
      const quien = q?.data || {};
      const hits = [];
      for (const v of (data.vendedores || [])) {
        for (const nf of (v.numeros_fijos || [])) {
          const nStr = String(nf.numero).padStart(dig, '0');
          if (nStr === numero) {
            hits.push({
              vendedor_id:     v.vendedor_id,
              vendedor_nombre: v.vendedor_nombre,
              cedula:          v.cedula,
              serie:           nf.serie,
              origen:          nf.origen,
            });
          }
        }
      }
      setResultado({
        numero, hits, esSim: data.es_simultanea,
        enLinea:    quien.compradores_en_linea || [],
        registradas: quien.ventas_registradas  || [],
        reservas:   quien.reservas_en_curso    || [],
        sinVentas:  !q,   // no se pudo consultar las ventas
      });
    } catch (err) {
      toast.error('Error buscando número');
      setResultado(null);
    } finally {
      setBuscando(false);
    }
  }, [rifa.id, dig]);

  const handleChange = (val) => {
    const v = val.replace(/\D/g, '').slice(0, dig);
    setBusqueda(v);
    if (v.length === dig) buscar(v);
    else setResultado(null);
  };

  const limpiar = () => { setBusqueda(''); setResultado(null); };

  return (
    <div style={{
      marginTop: 10, paddingTop: 10,
      borderTop: '1px dashed rgba(124,58,237,0.25)',
    }}>
      <div style={{
        fontSize: '.58rem', fontWeight: 800, color: '#7c3aed',
        textTransform: 'uppercase', letterSpacing: '1px',
        marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5,
      }}>
        <i className="bi bi-trophy-fill" style={{ color: '#f59e0b' }}></i>
        Buscar número ganador
      </div>

      <div style={{ position: 'relative' }}>
        <span style={{
          position: 'absolute', left: 12, top: '50%',
          transform: 'translateY(-50%)', fontSize: '.85rem',
          color: 'var(--jordyn-muted)', pointerEvents: 'none',
        }}>🔍</span>
        <input
          type="tel"
          inputMode="numeric"
          maxLength={dig}
          value={busqueda}
          onChange={e => handleChange(e.target.value)}
          placeholder={dig === 2 ? 'Ej: 07' : dig === 4 ? 'Ej: 0007' : 'Ej: 007'}
          style={{
            width: '100%', padding: '8px 32px 8px 36px',
            border: '1.5px solid rgba(124,58,237,0.25)',
            borderRadius: 8, fontFamily: 'var(--jordyn-font)',
            fontSize: '.85rem', fontWeight: 700,
            color: 'var(--jordyn-text)', background: '#fff',
            outline: 'none', letterSpacing: 2,
          }}
          onFocus={e => e.target.style.borderColor = '#7c3aed'}
          onBlur={e => e.target.style.borderColor = 'rgba(124,58,237,0.25)'}
        />
        {busqueda && (
          <button type="button" onClick={limpiar}
            style={{
              position: 'absolute', right: 8, top: '50%',
              transform: 'translateY(-50%)', background: 'none',
              border: 'none', cursor: 'pointer', fontSize: '.8rem',
              color: 'var(--jordyn-muted)', padding: 4,
            }}>✕</button>
        )}
      </div>

      {/* Resultado */}
      {buscando && (
        <div style={{ fontSize: '.7rem', color: 'var(--jordyn-muted)', marginTop: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
          <span className="jd-spinner" style={{ width: 12, height: 12, borderWidth: 2 }}></span>
          Buscando…
        </div>
      )}

      {!buscando && resultado && (
        <div style={{ marginTop: 8 }}>
          <VentasDelNumero resultado={resultado} />
          {resultado.hits.length === 0 ? (
            (resultado.enLinea.length + resultado.registradas.length + resultado.reservas.length) > 0 ? null :
            <div style={{
              padding: '8px 12px',
              background: 'rgba(240,165,0,0.08)',
              border: '1px solid rgba(240,165,0,0.3)',
              borderRadius: 8,
              fontSize: '.72rem', color: 'var(--jordyn-gold)',
              fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6,
            }}>
              <i className="bi bi-info-circle-fill"></i>
              El número <strong style={{ letterSpacing: 1.5 }}>{resultado.numero}</strong> no está asignado a ningún vendedor
              {resultado.sinVentas ? ' (no se pudieron consultar las ventas en línea)' : ' y nadie lo ha comprado'}
              <span style={{ fontSize: '.62rem', fontWeight: 500, color: 'var(--jordyn-muted)', marginLeft: 'auto' }}>(número libre)</span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: '.62rem', color: 'var(--jordyn-muted)', fontWeight: 600 }}>
                🎯 El número <strong style={{ color: '#059669', letterSpacing: 1.5 }}>{resultado.numero}</strong> está en:
              </div>
              {resultado.hits.map((h, i) => {
                const c = colorVend(h.vendedor_nombre || '');
                const esExtra = h.origen === 'extra';
                const vendInList = vends.find(vv => vv.id === h.vendedor_id);
                return (
                  <button
                    key={`${h.vendedor_id}-${h.serie}-${i}`}
                    type="button"
                    onClick={() => vendInList && onAbrirVendedor(vendInList)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '8px 12px',
                      background: 'linear-gradient(135deg, rgba(5,150,105,0.08), rgba(5,150,105,0.03))',
                      border: '1.5px solid rgba(5,150,105,0.3)',
                      borderRadius: 10,
                      cursor: vendInList ? 'pointer' : 'default',
                      fontFamily: 'var(--jordyn-font)',
                      textAlign: 'left',
                      transition: 'transform .12s, box-shadow .12s',
                    }}
                    onMouseEnter={e => {
                      if (vendInList) {
                        e.currentTarget.style.transform = 'translateY(-1px)';
                        e.currentTarget.style.boxShadow = '0 4px 12px rgba(5,150,105,0.18)';
                      }
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.transform = '';
                      e.currentTarget.style.boxShadow = '';
                    }}>
                    <span style={{
                      width: 32, height: 32, borderRadius: '50%',
                      background: c.bg, color: c.text,
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '.85rem', fontWeight: 900,
                      boxShadow: '0 2px 6px rgba(0,0,0,0.18)',
                      flexShrink: 0,
                    }}>
                      {(h.vendedor_nombre || '?').charAt(0).toUpperCase()}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '.85rem', color: 'var(--jordyn-text)' }}>
                        {h.vendedor_nombre}
                      </div>
                      <div style={{ fontSize: '.65rem', color: 'var(--jordyn-muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {h.cedula && <span>CC {h.cedula}</span>}
                        {resultado.esSim && (
                          <span style={{
                            background: h.serie === 'A' ? '#f0f5ff' : '#fff0f5',
                            border: `1px solid ${h.serie === 'A' ? '#4361ee30' : '#e91e8c30'}`,
                            color: h.serie === 'A' ? '#4361ee' : '#e91e8c',
                            borderRadius: 4, padding: '1px 6px',
                            fontSize: '.6rem', fontWeight: 800,
                          }}>Serie {h.serie}</span>
                        )}
                        <span style={{
                          background: esExtra
                            ? 'linear-gradient(135deg, #f59e0b, #fbbf24)'
                            : 'rgba(124,58,237,0.12)',
                          color: esExtra ? '#fff' : '#7c3aed',
                          borderRadius: 10, padding: '1px 8px',
                          fontSize: '.58rem', fontWeight: 800,
                          letterSpacing: '.5px',
                        }}>
                          {esExtra ? '✨ EXTRA' : '🎯 FIJO'}
                        </span>
                      </div>
                    </div>
                    {vendInList && (
                      <i className="bi bi-chevron-right" style={{ color: '#7c3aed', fontSize: '1rem' }}></i>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* Ventas y reservas del número buscado: por la página, por WhatsApp o anotadas en el panel */
const CANALES_VENTA = {
  web:      { nombre: 'Página web', icono: 'bi-globe2',            color: '#0891b2' },
  whatsapp: { nombre: 'WhatsApp',   icono: 'bi-whatsapp',          color: '#16a34a' },
  panel:    { nombre: 'Panel',      icono: 'bi-person-badge-fill', color: '#7c3aed' },
};
const fechaCortaVE = (f) => {
  const d = f ? new Date(f) : null;
  return d && !isNaN(d.getTime())
    ? d.toLocaleString('es-CO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Caracas' })
    : null;
};

function VentasDelNumero({ resultado }) {
  const filas = [
    ...resultado.enLinea.map(v => ({ ...v, canal: CANALES_VENTA[v.canal] || CANALES_VENTA.web, titulo: 'VENDIDO' })),
    ...resultado.registradas.map(v => ({ ...v, canal: CANALES_VENTA.panel, titulo: 'VENDIDO', por: v.vendedor })),
    ...resultado.reservas.map(v => ({ ...v, canal: null, titulo: v.estado === 'pendiente' ? 'PAGO POR APROBAR' : 'APARTADO' })),
  ];
  if (!filas.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
      {filas.map((f, i) => {
        const color = f.canal?.color || '#d97706';
        return (
          <div key={i} style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px',
            background: `${color}12`, border: `1.5px solid ${color}55`, borderRadius: 10,
          }}>
            <span style={{
              width: 32, height: 32, borderRadius: '50%', flexShrink: 0, background: color, color: '#fff',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '.9rem',
            }}>
              <i className={`bi ${f.canal?.icono || 'bi-hourglass-split'}`}></i>
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: '.85rem', color: 'var(--jordyn-text)' }}>
                {f.nombre || 'Cliente sin nombre'}
              </div>
              <div style={{ fontSize: '.65rem', color: 'var(--jordyn-muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ background: color, color: '#fff', borderRadius: 10, padding: '1px 8px', fontSize: '.58rem', fontWeight: 800, letterSpacing: '.5px' }}>
                  {f.titulo}{f.canal ? ` · ${f.canal.nombre.toUpperCase()}` : ''}
                </span>
                {f.por && <span>por {f.por}</span>}
                {f.telefono && <span>📱 {f.telefono}</span>}
                {f.cedula && <span>CC {f.cedula}</span>}
                {fechaCortaVE(f.fecha) && <span>{fechaCortaVE(f.fecha)}</span>}
                {f.sin_venta_registrada && (
                  <span title="La reserva está aprobada pero no tiene su venta en Historial/Caja (venta anulada o no registrada)" style={{ color: '#b45309', fontWeight: 700 }}>
                    ⚠ pago aprobado, sin venta en Caja
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   MODAL: GESTIÓN DE NÚMEROS EXTRAS DEL VENDEDOR
   Permite agregar/quitar números extras a un vendedor en una
   rifa específica. Usa los endpoints ya existentes:
     GET    /rifas/:id/boleteria-vendedores   → estado actual
     POST   /rifas/:id/boleteria-vendedores/:vendedorId
            { numeros, serie? }                → agregar
     DELETE /rifas/:id/boleteria-vendedores/:vendedorId/numero
            { numero, serie, origen }          → quitar (solo extras)
════════════════════════════════════════════════════════════ */
function ModalNumerosExtrasVendedor({ rifa, vendedor, onClose, onChanged }) {
  const dig = digitosRifa(rifa);
  const [data,        setData]        = useState(null);   // respuesta de boleteria-vendedores
  const [loading,     setLoading]     = useState(true);
  const [inputNums,   setInputNums]   = useState('');
  const [serieSel,    setSerieSel]    = useState('A');    // solo en simultáneas
  const [serieAuto,   setSerieAuto]   = useState(true);   // serie automática (solo simult.)
  const [enviando,    setEnviando]    = useState(false);
  const [eliminando,  setEliminando]  = useState(null);   // "001-A" del que se está borrando

  const esSim = rifa.tipo === 'simultanea';

  const cargar = useCallback(async () => {
    setLoading(true);
    try {
      const r = await API.get(`/rifas/${rifa.id}/boleteria-vendedores`);
      setData(r.data);
    } catch {
      toast.error('Error cargando información');
    } finally {
      setLoading(false);
    }
  }, [rifa.id]);

  useEffect(() => { cargar(); }, [cargar]);

  // Información del vendedor actual dentro de data.vendedores
  const vendData = data?.vendedores?.find(v => v.vendedor_id === vendedor.id) || null;
  const numerosFijos  = (vendData?.numeros_fijos || []).filter(n => n.origen === 'fijo');
  const numerosExtras = (vendData?.numeros_fijos || []).filter(n => n.origen === 'extra');

  // Parsear el input: separar por coma, espacio o salto de línea, validar cifras de la rifa
  const parsearInput = (txt) => {
    return txt
      .split(/[\s,;]+/)
      .map(s => s.trim())
      .filter(s => s.length > 0)
      .map(s => s.padStart(dig, '0'))
      .filter(s => s.length === dig && /^\d+$/.test(s));
  };

  const numerosParsed = parsearInput(inputNums);

  const agregar = async () => {
    if (numerosParsed.length === 0) {
      toast.error('Ingresa al menos un número (3 dígitos)');
      return;
    }
    setEnviando(true);
    try {
      const body = { numeros: numerosParsed };
      if (esSim && !serieAuto) body.serie = serieSel;
      const r = await API.post(`/rifas/${rifa.id}/boleteria-vendedores/${vendedor.id}`, body);
      const ins = r.data.total_insertados || 0;
      const col = (r.data.colisiones || []).length;
      if (ins > 0) toast.success(`${ins} número${ins !== 1 ? 's' : ''} agregado${ins !== 1 ? 's' : ''}`);
      if (col > 0) {
        const detalle = r.data.colisiones.slice(0, 3).map(c => `${c.numero}: ${c.razon}`).join(' · ');
        toast.warn(`${col} número${col !== 1 ? 's' : ''} no se pudo agregar — ${detalle}${col > 3 ? '…' : ''}`);
      }
      setInputNums('');
      await cargar();
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error agregando números');
    } finally {
      setEnviando(false);
    }
  };

  const eliminar = async (numero, serie, origen) => {
    if (origen === 'fijo') {
      toast.warn('Los números fijos no se pueden eliminar desde aquí (vienen de la categoría)');
      return;
    }
    const key = `${numero}-${serie}`;
    setEliminando(key);
    try {
      await API.delete(`/rifas/${rifa.id}/boleteria-vendedores/${vendedor.id}/numero`,
        { data: { numero, serie, origen } });
      toast.success(`Número ${numero}${esSim ? ` (${serie})` : ''} eliminado`);
      await cargar();
      onChanged?.();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error eliminando');
    } finally {
      setEliminando(null);
    }
  };

  // Color del avatar (mismo hash que en RifaCard, dejado local para no acoplar)
  const c = (() => {
    const paleta = [
      { bg:'linear-gradient(135deg,#7c3aed,#a855f7)' },
      { bg:'linear-gradient(135deg,#0abfbc,#22d3d0)' },
      { bg:'linear-gradient(135deg,#f59e0b,#fbbf24)' },
      { bg:'linear-gradient(135deg,#06d6a0,#10b981)' },
      { bg:'linear-gradient(135deg,#ec4899,#f472b6)' },
      { bg:'linear-gradient(135deg,#3b82f6,#60a5fa)' },
      { bg:'linear-gradient(135deg,#ef4444,#f87171)' },
      { bg:'linear-gradient(135deg,#14b8a6,#2dd4bf)' },
    ];
    let h = 0;
    const nombre = vendedor.nombre || '';
    for (let i = 0; i < nombre.length; i++) h = (h * 31 + nombre.charCodeAt(i)) >>> 0;
    return paleta[h % paleta.length];
  })();

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
      backdropFilter: 'blur(4px)', zIndex: 1100,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: '20px', fontFamily: 'var(--jordyn-font)',
    }} onClick={onClose}>
      <div style={{
        background: '#fff', borderRadius: 18,
        width: '100%', maxWidth: 560, maxHeight: '90vh',
        overflow: 'hidden', display: 'flex', flexDirection: 'column',
        boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
        animation: 'fadeUp .22s ease',
      }} onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div style={{
          background: 'linear-gradient(135deg, #7c3aed, #a855f7)',
          color: '#fff', padding: '16px 20px',
          display: 'flex', alignItems: 'center', gap: 12,
        }}>
          <div style={{
            width: 44, height: 44, borderRadius: '50%',
            background: c.bg, color: '#fff',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '1.2rem', fontWeight: 900,
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
            border: '2px solid rgba(255,255,255,0.4)',
          }}>
            {(vendedor.nombre || '?').charAt(0).toUpperCase()}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '0.65rem', fontWeight: 700, opacity: 0.85, letterSpacing: '0.5px', textTransform: 'uppercase' }}>
              Gestión de extras
            </div>
            <div style={{ fontSize: '1.05rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {vendedor.nombre}
            </div>
            <div style={{ fontSize: '0.7rem', opacity: 0.9, marginTop: 2 }}>
              Rifa: {rifa.nombre}
            </div>
          </div>
          <button onClick={onClose} style={{
            background: 'rgba(255,255,255,0.2)', border: 'none', color: '#fff',
            width: 32, height: 32, borderRadius: 8, cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '1rem',
          }}>
            <i className="bi bi-x-lg"></i>
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '18px 20px', overflowY: 'auto', flex: 1 }}>

          {loading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '36px 0' }}>
              <div className="jd-spinner" style={{ width: 36, height: 36 }}></div>
            </div>
          ) : (
            <>
              {/* Resumen actual */}
              <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 120, padding: '10px 14px', background: 'rgba(124,58,237,0.08)', border: '1.5px solid rgba(124,58,237,0.2)', borderRadius: 10 }}>
                  <div style={{ fontSize: '.55rem', fontWeight: 800, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 3 }}>
                    🎯 Fijos
                  </div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 900, color: '#7c3aed', lineHeight: 1 }}>
                    {numerosFijos.length}
                  </div>
                  <div style={{ fontSize: '.6rem', color: 'var(--jordyn-muted)', marginTop: 2 }}>de la categoría</div>
                </div>
                <div style={{ flex: 1, minWidth: 120, padding: '10px 14px', background: 'linear-gradient(135deg, rgba(245,158,11,0.1), rgba(251,191,36,0.08))', border: '1.5px solid rgba(245,158,11,0.3)', borderRadius: 10 }}>
                  <div style={{ fontSize: '.55rem', fontWeight: 800, color: '#d97706', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 3 }}>
                    ✨ Extras
                  </div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 900, color: '#d97706', lineHeight: 1 }}>
                    {numerosExtras.length}
                  </div>
                  <div style={{ fontSize: '.6rem', color: 'var(--jordyn-muted)', marginTop: 2 }}>solo esta rifa</div>
                </div>
                <div style={{ flex: 1, minWidth: 120, padding: '10px 14px', background: 'rgba(5,150,105,0.08)', border: '1.5px solid rgba(5,150,105,0.25)', borderRadius: 10 }}>
                  <div style={{ fontSize: '.55rem', fontWeight: 800, color: '#059669', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 3 }}>
                    Σ Total
                  </div>
                  <div style={{ fontSize: '1.4rem', fontWeight: 900, color: '#059669', lineHeight: 1 }}>
                    {numerosFijos.length + numerosExtras.length}
                  </div>
                  {rifa.precio > 0 && (
                    <div style={{ fontSize: '.6rem', color: 'var(--jordyn-muted)', marginTop: 2 }}>
                      {fmtMonto((numerosFijos.length + numerosExtras.length) * rifa.precio, rifa.moneda)}
                    </div>
                  )}
                </div>
              </div>

              {/* Lista de extras actuales */}
              {numerosExtras.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: '.62rem', fontWeight: 800, color: '#d97706', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 8 }}>
                    Extras actuales · click ✕ para quitar
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                    {numerosExtras.map((n) => {
                      const numStr = String(n.numero).padStart(dig, '0');
                      const key = `${numStr}-${n.serie}`;
                      const borrando = eliminando === key;
                      return (
                        <span key={key} style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5,
                          background: 'linear-gradient(135deg, #fef3c7, #fde68a)',
                          border: '1.5px solid #f59e0b',
                          borderRadius: 8, padding: '4px 4px 4px 10px',
                          fontSize: '.78rem', fontWeight: 800, color: '#92400e',
                          fontFamily: 'var(--jordyn-font)', letterSpacing: 1,
                          opacity: borrando ? 0.5 : 1,
                          transition: 'opacity .15s',
                        }}>
                          {numStr}
                          {esSim && (
                            <span style={{
                              background: n.serie === 'A' ? '#4361ee' : '#e91e8c',
                              color: '#fff', borderRadius: 4,
                              padding: '0 5px', fontSize: '.58rem', fontWeight: 900,
                            }}>{n.serie}</span>
                          )}
                          <button type="button" onClick={() => eliminar(numStr, n.serie, 'extra')}
                            disabled={borrando}
                            title="Quitar este número extra"
                            style={{
                              background: 'rgba(146,64,14,0.15)', border: 'none',
                              color: '#92400e', borderRadius: 4,
                              padding: '0 5px', fontSize: '.7rem', fontWeight: 900,
                              cursor: borrando ? 'wait' : 'pointer',
                              fontFamily: 'var(--jordyn-font)', lineHeight: 1,
                            }}>
                            {borrando ? '…' : '✕'}
                          </button>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Lista de fijos (solo lectura) */}
              {numerosFijos.length > 0 && (
                <details style={{ marginBottom: 8 }}>
                  <summary style={{
                    cursor: 'pointer', fontSize: '.62rem', fontWeight: 800,
                    color: '#7c3aed', textTransform: 'uppercase', letterSpacing: '1px',
                    marginBottom: 8,
                  }}>
                    🎯 Ver números fijos de la categoría ({numerosFijos.length}) ▾
                  </summary>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                    {numerosFijos.map((n, i) => {
                      const numStr = String(n.numero).padStart(dig, '0');
                      return (
                        <span key={`${numStr}-${n.serie}-${i}`} style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          background: 'rgba(124,58,237,0.08)',
                          border: '1px solid rgba(124,58,237,0.18)',
                          borderRadius: 6, padding: '2px 8px',
                          fontSize: '.7rem', fontWeight: 700, color: '#7c3aed',
                          fontFamily: 'var(--jordyn-font)', letterSpacing: 1,
                        }}>
                          {numStr}
                          {esSim && (
                            <span style={{
                              background: n.serie === 'A' ? '#4361ee' : '#e91e8c',
                              color: '#fff', borderRadius: 3,
                              padding: '0 4px', fontSize: '.55rem', fontWeight: 900,
                            }}>{n.serie}</span>
                          )}
                        </span>
                      );
                    })}
                  </div>
                  <div style={{ fontSize: '.6rem', color: 'var(--jordyn-muted)', marginTop: 6, fontStyle: 'italic' }}>
                    Los fijos no se editan aquí — vienen de la categoría asignada a la rifa.
                  </div>
                </details>
              )}

              {/* ── Sección: Agregar números extras ── */}
              <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1.5px dashed rgba(245,158,11,0.4)' }}>
                <div style={{ fontSize: '.62rem', fontWeight: 800, color: '#d97706', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <i className="bi bi-plus-circle-fill"></i> Agregar números extras
                  <span style={{ fontSize: '.58rem', color: 'var(--jordyn-muted)', fontWeight: 600, letterSpacing: 0, textTransform: 'none' }}>(solo esta rifa)</span>
                </div>

                {esSim && (
                  <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                    {['A', 'B'].map(s => (
                      <button key={s} type="button"
                        onClick={() => { setSerieSel(s); setSerieAuto(false); }}
                        style={{
                          flex: 1, padding: '7px', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: '.82rem',
                          background: !serieAuto && serieSel === s ? (s === 'A' ? '#f0f5ff' : '#fff0f5') : '#fff',
                          border: `1.5px solid ${!serieAuto && serieSel === s ? (s === 'A' ? '#4361ee' : '#e91e8c') : 'var(--jordyn-border)'}`,
                          color: !serieAuto && serieSel === s ? (s === 'A' ? '#4361ee' : '#e91e8c') : 'var(--jordyn-muted)',
                        }}>
                        Serie {s}
                      </button>
                    ))}
                    <button type="button"
                      onClick={() => setSerieAuto(true)}
                      style={{
                        flex: 1, padding: '7px', borderRadius: 8, cursor: 'pointer', fontWeight: 700, fontSize: '.78rem',
                        background: serieAuto ? 'rgba(5,150,105,0.08)' : '#fff',
                        border: `1.5px solid ${serieAuto ? 'rgba(5,150,105,0.4)' : 'var(--jordyn-border)'}`,
                        color: serieAuto ? '#059669' : 'var(--jordyn-muted)',
                      }}>
                      🤖 Auto
                    </button>
                  </div>
                )}

                <div style={{ background: 'rgba(245,158,11,0.05)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 10, padding: '10px 14px', marginBottom: 8 }}>
                  <label style={{ display: 'block', fontSize: '.62rem', fontWeight: 700, color: 'var(--jordyn-muted)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 6 }}>
                    Números (separados por coma, espacio o salto de línea)
                  </label>
                  <textarea
                    className="jd-input"
                    rows={3}
                    value={inputNums}
                    onChange={e => setInputNums(e.target.value)}
                    placeholder={dig === 2 ? 'Ej: 01, 45, 99 o uno por línea' : dig === 4 ? 'Ej: 0001, 0450, 1234 o uno por línea' : 'Ej: 001, 045, 123 o uno por línea'}
                    style={{ resize: 'vertical', fontFamily: 'monospace', letterSpacing: 2, fontSize: '.9rem', fontWeight: 700 }}
                  />
                  {numerosParsed.length > 0 && (
                    <div style={{ fontSize: '.68rem', color: '#059669', marginTop: 5, fontWeight: 700 }}>
                      ✅ {numerosParsed.length} número(s) válido(s): {numerosParsed.slice(0, 8).join(', ')}{numerosParsed.length > 8 ? '…' : ''}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={agregar}
                  disabled={enviando || numerosParsed.length === 0}
                  style={{
                    width: '100%', background: 'linear-gradient(135deg, #d97706, #f59e0b)',
                    border: 'none', color: '#fff', borderRadius: 9,
                    padding: '10px 18px', cursor: enviando || numerosParsed.length === 0 ? 'not-allowed' : 'pointer',
                    fontWeight: 700, fontSize: '.88rem',
                    opacity: enviando || numerosParsed.length === 0 ? 0.6 : 1,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                    fontFamily: 'var(--jordyn-font)',
                  }}>
                  {enviando
                    ? <><span className="jd-spinner" style={{ width: 14, height: 14, borderWidth: 2 }}></span> Agregando...</>
                    : <><i className="bi bi-plus-circle-fill"></i> Agregar {numerosParsed.length > 0 ? `${numerosParsed.length} número(s)` : 'extras'}</>
                  }
                </button>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: '12px 20px',
          borderTop: '1px solid var(--jordyn-border)',
          display: 'flex', justifyContent: 'flex-end', gap: 8,
        }}>
          <button type="button" onClick={onClose}
            style={{
              padding: '8px 18px',
              background: 'var(--jordyn-bg2)', border: '1.5px solid var(--jordyn-border)',
              color: 'var(--jordyn-text)', borderRadius: 8,
              fontWeight: 700, fontSize: '.82rem', cursor: 'pointer',
              fontFamily: 'var(--jordyn-font)',
            }}>
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}

export default function GestionRifas() {
  const { user } = useAuth();
  const [rifas,           setRifas]           = useState([]);
  const [rifasArchivadas, setRifasArchivadas] = useState([]);
  const [loading,         setLoading]         = useState(true);
  const [form,            setForm]            = useState(emptyForm);
  const [editId,          setEditId]          = useState(null);
  const [saving,          setSaving]          = useState(false);
  const [showForm,        setShowForm]        = useState(false);
  const [showArchivadas,  setShowArchivadas]  = useState(false);
  const [modalNums,       setModalNums]       = useState(null);
  const [modalCompartir,  setModalCompartir]  = useState(null);   // rifa: números por vendedor para compartir/imprimir
  const [modalResultado,  setModalResultado]  = useState(null);   // rifa: enviar el resultado (ganadores) a los vendedores
  const [modalNotificar,  setModalNotificar]  = useState(null);   // rifa: notificar a todos con la imagen de su ciudad
  const [confirmDelete,   setConfirmDelete]   = useState(null);
  const [deletingRifa,    setDeletingRifa]    = useState(false);
  const subiendoPublicidad = useRef(0);  // fotos o videos de la publicidad que aún están subiendo
  const choquesVendedores = useRef(0);   // envíos a vendedores a la misma hora que otro (lo cuenta ConfigVendedoresRifa)
  const [tasaValor,       setTasaValor]       = useState('');
  const [tasaBase,        setTasaBase]        = useState('');
  const [tasaResultado,   setTasaResultado]   = useState(null);
  const [showTasaPanel,   setShowTasaPanel]   = useState(false);
  // Vendedores cargados desde la categoría seleccionada
  const [vendedoresCat,      setVendedoresCat]      = useState([]);
  const [selectedVendorIds,  setSelectedVendorIds]  = useState([]);
  // Plantillas de ticket disponibles
  const [plantillas, setPlantillas] = useState([]);
  const [modalDesactivar, setModalDesactivar] = useState(null);
  // Modal de gestión de números extras de un vendedor en una rifa
  // { rifa, vendedor }  ó  null
  const [modalNumExtras, setModalNumExtras] = useState(null);
  const fileRef = useRef();

  // Cargar plantillas al montar
  useEffect(() => {
    API.get('/ticket-templates')
      .then(r => setPlantillas(r.data || []))
      .catch(() => { /* silencioso: si no existe la tabla aún, no rompe */ });
  }, []);

  const load = useCallback(async () => {
    try {
      const rifasRes = await API.get('/rifas');
      setRifas(rifasRes.data.filter(r => r.estado !== 'archivada'));
      setRifasArchivadas(rifasRes.data.filter(r => r.estado === 'archivada'));
    } catch { toast.error('Error cargando datos'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handlePrecioChange = (val) => {
    const num = parseMonto(val, form.moneda);
    // En dólares se deja tal cual lo escribe (puede ir por "7.")
    setForm(p => ({ ...p, precio: num, precio_display: p.moneda === 'USD' ? val : num ? fmtCOP(num) : '' }));
  };
  const cambiarMoneda = (moneda) => setForm(p => (p.moneda === moneda ? p : { ...p, moneda, precio: '', precio_display: '', ofertas: [] }));

  const handleSubPremioChange = (val) => {
    const num = parseCOP(val);
    setForm(p => ({ ...p, premio_secundario: num, premio_secundario_display: num ? fmtCOP(num) : '' }));
  };

  const handleImagen = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {   // video de principal: queda guardada su portada (ver videoDe)
      const sesion = sesionForm.current;
      const sigue = () => sesionForm.current === sesion;
      setSubiendoFotos('Subiendo…');
      try {
        const url = await subirPublicidad(file, (t) => { if (sigue()) setSubiendoFotos(t); });
        if (sigue()) { setForm(p => ({ ...p, imagen_base64: portadaDe(url) })); toast.success('Video listo. Guarda la rifa para que salga en la página.'); }
      } catch (err) { toast.error(err.message); }
      if (sigue()) setSubiendoFotos('');
      return;
    }
    if (file.size > 2 * 1024 * 1024) { toast.error('Imagen demasiado grande (máx 2MB)'); return; }
    setForm(p => ({ ...p, imagen_base64: '' }));
    const b64 = await fileToBase64(file);
    setForm(p => ({ ...p, imagen_base64: b64 }));
  };

  // Fotos y videos adicionales: se suben uno por uno y quedan como URLs (carrusel en la página)
  const [subiendoFotos, setSubiendoFotos] = useState('');   // avance de la subida ('' = nada subiendo)
  const sesionForm = useRef(0);                             // cambia al abrir otra rifa o cerrar el formulario
  useEffect(() => { sesionForm.current += 1; setSubiendoFotos(''); }, [editId, showForm]);
  const MAX_FOTOS = 10;
  const handleMasFotos = async (e) => {
    const archivos = [...(e.target.files || [])];
    e.target.value = '';
    if (!archivos.length) return;
    const cupo = MAX_FOTOS - (form.imagenes || []).length;
    if (cupo <= 0) { toast.error(`Máximo ${MAX_FOTOS} fotos o videos adicionales`); return; }
    const sesion = sesionForm.current;
    const sigue = () => sesionForm.current === sesion;   // si se cerró o se abrió otra rifa, no se le agrega a esa
    setSubiendoFotos('Subiendo…');
    let subidas = 0;
    for (const file of archivos.slice(0, cupo)) {
      if (!sigue()) return;
      const foto = file.type.startsWith('image/');
      if (foto && file.size > 5 * 1024 * 1024) { toast.error(`${file.name} pesa más de 5MB`); continue; }
      try {
        let url;
        if (foto) {
          const fd = new FormData();
          fd.append('imagen', file);
          url = (await API.post('/upload/rifa-foto', fd)).data.url;
        } else {
          url = await subirPublicidad(file, (t) => { if (sigue()) setSubiendoFotos(t); });
        }
        if (!sigue()) return;
        setForm(p => ({ ...p, imagenes: [...(p.imagenes || []), url] }));
        subidas++;
      } catch (err) { toast.error(`${file.name}: ${err.response?.data?.error || (foto ? 'no se pudo subir' : err.message)}`); }
      if (sigue()) setSubiendoFotos('Subiendo…');
    }
    if (!sigue()) return;
    setSubiendoFotos('');
    if (subidas) toast.success(`${subidas === 1 ? 'Agregado' : `${subidas} agregados`}. Guarda la rifa para que salga en la página.`);
    if (archivos.length > cupo) toast.info(`Solo se agregaron ${cupo}: el máximo es ${MAX_FOTOS}`);
  };
  // Pone de principal una de las adicionales; la que estaba de principal ocupa su lugar
  const hacerPrincipal = async (i) => {
    const nueva = form.imagenes[i];
    let anterior = videoDe(form.imagen_base64);
    if (anterior.startsWith('data:')) {       // foto recién elegida, sin guardar: se sube primero
      const sesion = sesionForm.current;
      setSubiendoFotos('Subiendo…');
      try {
        const fd = new FormData();
        fd.append('imagen', await (await fetch(anterior)).blob(), 'foto.jpg');
        anterior = (await API.post('/upload/rifa-foto', fd)).data.url;
      } catch (err) { toast.error(err.response?.data?.error || 'No se pudo cambiar la principal'); anterior = null; }
      if (sesionForm.current !== sesion) return;
      setSubiendoFotos('');
      if (!anterior) return;
    }
    setForm(p => ({ ...p, imagen_base64: portadaDe(nueva), imagenes: p.imagenes.flatMap(u => (u !== nueva ? [u] : anterior ? [anterior] : [])) }));
  };
  const moverFoto = (i, d) => setForm(p => {
    const l = [...(p.imagenes || [])]; const j = i + d;
    if (j < 0 || j >= l.length) return p;
    [l[i], l[j]] = [l[j], l[i]];
    return { ...p, imagenes: l };
  });

  const handleNueva = () => {
    setForm(emptyForm);
    setEditId(null);
    setVendedoresCat([]);
    setSelectedVendorIds([]);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };


  const handleEdit = async (r) => {
    const catId = r.categoria_seleccionada_id || null;
    setForm({
      nombre:                    r.nombre       || '',
      descripcion:               r.descripcion  || '',
      premio:                    r.premio       || '',
      precio:                    r.precio       || '',
      precio_display:            r.precio       ? fmtMonto(r.precio, r.moneda) : '',
      moneda:                    r.moneda       || 'COP',
      premio_secundario:         r.premio_secundario || '',
      premio_secundario_display: r.premio_secundario ? fmtCOP(r.premio_secundario) : '',
      fecha_sorteo:              r.fecha_sorteo ? r.fecha_sorteo.split('T')[0] : '',
      hora_sorteo:               r.hora_sorteo  ? String(r.hora_sorteo).slice(0,5) : '',
      loteria_ref:               r.loteria_ref  || '',
      tipo:                      r.tipo         || 'sencilla',
      cifras:                    r.cifras       || 3,
      imagen_base64:             r.imagen_url   || '',
      ticket_template_id:        r.ticket_template_id || null,
      ofertas:                   Array.isArray(r.ofertas) ? r.ofertas : [],
      categoria_seleccionada_id: catId,
      imagenes:                  Array.isArray(r.imagenes) ? r.imagenes : [],
      publicada:                 r.publicada !== false,
      premio_segundo:            r.premio_segundo || '',
      premio_tercero:            r.premio_tercero || '',
      premios_extra:             Array.isArray(r.premios_extra) ? r.premios_extra.map(p => ({ nombre: p.nombre || '', detalle: p.detalle || '', requisito: p.requisito || '', fecha_sorteo: p.fecha_sorteo || p.fecha_tope || '' })) : [],
      pago_diferido:             !!r.pago_diferido,
      diferido_limite_horas:     r.diferido_limite_horas ?? 3,
      diferido_max_numeros:      r.diferido_max_numeros ?? 10,
      venta_minima:              r.venta_minima ?? 1,
      recordatorios_programados: (Array.isArray(r.recordatorios_programados) ? r.recordatorios_programados : []).map(isoAHoraVE).filter(Boolean),
      imagenes_ubicacion:        Array.isArray(r.imagenes_ubicacion) ? r.imagenes_ubicacion : [],
      tickets_ubicacion:         Array.isArray(r.tickets_ubicacion) ? r.tickets_ubicacion : [],
      recordatorio_vendedores:   { ...RECORDATORIO_VENDEDORES_VACIO, ...(r.recordatorio_vendedores || {}) },
    });
    setVendedoresCat([]);
    setSelectedVendorIds([]);
    setEditId(r.id);
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Precargar vendedores de la categoría que ya tiene la rifa
    if (catId) {
      try {
        const res = await API.get(`/categorias-globales/${catId}/para-rifa`);
        const vends = res.data.vendedores || [];
        setVendedoresCat(vends);
        // Marcar como seleccionados los que ya están en la rifa
        const idsEnRifa = (r.vendedores || []).map(v => v.id);
        if (idsEnRifa.length > 0) {
          // Intersección: solo los que vienen de la categoría Y están en la rifa
          const preseleccionados = vends
            .filter(v => idsEnRifa.includes(v.vendedor_id))
            .map(v => v.vendedor_id);
          setSelectedVendorIds(preseleccionados.length > 0 ? preseleccionados : vends.map(v => v.vendedor_id));
        } else {
          setSelectedVendorIds(vends.map(v => v.vendedor_id));
        }
      } catch {
        toast.error('No se pudo cargar la categoría de la rifa');
      }
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.nombre || !form.premio || !form.precio) { toast.error('Nombre, premio y precio son requeridos'); return; }
    if (form.pago_diferido && !form.fecha_sorteo) { toast.error('Para permitir apartar sin pagar la rifa necesita fecha de sorteo'); return; }
    if (form.recordatorio_vendedores?.activo && !form.recordatorio_vendedores.horas?.length) { toast.error('El mensaje a los vendedores necesita al menos una hora (toca «Agregar hora»)'); return; }
    if (form.recordatorio_vendedores?.activo && !form.recordatorio_vendedores.fechas?.length && !form.recordatorio_vendedores.dias?.length) { toast.error('Marca en el calendario los días en que sale el mensaje a los vendedores'); return; }
    if (subiendoFotos) { toast.info('Espera a que termine de subir la foto o el video de la rifa'); return; }
    if (subiendoPublicidad.current > 0) { toast.info('Espera a que termine de subir la foto o el video de la publicidad'); return; }
    if (choquesVendedores.current > 0) { toast.error('Dos envíos automáticos a los vendedores quedan a la misma hora: cambia la hora marcada en rojo'); return; }
    const tablita = form.recordatorio_vendedores?.tablita;
    if (tablita?.activo && (!tablita.fechas?.length || !tablita.horas?.length)) { toast.error('A la tablita de los vendedores le faltan los días o la hora'); return; }
    setSaving(true);
    try {
      // Solo los vendedores marcados con checkbox
      const vendedoresSeleccionados = vendedoresCat
        .filter(v => selectedVendorIds.includes(v.vendedor_id))
        .map(v => ({ vendedor_id: v.vendedor_id, categoria_id: form.categoria_seleccionada_id }));

      const payload = {
        nombre:                form.nombre,
        descripcion:           form.descripcion,
        premio:                form.premio,
        precio:                form.precio,
        moneda:                form.moneda,
        premio_secundario:     form.premio_secundario || null,
        fecha_sorteo:          form.fecha_sorteo || null,
        hora_sorteo:           form.hora_sorteo  || null,
        loteria_ref:           form.loteria_ref  || null,
        tipo:                  form.tipo,
        cifras:                Number(form.cifras) || 3,
        // Sin principal, la primera de las adicionales ocupa su lugar
        imagen_url:            form.imagen_base64 || portadaDe(form.imagenes?.[0]) || null,
        ticket_template_id:    form.ticket_template_id || null,
        ofertas:               form.ofertas || [],
        vendedores_categorias: vendedoresSeleccionados,
        categoria_id:          form.categoria_seleccionada_id || null,
        imagenes:              (form.imagenes || []).slice(form.imagen_base64 ? 0 : 1),
        publicada:             form.publicada !== false,
        premio_segundo:        form.premio_segundo || '',
        premio_tercero:        form.premio_tercero || '',
        premios_extra:         (form.premios_extra || []).filter(p => p.nombre.trim()),
        pago_diferido:         !!form.pago_diferido,
        diferido_limite_horas: Number(form.diferido_limite_horas) || 0,
        diferido_max_numeros:  Number(form.diferido_max_numeros) || 10,
        venta_minima:          Math.max(1, Number(form.venta_minima) || 1),
        recordatorios_programados: (form.recordatorios_programados || []).map(horaVEAIso).filter(Boolean),
        imagenes_ubicacion:    form.imagenes_ubicacion || [],
        tickets_ubicacion:     (form.tickets_ubicacion || []).filter(t => t.ubicacion?.trim() && t.template_id),
        recordatorio_vendedores: form.recordatorio_vendedores || RECORDATORIO_VENDEDORES_VACIO,
      };
      if (editId) {
        await API.put(`/rifas/${editId}`, payload);
        toast.success('Rifa actualizada');
      } else {
        await API.post('/rifas', payload);
        toast.success('Rifa creada — lotes de caja generados automáticamente');
      }
      setShowForm(false); setForm(emptyForm); setEditId(null); setVendedoresCat([]); setSelectedVendorIds([]); load();
    } catch (err) { toast.error(err.response?.data?.error || 'Error guardando rifa'); }
    finally { setSaving(false); }
  };

  // Publicar u ocultar de la página del cliente sin tocar nada más de la rifa
  const handlePublicar = async (r) => {
    try {
      await API.put(`/rifas/${r.id}`, { publicada: r.publicada === false });
      toast.success(r.publicada === false ? 'Rifa publicada en la página del cliente' : 'Rifa oculta de la página del cliente');
      load();
    } catch { toast.error('No se pudo cambiar'); }
  };
  const handleToggle   = async (r) => { try { await API.put(`/rifas/${r.id}`, { activa: !r.activa, estado: r.activa ? 'inactiva' : 'activa' }); toast.success(r.activa ? 'Rifa desactivada' : 'Rifa activada'); load(); } catch { toast.error('Error'); } };
  const handleArchivar = async (r) => { try { await API.put(`/rifas/${r.id}`, { activa: false, estado: 'archivada' }); toast.success('Rifa archivada'); load(); } catch (err) { toast.error(err.response?.data?.error || 'Error archivando rifa'); } };
  // Desarchivar: vuelve a la lista de rifas como INACTIVA (se activa aparte, cuando el dueño quiera)
  const handleDesarchivar = async (r) => { try { await API.put(`/rifas/${r.id}`, { activa: false, estado: 'inactiva' }); toast.success('Rifa desarchivada: quedó inactiva, actívala cuando quieras'); load(); } catch (err) { toast.error(err.response?.data?.error || 'Error desarchivando rifa'); } };
  // Paso 1: intentar DELETE sin force. Si el backend devuelve 409 con info,
  // se guarda en confirmDelete para mostrar el modal de advertencia.
  const handleDelete = async (r) => {
    try {
      await API.delete(`/rifas/${r.id}`);
      toast.success('Rifa eliminada');
      load();
    } catch (err) {
      const data = err.response?.data;
      if (err.response?.status === 409 && data?.requiere_fuerza) {
        // Hay ventas → abrir modal de advertencia con la info que devolvió el backend
        setConfirmDelete({ rifa: r, info: data });
      } else {
        toast.error(data?.error || 'Error eliminando rifa');
      }
    }
  };

  // Paso 2: el usuario confirmó en el modal → borrar con force=true
  const handleDeleteForce = async () => {
    if (!confirmDelete) return;
    setDeletingRifa(true);
    try {
      await API.delete(`/rifas/${confirmDelete.rifa.id}?force=true`);
      toast.success(`Rifa "${confirmDelete.rifa.nombre}" eliminada junto con sus ventas`);
      setConfirmDelete(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error eliminando rifa');
    } finally {
      setDeletingRifa(false);
    }
  };

  const rifasActivas = rifas.filter(r => r.activa);

  /* ── Vista de la lista: resumen, buscador, filtros y vendedores plegados ── */
  const VEND_VISIBLES = 12;
  const [vendAbiertos, setVendAbiertos] = useState({});      // rifa.id → lista completa de vendedores a la vista
  const [busqRifa,     setBusqRifa]     = useState('');
  const [filtroRifas,  setFiltroRifas]  = useState('todas'); // todas | activas | inactivas | publicadas | ocultas
  // Días que faltan para el sorteo (hora de Venezuela); null si no tiene fecha
  const diasParaSorteo = (r) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(r.fecha_sorteo || ''));
    if (!m) return null;
    const hoy = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Caracas' }));
    return Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / 86400000);
  };
  const FILTROS_RIFAS = [
    ['todas',      'Todas',          () => true],
    ['activas',    'Activas',        r => r.activa],
    ['inactivas',  'Inactivas',      r => !r.activa],
    ['publicadas', 'En la página',   r => r.activa && r.publicada !== false],
    ['ocultas',    'Ocultas',        r => r.publicada === false],
  ];
  const textoBusq = busqRifa.trim().toLowerCase();
  const rifasVista = rifas
    .filter((FILTROS_RIFAS.find(f => f[0] === filtroRifas) || FILTROS_RIFAS[0])[2])
    .filter(r => !textoBusq || [r.nombre, r.premio, r.loteria_ref].some(v => String(v || '').toLowerCase().includes(textoBusq)))
    // Las que juegan más pronto primero (hoy, mañana…) y las de más días al final;
    // las que ya jugaron (o sin fecha) quedan de últimas, la más reciente primero
    .map(r => ({ r, d: diasParaSorteo(r) }))
    .sort((a, b) => {
      const pa = a.d == null || a.d < 0, pb = b.d == null || b.d < 0;
      if (pa !== pb) return pa ? 1 : -1;
      if (a.d !== b.d) return pa ? (b.d ?? -1e9) - (a.d ?? -1e9) : a.d - b.d;
      return String(a.r.hora_sorteo || '99').localeCompare(String(b.r.hora_sorteo || '99'));
    })
    .map(x => x.r);
  const resumenRifas = {
    activas:    rifasActivas.length,
    publicadas: rifasActivas.filter(r => r.publicada !== false).length,
    vendedores: new Set(rifasActivas.flatMap(r => (r.vendedores || []).map(v => v.id))).size,
    ventas:     rifasActivas.reduce((t, r) => t + (Number(r.total_ventas) || 0), 0),
    ingresos:   rifasActivas.filter(r => r.moneda !== 'USD').reduce((t, r) => t + (Number(r.ingresos_totales) || 0), 0),
    ingresosUSD: rifasActivas.filter(r => r.moneda === 'USD').reduce((t, r) => t + (Number(r.ingresos_totales) || 0), 0),
    proxima:    rifasActivas.map(r => ({ r, d: diasParaSorteo(r) })).filter(x => x.d != null && x.d >= 0).sort((a, b) => a.d - b.d)[0] || null,
  };

  /* ── Tarjeta de rifa ── */
  const RifaCard = ({ r, archivada = false }) => {
    const ofertas   = Array.isArray(r.ofertas) ? r.ofertas : [];
    const vends     = Array.isArray(r.vendedores) ? r.vendedores : [];
    const totalNums = vends.reduce((acc, v) => acc + (v.numeros_count || 0), 0);
    // Con muchos vendedores la tarjeta se hace eterna: se muestran los primeros y el resto se despliega
    const vendAbierto = !!vendAbiertos[r.id];
    const vendsVista  = vendAbierto ? vends : vends.slice(0, VEND_VISIBLES);
    const diasSorteo  = diasParaSorteo(r);

    // Color del avatar por vendedor (estable: hash simple por nombre)
    const colorVend = (nombre = '') => {
      const paleta = [
        { bg:'linear-gradient(135deg,#7c3aed,#a855f7)', text:'#fff' },
        { bg:'linear-gradient(135deg,#0abfbc,#22d3d0)', text:'#fff' },
        { bg:'linear-gradient(135deg,#f59e0b,#fbbf24)', text:'#fff' },
        { bg:'linear-gradient(135deg,#06d6a0,#10b981)', text:'#fff' },
        { bg:'linear-gradient(135deg,#ec4899,#f472b6)', text:'#fff' },
        { bg:'linear-gradient(135deg,#3b82f6,#60a5fa)', text:'#fff' },
        { bg:'linear-gradient(135deg,#ef4444,#f87171)', text:'#fff' },
        { bg:'linear-gradient(135deg,#14b8a6,#2dd4bf)', text:'#fff' },
      ];
      let h = 0;
      for (let i = 0; i < nombre.length; i++) h = (h * 31 + nombre.charCodeAt(i)) >>> 0;
      return paleta[h % paleta.length];
    };

    return (
      <div className={`jd-card ${r.activa ? 'jd-card-primary' : ''} fade-in`}
           style={{
             opacity: r.activa ? 1 : 0.72,
             height: '100%',
             padding: 0,
             overflow: 'hidden',
             display: 'flex',
             flexDirection: 'column',
             border: r.activa ? '1.5px solid rgba(10,191,188,0.25)' : '1px solid var(--jordyn-border)',
             boxShadow: r.activa ? '0 4px 20px rgba(10,191,188,0.08)' : '0 2px 8px rgba(0,0,0,0.04)',
             transition: 'transform .2s, box-shadow .2s',
           }}>

        {/* ══════ BANNER DE IMAGEN — completa, sin recortes ══════ */}
        <div style={{
          position: 'relative',
          width: '100%',
          aspectRatio: '16 / 10',
          background: r.imagen_url
            ? `linear-gradient(135deg, rgba(10,30,30,0.04), rgba(124,58,237,0.04)), url(${r.imagen_url}) center/cover no-repeat`
            : 'linear-gradient(135deg,#0abfbc22,#7c3aed22)',
          overflow: 'hidden',
        }}>
          {/* Fondo borroso para rellenar (efecto cinema) */}
          {r.imagen_url && (
            <div style={{
              position: 'absolute', inset: 0,
              background: `url(${r.imagen_url}) center/cover no-repeat`,
              filter: 'blur(28px) brightness(0.55)',
              transform: 'scale(1.15)',
            }}></div>
          )}
          {/* Imagen completa por encima del fondo borroso */}
          {r.imagen_url ? (
            <img
              src={r.imagen_url}
              alt={r.premio || r.nombre}
              style={{
                position: 'absolute', inset: 0,
                width: '100%', height: '100%',
                objectFit: 'contain',
                display: 'block',
              }}
            />
          ) : (
            <div style={{
              position: 'absolute', inset: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '3.5rem', opacity: 0.5,
            }}>🎰</div>
          )}

          {/* Overlay de badges arriba-derecha */}
          <div style={{
            position: 'absolute', top: 10, right: 10,
            display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-end',
            zIndex: 2,
          }}>
            <span className={r.activa ? 'badge-disponible' : 'badge-agotado'}
                  style={{ fontSize: '0.66rem', boxShadow: '0 2px 8px rgba(0,0,0,0.2)', backdropFilter: 'blur(4px)' }}>
              {archivada ? 'ARCHIVADA' : r.activa ? '● ACTIVA' : r.cerrada_visible ? 'VENTAS CERRADAS' : 'INACTIVA'}
            </span>
            {r.tipo && (
              <span className={r.tipo === 'simultanea' ? 'badge-simultanea' : 'badge-sencilla'}
                    style={{ fontSize: '0.62rem', boxShadow: '0 2px 8px rgba(0,0,0,0.2)', backdropFilter: 'blur(4px)' }}>
                {r.tipo === 'simultanea' ? '⚡ SIMULTÁNEA' : '🎯 SENCILLA'}
              </span>
            )}
            {r.activa && !archivada && (
              <span title={r.publicada === false ? 'No sale en la página del cliente ni la ofrece el bot' : 'Sale en la página del cliente'}
                    style={{ fontSize:'0.6rem', fontWeight:800, borderRadius:20, padding:'2px 8px', display:'inline-flex', alignItems:'center', gap:4, whiteSpace:'nowrap', boxShadow:'0 2px 8px rgba(0,0,0,0.2)',
                      background: r.publicada === false ? 'rgba(40,40,40,0.85)' : 'rgba(8,154,151,0.92)', color:'#fff' }}>
                <i className={`bi ${r.publicada === false ? 'bi-eye-slash-fill' : 'bi-globe2'}`} style={{ fontSize:'0.58rem' }}></i>
                {r.publicada === false ? 'OCULTA' : 'PUBLICADA'}
              </span>
            )}
            {r.pago_diferido && !archivada && (
              <span title="Los clientes pueden apartar sin pagar" style={{ fontSize:'0.6rem', fontWeight:800, borderRadius:20, padding:'2px 8px', whiteSpace:'nowrap', boxShadow:'0 2px 8px rgba(0,0,0,0.2)', background:'rgba(124,58,237,0.92)', color:'#fff' }}>
                🔖 APARTA Y PAGA DESPUÉS
              </span>
            )}
            {r.desactivar_en && r.activa && (
              <span title={`Se desactiva: ${new Date(r.desactivar_en).toLocaleString('es-CO',{timeZone:'America/Caracas'})}`}
                    style={{ fontSize:'0.58rem',fontWeight:700,background:'rgba(230,57,70,0.92)',color:'#fff',borderRadius:20,padding:'2px 8px',display:'inline-flex',alignItems:'center',gap:4,whiteSpace:'nowrap',boxShadow:'0 2px 8px rgba(0,0,0,0.25)' }}>
                <i className="bi bi-clock-fill" style={{ fontSize:'0.55rem' }}></i>
                {new Date(r.desactivar_en).toLocaleString('es-CO',{ day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:true,timeZone:'America/Caracas' })}
              </span>
            )}
          </div>

          {/* Etiqueta de precio arriba-izquierda */}
          <div style={{
            position: 'absolute', top: 10, left: 10,
            background: 'rgba(255,255,255,0.95)',
            borderRadius: 50,
            padding: '5px 14px',
            fontSize: '0.85rem',
            fontWeight: 800,
            color: 'var(--jordyn-gold)',
            boxShadow: '0 4px 14px rgba(0,0,0,0.18)',
            backdropFilter: 'blur(8px)',
            zIndex: 2,
          }}>
            💰 {fmtMonto(r.precio, r.moneda)}
          </div>

          {/* Franja inferior con nombre + premio sobre la imagen */}
          <div style={{
            position: 'absolute', left: 0, right: 0, bottom: 0,
            background: 'linear-gradient(to top, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.4) 60%, transparent 100%)',
            padding: '40px 14px 12px',
            zIndex: 1,
          }}>
            <h5 style={{
              fontWeight: 800, fontSize: '1.1rem', color: '#fff',
              marginBottom: 3, lineHeight: 1.15,
              textShadow: '0 2px 8px rgba(0,0,0,0.6)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>{r.nombre}</h5>
            <div style={{
              fontSize: '0.78rem', color: 'rgba(255,255,255,0.92)',
              fontWeight: 600, textShadow: '0 1px 4px rgba(0,0,0,0.6)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>🏆 {r.premio}</div>
          </div>
        </div>

        {/* ══════ CONTENIDO DEL CARD ══════ */}
        <div style={{ padding: '14px 16px 16px', flex: 1, display: 'flex', flexDirection: 'column' }}>

          {/* Datos clave en grid */}
          <div className="row g-2 mb-3" style={{ fontSize: '0.78rem' }}>
            <div className="col-6">
              <div style={{ color: 'var(--jordyn-muted)', fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 2 }}>📅 SORTEO</div>
              <div style={{ fontWeight: 700, fontSize: '0.8rem', color: 'var(--jordyn-text)' }}>
                {fmtF(r.fecha_sorteo)}
              </div>
              {fmtHoraSorteo(r.hora_sorteo) && (
                <div style={{ fontSize:'0.7rem', color:'var(--jordyn-primary)', fontWeight:700, marginTop: 1 }}>
                  🕐 {fmtHoraSorteo(r.hora_sorteo)}
                </div>
              )}
              {diasSorteo != null && !archivada && (
                <span style={{ display:'inline-block', marginTop:5, borderRadius:20, padding:'2px 9px', fontSize:'.66rem', fontWeight:800,
                  background: diasSorteo < 0 ? 'var(--jordyn-bg2)' : diasSorteo <= 1 ? 'rgba(230,57,70,.12)' : diasSorteo <= 3 ? 'rgba(240,165,0,.14)' : 'rgba(10,191,188,.1)',
                  color: diasSorteo < 0 ? 'var(--jordyn-muted)' : diasSorteo <= 1 ? '#c62e3a' : diasSorteo <= 3 ? '#b37700' : 'var(--jordyn-primary)' }}>
                  {diasSorteo < 0 ? `Se jugó hace ${-diasSorteo} día${diasSorteo === -1 ? '' : 's'}` : diasSorteo === 0 ? '¡Se juega hoy!' : diasSorteo === 1 ? 'Se juega mañana' : `Faltan ${diasSorteo} días`}
                </span>
              )}
            </div>
            <div className="col-3">
              <div style={{ color: 'var(--jordyn-muted)', fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 2 }}>🎟 VENTAS</div>
              <div style={{ fontWeight: 800, color: 'var(--jordyn-primary)', fontSize: '1rem', lineHeight: 1 }}>{r.total_ventas || 0}</div>
            </div>
            <div className="col-3">
              <div style={{ color: 'var(--jordyn-muted)', fontSize: '0.6rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 2 }}>💵 TOTAL</div>
              <div style={{ fontWeight: 800, color: 'var(--jordyn-green)', fontSize: '0.82rem', lineHeight: 1 }}>{fmtMonto(r.ingresos_totales, r.moneda)}</div>
            </div>
          </div>

          {/* Vendedores — diseño mejorado con avatares de colores (ahora son BOTONES) */}
          {vends.length > 0 && (
            <div style={{
              marginBottom: '0.75rem',
              padding: '10px 12px',
              background: 'linear-gradient(135deg, rgba(124,58,237,0.06), rgba(124,58,237,0.02))',
              border: '1.5px solid rgba(124,58,237,0.22)',
              borderRadius: 12,
            }}>
              <div style={{
                fontSize: '.62rem', fontWeight: 800, color: '#7c3aed',
                textTransform: 'uppercase', letterSpacing: '1px',
                marginBottom: 10, display: 'flex',
                justifyContent: 'space-between', alignItems: 'center',
              }}>
                <span style={{ display:'inline-flex', alignItems:'center', gap:6 }}>
                  <i className="bi bi-people-fill"></i>
                  {vends.length} VENDEDOR{vends.length !== 1 ? 'ES' : ''}
                </span>
                <span style={{
                  background: 'rgba(124,58,237,0.15)',
                  borderRadius: 20, padding: '2px 9px',
                  fontSize: '.6rem', fontWeight: 700,
                }}>
                  🔒 {totalNums} reservado{totalNums !== 1 ? 's' : ''}
                </span>
              </div>

              {/* Aviso interactivo */}
              <div style={{
                fontSize: '.6rem', color: 'var(--jordyn-muted)',
                fontStyle: 'italic', marginBottom: 8,
                display: 'flex', alignItems: 'center', gap: 4,
              }}>
                <i className="bi bi-hand-index-thumb"></i>
                Toca un vendedor para asignarle números extras
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {vendsVista.map(v => {
                  const c = colorVend(v.nombre || '');
                  const extras = v.extras_count || 0;
                  const fijos  = v.fijos_count  || 0;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setModalNumExtras({ rifa: r, vendedor: v })}
                      title={`${v.nombre} · ${v.numeros_count || 0} números (${fijos} fijos${extras ? ` + ${extras} extras` : ''}) — Click para gestionar extras`}
                      style={{
                        background: '#fff',
                        border: '1.5px solid rgba(124,58,237,0.18)',
                        borderRadius: 24,
                        padding: '3px 10px 3px 3px',
                        fontSize: '.7rem',
                        color: 'var(--jordyn-text)',
                        fontWeight: 700,
                        display: 'inline-flex', alignItems: 'center', gap: 6,
                        boxShadow: '0 1px 3px rgba(124,58,237,0.08)',
                        cursor: 'pointer',
                        fontFamily: 'var(--jordyn-font)',
                        transition: 'transform .12s, box-shadow .12s, border-color .12s',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.transform = 'translateY(-2px)';
                        e.currentTarget.style.boxShadow = '0 4px 12px rgba(124,58,237,0.25)';
                        e.currentTarget.style.borderColor = 'rgba(124,58,237,0.45)';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.transform = '';
                        e.currentTarget.style.boxShadow = '0 1px 3px rgba(124,58,237,0.08)';
                        e.currentTarget.style.borderColor = 'rgba(124,58,237,0.18)';
                      }}>
                      <span style={{
                        width: 22, height: 22, borderRadius: '50%',
                        background: c.bg, color: c.text,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: '.68rem', fontWeight: 900,
                        boxShadow: '0 2px 5px rgba(0,0,0,0.15)',
                        flexShrink: 0,
                      }}>
                        {(v.nombre || '?').charAt(0).toUpperCase()}
                      </span>
                      <span style={{ maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {(v.nombre || '').split(' ')[0]}
                      </span>
                      <span style={{
                        background: 'rgba(124,58,237,0.12)',
                        color: '#7c3aed',
                        borderRadius: 10, padding: '1px 7px',
                        fontSize: '.62rem', fontWeight: 800,
                      }}>{v.numeros_count || 0}</span>
                    </button>
                  );
                })}
              </div>
              {vends.length > VEND_VISIBLES && (
                <button type="button" onClick={() => setVendAbiertos(p => ({ ...p, [r.id]: !p[r.id] }))} aria-expanded={vendAbierto}
                  style={{ marginTop: 9, width: '100%', border: '1.5px dashed rgba(124,58,237,0.38)', background: 'rgba(124,58,237,0.05)', color: '#7c3aed',
                    borderRadius: 9, padding: '7px 10px', cursor: 'pointer', fontSize: '.74rem', fontWeight: 700 }}>
                  <i className={`bi ${vendAbierto ? 'bi-chevron-up' : 'bi-chevron-down'} me-1`}></i>
                  {vendAbierto ? 'Ver menos' : `Ver los ${vends.length} vendedores (${vends.length - VEND_VISIBLES} más)`}
                </button>
              )}

              {/* ─── BUSCADOR DE NÚMERO GANADOR ─── */}
              <BuscadorGanador
                rifa={r}
                vends={vends}
                colorVend={colorVend}
                onAbrirVendedor={(vend) => setModalNumExtras({ rifa: r, vendedor: vend })}
              />
            </div>
          )}

          {vends.length === 0 && !archivada && r.activa && (
            <div style={{ marginBottom: '0.75rem', padding: '8px 12px', background: 'rgba(240,165,0,0.06)', border: '1px dashed rgba(240,165,0,0.35)', borderRadius: 8 }}>
              <div style={{ fontSize: '.68rem', color: 'var(--jordyn-gold)', fontWeight: 600 }}>
                <i className="bi bi-exclamation-triangle me-1"></i>
                Sin vendedores — todos los números son públicos
              </div>
            </div>
          )}

          {/* Ofertas */}
          {ofertas.length > 0 && (
            <div style={{ marginBottom: '0.75rem', padding: '8px 10px', background: 'rgba(10,191,188,.05)', border: '1px solid rgba(10,191,188,.2)', borderRadius: 8 }}>
              <div style={{ fontSize: '.6rem', fontWeight: 700, color: 'var(--jordyn-muted)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 5 }}>
                <i className="bi bi-tag-fill me-1" style={{ color: 'var(--jordyn-primary)' }}></i>{ofertas.length} oferta{ofertas.length > 1 ? 's' : ''} activa{ofertas.length > 1 ? 's' : ''}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {ofertas.map(o => {
                  const desc = r.precio > 0 ? Math.round((1 - o.precio_total / (r.precio * o.cantidad)) * 100) : 0;
                  return (
                    <span key={o.cantidad} style={{ background: 'rgba(10,191,188,.12)', color: 'var(--jordyn-primary)', border: '1px solid rgba(10,191,188,.3)', borderRadius: 20, padding: '2px 8px', fontSize: '.65rem', fontWeight: 700 }}>
                      ×{o.cantidad} → {fmtMonto(o.precio_total, r.moneda)} {desc > 0 && <span style={{ color: '#059669' }}>−{desc}%</span>}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {(r.total_ventas || 0) > 0 && (
            <div className="mb-3">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.65rem', color: 'var(--jordyn-muted)', marginBottom: 3 }}>
                <span>Progreso</span><span>{Math.min(100, Math.round((r.total_ventas / 1000) * 100))}%</span>
              </div>
              <div className="jd-progress"><div className="jd-progress-bar jd-progress-bar-primary" style={{ width: `${Math.min(100, (r.total_ventas / 1000) * 100)}%` }}></div></div>
            </div>
          )}

          {/* Spacer para empujar botones al final */}
          <div style={{ flex: 1 }}></div>

          {!archivada && (
            <div className="d-flex flex-wrap gap-2">
              <button className="btn-jordyn-outline" onClick={() => handleEdit(r)} style={{ fontSize: '0.75rem', padding: '4px 10px' }}><i className="bi bi-pencil-fill me-1"></i>Editar</button>
              <button onClick={() => setModalNums(r)} style={{ background: 'rgba(124,58,237,0.08)', border: '1.5px solid rgba(124,58,237,0.3)', color: '#7c3aed', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}><i className="bi bi-ticket-perforated-fill"></i> Administración de tickets</button>
              <button onClick={() => setModalCompartir(r)} title="Compartir o imprimir los números de cada vendedor" style={{ background: 'rgba(37,211,102,0.08)', border: '1.5px solid rgba(37,211,102,0.4)', color: '#128c7e', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}><i className="bi bi-share-fill"></i>Números por vendedor</button>
              <a href={`/imprimir-boletos?rifa=${r.id}`} style={{ background: 'rgba(240,165,0,0.08)', border: '1.5px solid rgba(240,165,0,0.3)', color: 'var(--jordyn-gold)', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4, textDecoration: 'none' }}><i className="bi bi-ticket-perforated"></i> Boleto</a>
              <button onClick={() => setModalResultado(r)} title="Cargar la foto del resultado o del ganador y enviarla a los vendedores que elijas" style={{ background: 'rgba(10,191,188,0.08)', border: '1.5px solid rgba(10,191,188,0.4)', color: 'var(--jordyn-primary-d)', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}><i className="bi bi-trophy-fill"></i> Resultado y ganadores</button>
              <button onClick={() => setModalNotificar(r)} title="Enviar un mensaje a todos los vendedores con la imagen de su ciudad" style={{ background: 'rgba(37,99,235,0.08)', border: '1.5px solid rgba(37,99,235,0.35)', color: '#2563eb', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}><i className="bi bi-bell-fill"></i> Notificar</button>
              {r.activa && (
                <button onClick={() => handlePublicar(r)} title={r.publicada === false ? 'Mostrarla en la página del cliente' : 'Quitarla de la página del cliente (sigue activa para los vendedores)'}
                  style={{ background: r.publicada === false ? 'rgba(8,154,151,0.08)' : 'transparent', border:'1.5px solid rgba(8,154,151,0.4)', color:'var(--jordyn-primary-d)', borderRadius:8, padding:'4px 10px', cursor:'pointer', fontSize:'0.75rem', fontWeight:600, display:'inline-flex', alignItems:'center', gap:4 }}>
                  <i className={`bi ${r.publicada === false ? 'bi-globe2' : 'bi-eye-slash'}`}></i>{r.publicada === false ? 'Publicar' : 'Ocultar'}
                </button>
              )}
              {/* Activar (si inactiva) — comportamiento directo */}
              {!r.activa && (
                <button onClick={() => handleToggle(r)} style={{ background:'transparent',border:'1.5px solid rgba(6,214,160,0.4)',color:'var(--jordyn-green)',borderRadius:8,padding:'4px 10px',fontFamily:'var(--jordyn-font)',fontWeight:600,fontSize:'0.75rem',cursor:'pointer' }}>Activar</button>
              )}
              {/* Desactivar (si activa) — abre modal de programación */}
              {r.activa && (
                <button onClick={() => setModalDesactivar(r)} style={{ background:'transparent',border:`1.5px solid ${r.desactivar_en?'rgba(230,57,70,0.7)':'rgba(230,57,70,0.4)'}`,color:'var(--jordyn-red)',borderRadius:8,padding:'4px 10px',fontFamily:'var(--jordyn-font)',fontWeight:600,fontSize:'0.75rem',cursor:'pointer',display:'inline-flex',alignItems:'center',gap:5 }}>
                  <i className="bi bi-clock-fill" style={{ fontSize:'0.65rem' }}></i>
                  {r.desactivar_en ? 'Reprogramar' : 'Desactivar'}
                </button>
              )}
              <button onClick={() => handleArchivar(r)} title="Archivar" style={{ background: 'transparent', border: '1.5px solid var(--jordyn-border)', color: 'var(--jordyn-muted)', borderRadius: 8, padding: '4px 8px', cursor: 'pointer', marginLeft: 'auto' }}><i className="bi bi-archive"></i></button>
              <button className="btn-jordyn-danger" onClick={() => handleDelete(r)} style={{ fontSize: '0.75rem', padding: '4px 10px' }} title="Eliminar rifa"><i className="bi bi-trash3"></i></button>
            </div>
          )}
          {archivada && (
            <div className="d-flex gap-2">
              <button className="btn-jordyn-danger" onClick={() => handleDelete(r)} style={{ fontSize: '0.75rem', padding: '4px 10px' }}><i className="bi bi-trash3"></i> Eliminar</button>
              <button onClick={() => handleDesarchivar(r)} title="Sacarla del archivo" style={{ background: 'rgba(6,214,160,0.08)', border: '1.5px solid rgba(6,214,160,0.35)', color: 'var(--jordyn-green)', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}><i className="bi bi-arrow-counterclockwise me-1"></i>Desarchivar</button>
            </div>
          )}
        </div>
      </div>
    );
  };

  /* ══════════════════════════════════════════════════════════
     RENDER
  ══════════════════════════════════════════════════════════ */
  return (
    <Layout title="GESTIÓN DE RIFAS">

      {/* Resumen de las rifas activas */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(150px, 1fr))', gap:10, marginBottom:14 }}>
        {[
          { ico:'bi-trophy-fill',   color:'#0abfbc', valor: resumenRifas.activas,    rotulo:`Rifa${resumenRifas.activas === 1 ? '' : 's'} activa${resumenRifas.activas === 1 ? '' : 's'}`, nota:`${resumenRifas.publicadas} en la página del cliente` },
          { ico:'bi-people-fill',   color:'#7c3aed', valor: resumenRifas.vendedores, rotulo:'Vendedores', nota:'con números en rifas activas' },
          { ico:'bi-ticket-perforated-fill', color:'#f0a500', valor: resumenRifas.ventas.toLocaleString('es-CO'), rotulo:'Ventas registradas', nota: [fmtCOP(resumenRifas.ingresos), ...(resumenRifas.ingresosUSD ? [fmtMonto(resumenRifas.ingresosUSD, 'USD')] : [])].join(' + ') },
          { ico:'bi-calendar-event-fill', color:'#e63946',
            valor: resumenRifas.proxima ? (resumenRifas.proxima.d === 0 ? 'Hoy' : resumenRifas.proxima.d === 1 ? 'Mañana' : `${resumenRifas.proxima.d} días`) : '—',
            rotulo:'Próximo sorteo', nota: resumenRifas.proxima ? resumenRifas.proxima.r.nombre : 'Sin fecha cargada' },
        ].map(t => (
          <div key={t.rotulo} className="jd-card" style={{ padding:'12px 14px', display:'flex', alignItems:'center', gap:12, borderLeft:`3px solid ${t.color}` }}>
            <div style={{ width:40, height:40, borderRadius:11, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', background:`${t.color}18`, color:t.color, fontSize:'1.15rem' }}>
              <i className={`bi ${t.ico}`}></i>
            </div>
            <div style={{ minWidth:0 }}>
              <div style={{ fontSize:'1.25rem', fontWeight:900, lineHeight:1.1, color:'var(--jordyn-text)' }}>{t.valor}</div>
              <div style={{ fontSize:'.7rem', fontWeight:700, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'.5px' }}>{t.rotulo}</div>
              <div style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{t.nota}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Buscador, filtros y nueva rifa */}
      <div className="d-flex justify-content-between align-items-center mb-4 flex-wrap gap-2">
        <div style={{ display:'flex', gap:8, flexWrap:'wrap', alignItems:'center', flex:'1 1 320px' }}>
          <div style={{ position:'relative', flex:'1 1 220px', maxWidth:340 }}>
            <i className="bi bi-search" style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)', color:'var(--jordyn-muted)', fontSize:'.85rem' }}></i>
            <input className="jd-input" value={busqRifa} onChange={e => setBusqRifa(e.target.value)} placeholder="Buscar rifa, premio o lotería…" aria-label="Buscar rifa" style={{ paddingLeft:34 }} />
          </div>
          <div style={{ display:'flex', gap:6, flexWrap:'wrap' }}>
            {FILTROS_RIFAS.map(([clave, etiqueta, prueba]) => {
              const n = rifas.filter(prueba).length;
              const sel = filtroRifas === clave;
              if (clave !== 'todas' && n === 0) return null;
              return (
                <button key={clave} type="button" aria-pressed={sel} onClick={() => setFiltroRifas(clave)}
                  style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'6px 12px', borderRadius:20, cursor:'pointer', fontSize:'.76rem', fontWeight:700,
                    border:`1.5px solid ${sel ? 'var(--jordyn-primary)' : 'var(--jordyn-border)'}`, background: sel ? 'rgba(10,191,188,.1)' : '#fff', color: sel ? 'var(--jordyn-primary)' : 'var(--jordyn-muted)' }}>
                  {etiqueta}
                  <span style={{ background: sel ? 'var(--jordyn-primary)' : 'var(--jordyn-bg2)', color: sel ? '#fff' : 'var(--jordyn-muted)', borderRadius:20, padding:'0 7px', fontSize:'.68rem', fontWeight:800 }}>{n}</span>
                </button>
              );
            })}
          </div>
        </div>
        <button className="btn-jordyn" onClick={handleNueva}><i className="bi bi-plus-lg me-1"></i>NUEVA RIFA</button>
      </div>

      {/* ═══ FORMULARIO CREAR / EDITAR ═══ */}
      {showForm && (
        <div className="jd-card jd-card-primary mb-4 fade-in">
          <h5 style={{ fontWeight: 800, fontSize: '1.1rem', color: 'var(--jordyn-primary)', marginBottom: '1.5rem' }}>
            {editId ? '✏️ Editar rifa' : '➕ Nueva rifa'}
          </h5>
          <form onSubmit={handleSubmit}>
            <div className="row g-3">

              {/* Imagen */}
              <div className="col-12">
                <label className="jd-label">FOTO O VIDEO PRINCIPAL</label>
                {form.imagen_base64 ? (
                  <div style={{ position: 'relative', width: '100%' }}>
                    <div style={{ width: '100%', aspectRatio: '16/9', background: 'var(--jordyn-bg2)', borderRadius: 10, border: '2px solid var(--jordyn-border)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <img src={form.imagen_base64} alt="Premio" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', borderRadius: 8, display: 'block' }} />
                    </div>
                    {esVideo(videoDe(form.imagen_base64)) && (
                      <a href={videoDe(form.imagen_base64)} target="_blank" rel="noreferrer" aria-label="Ver el video principal" title="Ver el video"
                        style={{ position:'absolute', top:'50%', left:'50%', transform:'translate(-50%,-50%)', width:56, height:56, borderRadius:'50%', background:'rgba(0,0,0,.6)', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'1.8rem', textDecoration:'none' }}>
                        <i className="bi bi-play-fill"></i>
                      </a>
                    )}
                    <button type="button" aria-label="Quitar la principal" onClick={() => setForm(p => ({ ...p, imagen_base64: '' }))} style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(230,57,70,0.85)', border: 'none', color: '#fff', borderRadius: 6, padding: '3px 9px', cursor: 'pointer' }}><i className="bi bi-x-lg"></i></button>
                  </div>
                ) : (
                  <div className="rifa-imagen-upload" onClick={() => { if (!subiendoFotos) fileRef.current?.click(); }}>
                    <i className="bi bi-image" style={{ fontSize: '2rem', color: 'var(--jordyn-primary)', display: 'block', marginBottom: 6 }}></i>
                    <div style={{ fontSize: '0.82rem', color: 'var(--jordyn-muted)', fontWeight: 500 }}>{subiendoFotos || 'Toca para subir la foto (máx 2MB) o el video del premio (máx 3 minutos)'}</div>
                  </div>
                )}
                <input ref={fileRef} type="file" accept={ACEPTA} style={{ display: 'none' }} onChange={handleImagen} />
              </div>

              {/* Más fotos y videos (carrusel tipo Instagram en la página del cliente) */}
              <div className="col-12">
                <label className="jd-label">
                  MÁS FOTOS Y VIDEOS
                  <span style={{ fontSize:'.6rem', color:'var(--jordyn-muted)', fontWeight:600, marginLeft:6, textTransform:'none', letterSpacing:0 }}>
                    (opcional — el cliente las pasa como en Instagram; la de arriba es la primera)
                  </span>
                </label>
                <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'stretch' }}>
                  {(form.imagenes || []).map((u, i) => (
                    <div key={u} style={{ position:'relative', width:104, height:104, borderRadius:10, overflow:'hidden', border:'2px solid var(--jordyn-border)', background:'var(--jordyn-bg2)' }}>
                      <img src={u.includes('/upload/') ? u.replace('/upload/', '/upload/f_auto,q_auto,c_fill,w_220,h_220/') : portadaDe(u)} alt={`${esVideo(u) ? 'Video' : 'Foto'} ${i + 2}`} style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }} />
                      {esVideo(u) && (
                        <a href={u} target="_blank" rel="noreferrer" aria-label={`Ver el video ${i + 2}`} title="Ver el video"
                          style={{ position:'absolute', top:'50%', left:'50%', transform:'translate(-50%,-50%)', width:34, height:34, borderRadius:'50%', background:'rgba(0,0,0,.6)', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'1.2rem', textDecoration:'none' }}>
                          <i className="bi bi-play-fill"></i>
                        </a>
                      )}
                      <span style={{ position:'absolute', top:4, left:4, background:'rgba(0,0,0,.65)', color:'#fff', borderRadius:10, padding:'0 6px', fontSize:'.62rem', fontWeight:800 }}>{i + 2}</span>
                      <button type="button" onClick={() => setForm(p => ({ ...p, imagenes: p.imagenes.filter((_, j) => j !== i) }))} aria-label={`Quitar ${esVideo(u) ? 'el video' : 'la foto'} ${i + 2}`} title="Quitar"
                        style={{ position:'absolute', top:4, right:4, background:'rgba(230,57,70,.9)', border:'none', color:'#fff', borderRadius:6, width:22, height:22, cursor:'pointer', fontSize:'.7rem', lineHeight:1 }}>✕</button>
                      <div style={{ position:'absolute', bottom:4, left:4, right:4, display:'flex', justifyContent:'space-between' }}>
                        <button type="button" onClick={() => moverFoto(i, -1)} disabled={i === 0} aria-label="Mover antes" title="Mover antes"
                          style={{ background:'rgba(255,255,255,.9)', border:'none', borderRadius:6, width:24, height:22, cursor:'pointer', opacity: i === 0 ? .4 : 1 }}>‹</button>
                        <button type="button" onClick={() => hacerPrincipal(i)} disabled={!!subiendoFotos} aria-label={`Poner ${esVideo(u) ? 'el video' : 'la foto'} ${i + 2} de principal`} title="Poner de principal"
                          style={{ background:'#ffc93c', border:'none', borderRadius:6, width:26, height:22, padding:0, cursor:'pointer', color:'#5a4300', fontSize:'.78rem' }}><i className="bi bi-star-fill"></i></button>
                        <button type="button" onClick={() => moverFoto(i, 1)} disabled={i === form.imagenes.length - 1} aria-label="Mover después" title="Mover después"
                          style={{ background:'rgba(255,255,255,.9)', border:'none', borderRadius:6, width:24, height:22, cursor:'pointer', opacity: i === form.imagenes.length - 1 ? .4 : 1 }}>›</button>
                      </div>
                    </div>
                  ))}
                  {(form.imagenes || []).length < MAX_FOTOS && (
                    <label style={{ width:104, height:104, borderRadius:10, border:'2px dashed var(--jordyn-border2)', background:'var(--jordyn-bg)', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:4, cursor: subiendoFotos ? 'wait' : 'pointer', color:'var(--jordyn-primary)', fontSize:'.7rem', fontWeight:700, textAlign:'center' }}>
                      {subiendoFotos
                        ? <><span className="jd-spinner" style={{ width:20, height:20, borderWidth:2 }}></span>{subiendoFotos}</>
                        : <><i className="bi bi-images" style={{ fontSize:'1.4rem' }}></i>Agregar foto o video</>}
                      <input type="file" accept={ACEPTA} multiple hidden disabled={!!subiendoFotos} onChange={handleMasFotos} />
                    </label>
                  )}
                </div>
                <div style={{ fontSize:'.66rem', color:'var(--jordyn-muted)', marginTop:6 }}>
                  Hasta {MAX_FOTOS} entre fotos (máx 5MB) y videos (máx 3 minutos y 100MB). Puedes elegir varios a la vez. Con la ⭐ lo pones de principal. En la página el video arranca solo y sin sonido; el cliente se lo activa con un botón. Los cambios se publican al guardar la rifa.
                </div>
              </div>

              {/* Nombre */}
              <div className="col-12 col-md-6">
                <label className="jd-label">NOMBRE DE LA RIFA *</label>
                <input className="jd-input" value={form.nombre} onChange={e => setForm(p => ({ ...p, nombre: e.target.value }))} placeholder="RIFA JORDYN #1" />
              </div>

              {/* Premio */}
              <div className="col-12 col-md-6">
                <label className="jd-label">
                  DESCRIPCIÓN DEL PREMIO *
                  <span style={{ fontSize:'.6rem', color:'var(--jordyn-muted)', fontWeight:600, marginLeft:6, textTransform:'none', letterSpacing:0 }}>
                    (el número va al ticket en grande)
                  </span>
                </label>
                <input className="jd-input" value={form.premio}
                  onChange={e => setForm(p => ({ ...p, premio: e.target.value }))}
                  placeholder="Ej: 500 Dólares · 1000 USD · Moto · TV 65" />
                <div style={{ fontSize:'.62rem', color:'var(--jordyn-muted)', marginTop:3 }}>
                  💡 Si empieza con número (ej: <b>500 Dólares</b>), el "500" aparece gigante con doble color amarillo/azul, y "Dólares" en cursiva al lado.
                </div>
              </div>

              {/* 2.º premio (opcional) */}
              <div className="col-12 col-md-6">
                <label className="jd-label">
                  🥈 2DO PREMIO
                  <span style={{ fontSize:'.6rem', color:'var(--jordyn-muted)', fontWeight:600, marginLeft:6, textTransform:'none', letterSpacing:0 }}>(opcional)</span>
                </label>
                <input className="jd-input" value={form.premio_segundo} maxLength={160}
                  onChange={e => setForm(p => ({ ...p, premio_segundo: e.target.value }))}
                  placeholder="Ej: 150 Dólares · Moto · 1.000.000 de pesos" />
              </div>

              {/* 3.er premio (opcional) */}
              <div className="col-12 col-md-6">
                <label className="jd-label">
                  🥉 3ER PREMIO
                  <span style={{ fontSize:'.6rem', color:'var(--jordyn-muted)', fontWeight:600, marginLeft:6, textTransform:'none', letterSpacing:0 }}>(opcional)</span>
                </label>
                <input className="jd-input" value={form.premio_tercero} maxLength={160}
                  onChange={e => setForm(p => ({ ...p, premio_tercero: e.target.value }))}
                  placeholder="Ej: 100 Dólares" />
              </div>

              {/* Equivalente en pesos del premio mayor: es lo que imprime el ticket ("ó 2.000.000 Pesos") */}
              <div className="col-12 col-md-6">
                <label className="jd-label">
                  PREMIO MAYOR EN PESOS
                  <span style={{ fontSize:'.6rem', color:'var(--jordyn-muted)', fontWeight:600, marginLeft:6, textTransform:'none', letterSpacing:0 }}>
                    (opcional, solo para el ticket)
                  </span>
                </label>
                <input className="jd-input" value={form.premio_secundario_display}
                  onChange={e => handleSubPremioChange(e.target.value)}
                  onBlur={() => form.premio_secundario && setForm(p => ({ ...p, premio_secundario_display: fmtCOP(p.premio_secundario) }))}
                  onFocus={() => setForm(p => ({ ...p, premio_secundario_display: p.premio_secundario ? String(p.premio_secundario) : '' }))}
                  placeholder="Ej: 2.000.000 (aparece como 'ó 2.000.000 Pesos')" />
                {form.premio_secundario > 0 && (
                  <div style={{ fontSize:'.7rem', color:'var(--jordyn-primary)', marginTop:3, fontWeight:600 }}>
                    En el ticket: <b>ó {Number(form.premio_secundario).toLocaleString('de-DE')} Pesos</b>
                  </div>
                )}
              </div>

              {/* Precio */}
              <div className="col-12 col-md-4">
                <label className="jd-label">PRECIO POR NÚMERO ({form.moneda}) *</label>
                <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
                  {[['COP', 'Pesos'], ['USD', 'Dólares']].map(([m, t]) => (
                    <button key={m} type="button" onClick={() => cambiarMoneda(m)} aria-pressed={form.moneda === m}
                      style={{ flex: 1, padding: '5px 8px', borderRadius: 8, cursor: 'pointer', fontSize: '.76rem', fontWeight: 700,
                        border: `1.5px solid ${form.moneda === m ? 'var(--jordyn-primary)' : 'var(--jordyn-border)'}`,
                        background: form.moneda === m ? 'rgba(10,191,188,.12)' : '#fff', color: form.moneda === m ? 'var(--jordyn-primary)' : 'var(--jordyn-muted)' }}>{t}</button>
                  ))}
                </div>
                <input className="jd-input" value={form.precio_display}
                  onChange={e => handlePrecioChange(e.target.value)}
                  onBlur={() => form.precio && setForm(p => ({ ...p, precio_display: fmtMonto(p.precio, p.moneda) }))}
                  onFocus={() => setForm(p => ({ ...p, precio_display: p.precio ? String(p.precio) : '' }))}
                  placeholder={form.moneda === 'USD' ? '10' : '$10.000'} style={{ fontWeight: 700, fontSize: '1rem' }} />
                {form.precio > 0 && <div style={{ fontSize: '0.72rem', color: 'var(--jordyn-primary)', marginTop: 3, fontWeight: 600 }}>= {fmtMonto(form.precio, form.moneda)} por boleto{form.moneda === 'USD' ? '. El cliente paga en pesos, Bs o dólares: se convierte solo a la tasa del día' : ''}</div>}
              </div>

              {/* Fecha */}
              <div className="col-12 col-md-4">
                <label className="jd-label">FECHA DE SORTEO</label>
                <input className="jd-input" type="date" value={form.fecha_sorteo} onChange={e => setForm(p => ({ ...p, fecha_sorteo: e.target.value }))} />
              </div>

              {/* Hora del sorteo (opcional) */}
              <div className="col-12 col-md-4">
                <label className="jd-label">
                  HORA DEL SORTEO
                  <span style={{ fontSize:'.6rem', color:'var(--jordyn-muted)', fontWeight:600, marginLeft:6, textTransform:'none', letterSpacing:0 }}>
                    (opcional)
                  </span>
                </label>
                <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                  <input
                    className="jd-input"
                    type="time"
                    value={form.hora_sorteo}
                    onChange={e => setForm(p => ({ ...p, hora_sorteo: e.target.value }))}
                    style={{ flex:1 }}
                  />
                  {form.hora_sorteo && (
                    <button type="button"
                      onClick={() => setForm(p => ({ ...p, hora_sorteo: '' }))}
                      title="Quitar hora"
                      style={{ background:'none', border:'1px solid var(--jordyn-border)', borderRadius:8, padding:'4px 9px', cursor:'pointer', color:'var(--jordyn-muted)', fontSize:'.85rem' }}>
                      ✕
                    </button>
                  )}
                </div>
                {/* Atajos rápidos: horarios del Táchira */}
                <div style={{ display:'flex', gap:5, marginTop:6, flexWrap:'wrap' }}>
                  {[
                    { lbl: '1:00 PM',  val: '13:00' },
                    { lbl: '4:00 PM',  val: '16:00' },
                    { lbl: '10:00 PM', val: '22:00' },
                  ].map(h => (
                    <button key={h.val} type="button"
                      onClick={() => setForm(p => ({ ...p, hora_sorteo: h.val }))}
                      style={{
                        background: form.hora_sorteo === h.val ? 'rgba(124,58,237,.1)' : '#fff',
                        border: `1px solid ${form.hora_sorteo === h.val ? '#7c3aed' : 'var(--jordyn-border)'}`,
                        color:  form.hora_sorteo === h.val ? '#7c3aed' : 'var(--jordyn-muted)',
                        borderRadius:6, padding:'3px 9px', cursor:'pointer',
                        fontSize:'.7rem', fontWeight:600,
                      }}>
                      {h.lbl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tipo */}
              <div className="col-12 col-md-4">
                <label className="jd-label">TIPO DE RIFA</label>
                <select className="jd-select" value={form.tipo} onChange={e => setForm(p => ({ ...p, tipo: e.target.value }))}>
                  <option value="sencilla">🎯 Sencilla (1 número ganador)</option>
                  <option value="simultanea">⚡ Simultánea (2 rifas paralelas)</option>
                </select>
              </div>

              {/* Cifras (cantidad de dígitos) — no editable después de crear */}
              <div className="col-12 col-md-4">
                <label className="jd-label">CIFRAS DEL NÚMERO</label>
                <select
                  className="jd-select"
                  value={form.cifras}
                  disabled={!!editId}
                  onChange={e => setForm(p => ({ ...p, cifras: Number(e.target.value) }))}
                >
                  <option value={2}>2 cifras · 00–99 (terminal)</option>
                  <option value={3}>3 cifras · 000–999 (cuadrícula)</option>
                  <option value={4}>4 cifras · 0000–9999 (buscador)</option>
                </select>
                {!!editId && (
                  <small style={{ color: 'var(--jordyn-muted)', fontSize: '.6rem' }}>
                    Las cifras no se cambian después de crear la rifa.
                  </small>
                )}
              </div>

              {/* Lotería */}
              <div className="col-12">
                <label className="jd-label">LOTERÍA DE REFERENCIA</label>
                <select className="jd-select" value={form.loteria_ref} onChange={e => setForm(p => ({ ...p, loteria_ref: e.target.value }))}>
                  <option value="">— Sin referencia —</option>
                  {LOTERIAS.map(grupo => (
                    <optgroup key={grupo.grupo} label={`─── ${grupo.grupo} ───`}>
                      {grupo.items.map(l => <option key={l} value={l}>{l}</option>)}
                    </optgroup>
                  ))}
                </select>
              </div>

              {/* ══ PLANTILLA DEL TICKET ══ */}
              <div className="col-12">
                <div style={{
                  background:'rgba(10,191,188,.05)',
                  border:'1px solid rgba(10,191,188,.2)',
                  borderRadius:10, padding:'14px 16px',
                }}>
                  <label className="jd-label" style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                    <span>
                      <i className="bi bi-ticket-perforated-fill me-1" style={{ color:'var(--jordyn-primary)' }}></i>
                      PLANTILLA DEL TICKET
                    </span>
                    <a href="/plantillas" target="_blank" rel="noopener noreferrer"
                      style={{
                        fontSize:'.65rem', color:'var(--jordyn-primary)',
                        textDecoration:'none', fontWeight:700, letterSpacing:0,
                        textTransform:'none',
                      }}>
                      <i className="bi bi-pencil-square me-1"></i>Gestionar plantillas
                    </a>
                  </label>

                  {plantillas.length === 0 ? (
                    <div style={{ fontSize:'.78rem', color:'var(--jordyn-muted)', padding:'8px 0' }}>
                      <i className="bi bi-info-circle me-1"></i>
                      No hay plantillas todavía. Crea una desde <a href="/plantillas" target="_blank" rel="noopener noreferrer" style={{ color:'var(--jordyn-primary)', fontWeight:700 }}>Plantillas</a> y vuelve aquí para asignarla.
                    </div>
                  ) : (
                    <MiniaturasPlantillas
                      plantillas={plantillas}
                      seleccionadaId={form.ticket_template_id}
                      onSelect={id => setForm(p => ({ ...p, ticket_template_id: id }))}
                    />
                  )}
                  {plantillas.length > 0 && (
                    <TicketsPorCiudad
                      plantillas={plantillas}
                      lista={form.tickets_ubicacion || []}
                      onChange={lista => setForm(p => ({ ...p, tickets_ubicacion: lista }))}
                    />
                  )}
                </div>
              </div>

              {/* Descripción */}
              <div className="col-12">
                <label className="jd-label">DESCRIPCIÓN ADICIONAL</label>
                <textarea className="jd-input" rows={2} value={form.descripcion} onChange={e => setForm(p => ({ ...p, descripcion: e.target.value }))} placeholder="Detalles del premio, condiciones, etc." style={{ resize: 'vertical' }} />
              </div>

              {/* ══ PREMIOS ADICIONALES ══ */}
              <div className="col-12">
                <div style={{ borderTop: '1px solid var(--jordyn-border)', paddingTop: '1.25rem' }}>
                  <label className="jd-label" style={{ fontSize: '.7rem' }}>
                    <i className="bi bi-gift-fill me-1" style={{ color: 'var(--jordyn-gold)' }}></i>PREMIOS ESPECIALES
                    <span style={{ fontSize:'.6rem', color:'var(--jordyn-muted)', fontWeight:600, marginLeft:6, textTransform:'none', letterSpacing:0 }}>
                      (opcional — premios aparte con su requisito y el día que juegan; salen en la página del cliente y los explica el bot)
                    </span>
                  </label>
                  <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                    {(form.premios_extra || []).map((p, i) => (
                      <div key={i} style={{ border:'1.5px solid rgba(240,165,0,.3)', background:'rgba(240,165,0,.04)', borderRadius:10, padding:'10px 12px' }}>
                        <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
                          <span style={{ fontSize:'1rem', flexShrink:0 }}>🎁</span>
                          <input className="jd-input" style={{ flex:'2 1 200px', fontWeight:700 }} value={p.nombre} maxLength={120} placeholder="Premio especial (ej: 100 Dólares extra)" aria-label={`Premio especial ${i + 1}`}
                            onChange={e => setForm(f => ({ ...f, premios_extra: f.premios_extra.map((x, j) => j === i ? { ...x, nombre: e.target.value } : x) }))} />
                          <button type="button" className="btn-jordyn-danger" style={{ padding:'8px 10px', fontSize:'.75rem' }} aria-label="Quitar premio especial" title="Quitar premio especial"
                            onClick={() => setForm(f => ({ ...f, premios_extra: f.premios_extra.filter((_, j) => j !== i) }))}><i className="bi bi-x-lg"></i></button>
                        </div>
                        <div className="row g-2" style={{ marginTop:2 }}>
                          <div className="col-12 col-md-7">
                            <label className="jd-label" style={{ fontSize:'.58rem' }}>REQUISITO PARA PARTICIPAR</label>
                            <input className="jd-input" value={p.requisito} maxLength={200} placeholder="Ej: Participa con abonos de 10$" aria-label={`Requisito del premio especial ${i + 1}`}
                              onChange={e => setForm(f => ({ ...f, premios_extra: f.premios_extra.map((x, j) => j === i ? { ...x, requisito: e.target.value } : x) }))} />
                          </div>
                          <div className="col-12 col-md-5">
                            <label className="jd-label" style={{ fontSize:'.58rem' }}>FECHA DEL SORTEO</label>
                            <input className="jd-input" type="date" value={p.fecha_sorteo || ''} aria-label={`Fecha del sorteo del premio especial ${i + 1}`}
                              onChange={e => setForm(f => ({ ...f, premios_extra: f.premios_extra.map((x, j) => j === i ? { ...x, fecha_sorteo: e.target.value } : x) }))} />
                          </div>
                          <div className="col-12">
                            <input className="jd-input" value={p.detalle} maxLength={200} placeholder="Detalle adicional (opcional)" aria-label={`Detalle del premio especial ${i + 1}`}
                              onChange={e => setForm(f => ({ ...f, premios_extra: f.premios_extra.map((x, j) => j === i ? { ...x, detalle: e.target.value } : x) }))} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {(form.premios_extra || []).length < 12 && (
                    <button type="button" className="btn-jordyn-outline" style={{ fontSize:'.75rem', marginTop:8 }}
                      onClick={() => setForm(f => ({ ...f, premios_extra: [...(f.premios_extra || []), { nombre: '', detalle: '', requisito: '', fecha_sorteo: '' }] }))}>
                      <i className="bi bi-plus me-1"></i>Agregar premio especial
                    </button>
                  )}
                  {(form.premios_extra || []).length > 0 && (
                    <div style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', marginTop:6 }}>
                      Cada premio especial juega una sola vez, ese día. Al día siguiente deja de mostrarse en la página y el bot deja de ofrecerlo.
                    </div>
                  )}
                </div>
              </div>

              {/* ══ VENTA EN LÍNEA: publicación y pago diferido ══ */}
              <div className="col-12">
                <div style={{ borderTop: '1px solid var(--jordyn-border)', paddingTop: '1.25rem' }}>
                  <label className="jd-label" style={{ fontSize: '.7rem' }}>
                    <i className="bi bi-globe2 me-1" style={{ color: 'var(--jordyn-primary)' }}></i>VENTA EN LÍNEA
                  </label>

                  <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer', padding:'10px 12px', borderRadius:10, border:'1.5px solid var(--jordyn-border)', background:'var(--jordyn-bg)' }}>
                    <input type="checkbox" checked={form.publicada !== false} onChange={e => setForm(p => ({ ...p, publicada: e.target.checked }))} style={{ width:18, height:18, marginTop:2, accentColor:'var(--jordyn-primary)' }} />
                    <span>
                      <span style={{ fontWeight:700, fontSize:'.86rem', color:'var(--jordyn-text)' }}>Publicar en la página del cliente</span>
                      <span style={{ display:'block', fontSize:'.72rem', color:'var(--jordyn-muted)', marginTop:2 }}>
                        Si la desmarcas, la rifa no sale en la página ni la ofrece el bot de WhatsApp. Los vendedores la siguen vendiendo igual.
                      </span>
                    </span>
                  </label>

                  <div style={{ padding:'10px 12px', borderRadius:10, marginTop:8, border:`1.5px solid ${Number(form.venta_minima) > 1 ? 'rgba(10,191,188,.5)' : 'var(--jordyn-border)'}`, background: Number(form.venta_minima) > 1 ? 'rgba(10,191,188,.05)' : 'transparent' }}>
                    <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                      <span style={{ fontWeight:700, fontSize:'.86rem', color:'var(--jordyn-text)' }}>Venta mínima</span>
                      <input className="jd-input" type="number" min={1} max={50} style={{ width:84 }} value={form.venta_minima}
                        onChange={e => setForm(p => ({ ...p, venta_minima: e.target.value }))} aria-label="Venta mínima: números por compra" />
                      <span style={{ fontSize:'.82rem' }}>{Number(form.venta_minima) === 1 ? 'número por compra' : 'números por compra'}</span>
                    </div>
                    <span style={{ display:'block', fontSize:'.72rem', color:'var(--jordyn-muted)', marginTop:4 }}>
                      {Number(form.venta_minima) > 1
                        ? `En la página y por el bot el cliente tiene que llevar al menos ${Number(form.venta_minima)} números en cada compra o apartado. No aplica a lo que venden los vendedores.`
                        : 'Con 1 se puede comprar de a un número. Sube el valor si esta rifa se vende por paquetes (por ejemplo, mínimo 3).'}
                    </span>
                  </div>
                  <label style={{ display:'flex', alignItems:'flex-start', gap:10, cursor:'pointer', padding:'10px 12px', borderRadius:10, marginTop:8, border:`1.5px solid ${form.pago_diferido ? 'rgba(124,58,237,.45)' : 'var(--jordyn-border)'}`, background: form.pago_diferido ? 'rgba(124,58,237,.05)' : 'var(--jordyn-bg)' }}>
                    <input type="checkbox" checked={!!form.pago_diferido} onChange={e => setForm(p => ({ ...p, pago_diferido: e.target.checked }))} style={{ width:18, height:18, marginTop:2, accentColor:'#7c3aed' }} />
                    <span>
                      <span style={{ fontWeight:700, fontSize:'.86rem', color:'var(--jordyn-text)' }}>Permitir apartar sin pagar</span>
                      <span style={{ display:'block', fontSize:'.72rem', color:'var(--jordyn-muted)', marginTop:2 }}>
                        El cliente aparta el número y paga después. El bot le recuerda por WhatsApp la víspera, el día del sorteo y antes de que venza el plazo.
                        Si no paga a tiempo, el número se libera solo. Los que quieran pueden seguir pagando de una vez.
                      </span>
                    </span>
                  </label>

                  {form.pago_diferido && (
                    <div className="row g-3" style={{ marginTop: 2 }}>
                      <div className="col-12 col-md-6">
                        <label className="jd-label">SE PUEDE PAGAR HASTA</label>
                        <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:'.82rem' }}>
                          <input className="jd-input" type="number" min={0} max={72} style={{ width:90 }} value={form.diferido_limite_horas}
                            onChange={e => setForm(p => ({ ...p, diferido_limite_horas: e.target.value }))} aria-label="Horas antes del sorteo" />
                          hora{Number(form.diferido_limite_horas) === 1 ? '' : 's'} antes del sorteo
                        </div>
                        <div style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', marginTop:4 }}>
                          {form.fecha_sorteo
                            ? (() => {
                                const d = new Date(`${form.fecha_sorteo}T${form.hora_sorteo || '20:00'}:00-04:00`);
                                if (isNaN(d.getTime())) return null;
                                const lim = new Date(d.getTime() - (Number(form.diferido_limite_horas) || 0) * 3600000);
                                return <>Límite de pago: <b>{lim.toLocaleString('es-CO', { weekday:'long', day:'numeric', month:'long', hour:'numeric', minute:'2-digit', hour12:true, timeZone:'America/Caracas' })}</b>{!form.hora_sorteo && ' (sin hora de sorteo se toma 8:00 p. m.)'}. Lo que no esté pagado a esa hora se libera.</>;
                              })()
                            : 'Pon la fecha del sorteo para calcular el límite de pago.'}
                        </div>
                      </div>
                      <div className="col-12 col-md-6">
                        <label className="jd-label">MÁXIMO SIN PAGAR POR PERSONA</label>
                        <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:'.82rem' }}>
                          <input className="jd-input" type="number" min={1} max={50} style={{ width:90 }} value={form.diferido_max_numeros}
                            onChange={e => setForm(p => ({ ...p, diferido_max_numeros: e.target.value }))} aria-label="Máximo de números sin pagar por persona" />
                          números
                        </div>
                        <div style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', marginTop:4 }}>
                          Evita que una sola persona bloquee muchos números sin pagar. Para llevar más tiene que pagar.
                        </div>
                      </div>
                      <div className="col-12">
                        <label className="jd-label">RECORDATORIOS DE PAGO DE ESTA RIFA (DÍA Y HORA)</label>
                        <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                          {(form.recordatorios_programados || []).map((v, i) => (
                            <div key={i} style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                              <i className="bi bi-bell-fill" style={{ color:'#7c3aed' }}></i>
                              <input className="jd-input" type="datetime-local" style={{ width:'auto', maxWidth:'100%' }} value={v}
                                onChange={e => setForm(p => ({ ...p, recordatorios_programados: p.recordatorios_programados.map((x, j) => j === i ? e.target.value : x) }))}
                                aria-label={`Recordatorio ${i + 1}: día y hora`} />
                              <button type="button" title="Quitar este recordatorio"
                                onClick={() => setForm(p => ({ ...p, recordatorios_programados: p.recordatorios_programados.filter((_, j) => j !== i) }))}
                                style={{ border:'1.5px solid rgba(230,57,70,.4)', background:'transparent', color:'var(--jordyn-red)', borderRadius:8, padding:'5px 10px', cursor:'pointer', fontSize:'.78rem' }}>
                                <i className="bi bi-trash3"></i>
                              </button>
                              {v && horaVEAIso(v) && new Date(horaVEAIso(v)) < new Date() && <span style={{ fontSize:'.68rem', color:'var(--jordyn-muted)' }}>ya pasó</span>}
                            </div>
                          ))}
                          {(form.recordatorios_programados || []).length < 12 && (
                            <button type="button"
                              onClick={() => setForm(p => ({ ...p, recordatorios_programados: [...(p.recordatorios_programados || []), p.fecha_sorteo ? `${p.fecha_sorteo}T09:00` : ''] }))}
                              style={{ alignSelf:'flex-start', border:'1.5px dashed rgba(124,58,237,.5)', background:'rgba(124,58,237,.05)', color:'#7c3aed', borderRadius:8, padding:'6px 12px', cursor:'pointer', fontSize:'.78rem', fontWeight:700 }}>
                              <i className="bi bi-plus-lg me-1"></i>Agregar día y hora
                            </button>
                          )}
                        </div>
                        <div style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', marginTop:6 }}>
                          {(form.recordatorios_programados || []).length
                            ? 'A esa hora (de Venezuela) el bot le escribe por WhatsApp a quienes tengan números de esta rifa apartados sin pagar, con el mensaje configurado en WhatsApp → Bot. En esta rifa no salen los recordatorios de la frecuencia general.'
                            : 'Sin fechas propias, esta rifa usa la frecuencia general configurada en WhatsApp → Bot → Recordatorios de pago.'}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* ══ IMÁGENES Y MENSAJE A LOS VENDEDORES ══ */}
              <div className="col-12" id="seccion-vendedores">
                <div style={{ borderTop: '1px solid var(--jordyn-border)', paddingTop: '1.25rem' }}>
                  <label className="jd-label" style={{ fontSize: '.7rem' }}>
                    <i className="bi bi-send-fill me-1" style={{ color: '#128c7e' }}></i>
                    IMÁGENES Y MENSAJE A LOS VENDEDORES
                  </label>
                  <ConfigVendedoresRifa
                    value={{ imagenes_ubicacion: form.imagenes_ubicacion, recordatorio_vendedores: form.recordatorio_vendedores }}
                    onChange={cambios => setForm(p => ({ ...p, ...cambios }))}
                    rifaId={editId}
                    fechaSorteo={form.fecha_sorteo}
                    onChoques={(n) => { choquesVendedores.current = n; }}
                    onSubiendo={(n) => { subiendoPublicidad.current += n; }}
                  />
                </div>
              </div>

              {/* ══ CATEGORÍA DE VENDEDORES ══ */}
              <div className="col-12">
                <div style={{ borderTop: '1px solid var(--jordyn-border)', paddingTop: '1.25rem' }}>
                  <label className="jd-label" style={{ fontSize: '.7rem' }}>
                    <i className="bi bi-people-fill me-1" style={{ color: '#7c3aed' }}></i>
                    CATEGORÍA DE VENDEDORES
                  </label>
                  <p style={{ fontSize: '.75rem', color: 'var(--jordyn-muted)', marginBottom: 12, lineHeight: 1.5 }}>
                    Selecciona la categoría. Sus vendedores y números fijos quedarán <strong>reservados automáticamente</strong>
                    {' '}y se crearán lotes en <strong>Caja</strong> con el monto pendiente por cada vendedor.
                  </p>
                  <SelectorCategoria
                    cifras={form.cifras}
                    precioRifa={form.precio}
                    categoriaId={form.categoria_seleccionada_id}
                    onCategoriaChange={catId => {
                      setForm(p => ({ ...p, categoria_seleccionada_id: catId }));
                      setVendedoresCat([]);
                      setSelectedVendorIds([]);
                    }}
                    vendedoresCargados={vendedoresCat}
                    onVendedoresCargados={vends => setVendedoresCat(vends)}
                    selectedVendedorIds={selectedVendorIds}
                    onSelectionChange={ids => setSelectedVendorIds(ids)}
                  />
                </div>
              </div>

              {/* ══ OFERTAS POR CANTIDAD ══ */}
              <div className="col-12">
                <div style={{ borderTop: '1px solid var(--jordyn-border)', paddingTop: '1.25rem' }}>
                  <label className="jd-label" style={{ fontSize: '.7rem' }}>
                    <i className="bi bi-tag-fill me-1" style={{ color: 'var(--jordyn-primary)' }}></i>
                    OFERTAS POR CANTIDAD (opcional)
                  </label>
                  <p style={{ fontSize: '.75rem', color: 'var(--jordyn-muted)', marginBottom: 10, lineHeight: 1.5 }}>
                    Define precios especiales cuando el cliente compra cierta cantidad de números.
                  </p>
                  <EditorOfertas
                    ofertas={form.ofertas}
                    onChange={nuevas => setForm(p => ({ ...p, ofertas: nuevas }))}
                    precioBase={form.precio}
                    moneda={form.moneda}
                  />
                </div>
              </div>

            </div>

            <div className="d-flex gap-2 mt-4">
              <button type="submit" className="btn-jordyn" disabled={saving}>
                {saving ? <><span className="jd-spinner" style={{ width: 16, height: 16, borderWidth: 2 }}></span> Guardando...</> : <><i className="bi bi-floppy-fill me-1"></i>{editId ? 'Actualizar' : 'Crear rifa'}</>}
              </button>
              <button type="button" className="btn-jordyn-outline" onClick={() => { setShowForm(false); setForm(emptyForm); setEditId(null); setVendedoresCat([]); setSelectedVendorIds([]); }}>Cancelar</button>
            </div>
          </form>
        </div>
      )}

      {/* ═══ LISTA DE RIFAS ═══ */}
      {loading ? (
        <div className="d-flex justify-content-center mt-5"><div className="jd-spinner" style={{ width: 40, height: 40 }}></div></div>
      ) : (
        <>
          <div className="row g-3 mb-4">
            {rifas.length === 0 && (
              <div className="col-12"><div className="jd-alert jd-alert-warning"><i className="bi bi-exclamation-triangle-fill"></i>No hay rifas creadas. ¡Crea la primera!</div></div>
            )}
            {rifas.length > 0 && rifasVista.length === 0 && (
              <div className="col-12">
                <div className="jd-card" style={{ textAlign:'center', padding:'2rem 1rem', color:'var(--jordyn-muted)' }}>
                  <div style={{ fontSize:'2rem' }}>🔎</div>
                  <div style={{ fontWeight:800, color:'var(--jordyn-text)', marginTop:4 }}>Ninguna rifa coincide</div>
                  <button type="button" onClick={() => { setBusqRifa(''); setFiltroRifas('todas'); }}
                    style={{ marginTop:8, border:'none', background:'none', color:'var(--jordyn-primary)', fontWeight:700, cursor:'pointer' }}>Ver todas las rifas</button>
                </div>
              </div>
            )}
            {rifasVista.map(r => <div key={r.id} className="col-12 col-md-6"><RifaCard r={r} /></div>)}
          </div>

          {rifasArchivadas.length > 0 && (
            <div>
              <button onClick={() => setShowArchivadas(!showArchivadas)}
                style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--jordyn-bg2)', border: '1px solid var(--jordyn-border)', borderRadius: 10, padding: '0.8rem 1.25rem', cursor: 'pointer', color: 'var(--jordyn-muted)', fontWeight: 700, fontSize: '0.85rem', marginBottom: showArchivadas ? '1rem' : 0 }}>
                <span><i className="bi bi-archive me-2"></i>RIFAS ARCHIVADAS ({rifasArchivadas.length})</span>
                <i className={`bi bi-chevron-${showArchivadas ? 'up' : 'down'}`}></i>
              </button>
              {showArchivadas && (
                <div className="row g-3 fade-in">
                  {rifasArchivadas.map(r => <div key={r.id} className="col-12 col-md-6"><RifaCard r={r} archivada /></div>)}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {modalNums && <ModalBoleteria rifa={modalNums} onClose={() => setModalNums(null)} />}
      {modalCompartir && <ModalCompartirVendedores rifa={modalCompartir} onClose={() => setModalCompartir(null)} />}
      {modalResultado && <ModalResultado rifa={modalResultado} onClose={() => setModalResultado(null)} />}
      {modalNotificar && <ModalResultado rifa={modalNotificar} modo="notificar" onClose={() => setModalNotificar(null)} />}

      {/* ═══ MODAL: GESTIÓN DE NÚMEROS EXTRAS DEL VENDEDOR ═══ */}
      {modalNumExtras && (
        <ModalNumerosExtrasVendedor
          rifa={modalNumExtras.rifa}
          vendedor={modalNumExtras.vendedor}
          onClose={() => setModalNumExtras(null)}
          onChanged={() => load()}
        />
      )}

      {/* ═══ MODAL CONFIRMACIÓN ELIMINAR RIFA CON VENTAS ═══ */}
      {confirmDelete && (
        <div style={{ position:'fixed',inset:0,zIndex:10500,background:'rgba(8,22,22,0.78)',backdropFilter:'blur(7px)',display:'flex',alignItems:'center',justifyContent:'center',padding:'1rem' }}>
          <div style={{ width:'100%',maxWidth:500,background:'#fff',borderRadius:18,overflow:'hidden',boxShadow:'0 32px 80px rgba(230,57,70,0.22)' }}>

            {/* Cabecera roja */}
            <div style={{ background:'linear-gradient(135deg,#b91c1c,#e63946)',padding:'1.1rem 1.5rem',display:'flex',justifyContent:'space-between',alignItems:'center' }}>
              <div style={{ color:'#fff' }}>
                <div style={{ fontWeight:800,fontSize:'1rem',display:'flex',alignItems:'center',gap:8 }}>
                  <i className="bi bi-exclamation-triangle-fill"></i> Eliminar rifa
                </div>
                <div style={{ fontSize:'0.75rem',opacity:0.88,marginTop:2 }}>{confirmDelete.rifa.nombre}</div>
              </div>
              <button onClick={() => setConfirmDelete(null)} style={{ background:'rgba(255,255,255,0.2)',border:'none',color:'#fff',borderRadius:8,padding:'6px 12px',cursor:'pointer',fontSize:'0.85rem' }}>
                <i className="bi bi-x-lg"></i>
              </button>
            </div>

            {/* Cuerpo */}
            <div style={{ padding:'1.25rem 1.5rem' }}>

              {/* Advertencia activa */}
              {confirmDelete.info?.activa && (
                <div style={{ background:'#fff8e1',border:'1.5px solid #f0a500',borderRadius:10,padding:'10px 14px',marginBottom:14,display:'flex',alignItems:'flex-start',gap:10 }}>
                  <i className="bi bi-broadcast" style={{ color:'#b07800',fontSize:'1.1rem',flexShrink:0,marginTop:1 }}></i>
                  <div style={{ fontSize:'0.82rem',color:'#7a5c00',lineHeight:1.6 }}>
                    <strong>¡Esta rifa está ACTIVA!</strong> Asegúrate de haber terminado el sorteo antes de eliminarla.
                  </div>
                </div>
              )}

              {/* Vendedores involucrados */}
              {confirmDelete.info?.vendedores?.length > 0 && (
                <div style={{ marginBottom:14 }}>
                  <div style={{ fontSize:'0.72rem',fontWeight:700,color:'#7c3aed',textTransform:'uppercase',letterSpacing:'0.5px',marginBottom:8,display:'flex',alignItems:'center',gap:6 }}>
                    <i className="bi bi-people-fill"></i>
                    {confirmDelete.info.vendedores.length} vendedor(es) en esta rifa
                  </div>
                  <div style={{ display:'flex',flexWrap:'wrap',gap:6 }}>
                    {confirmDelete.info.vendedores.map(v => (
                      <span key={v.id} style={{ background:'rgba(124,58,237,0.08)',border:'1px solid rgba(124,58,237,0.22)',borderRadius:20,padding:'4px 12px',fontSize:'0.72rem',color:'#7c3aed',fontWeight:700,display:'flex',alignItems:'center',gap:5 }}>
                        <span style={{ width:20,height:20,borderRadius:'50%',background:'rgba(124,58,237,0.15)',display:'inline-flex',alignItems:'center',justifyContent:'center',fontSize:'0.62rem',fontWeight:900 }}>
                          {v.nombre.charAt(0).toUpperCase()}
                        </span>
                        {v.nombre}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Advertencia ventas */}
              <div style={{ background:'#fff5f5',border:'1.5px solid rgba(230,57,70,0.35)',borderRadius:10,padding:'12px 14px',marginBottom:18 }}>
                <div style={{ display:'flex',alignItems:'flex-start',gap:10 }}>
                  <i className="bi bi-trash3-fill" style={{ color:'#e63946',fontSize:'1.1rem',flexShrink:0,marginTop:1 }}></i>
                  <div style={{ fontSize:'0.82rem',color:'#c0392b',lineHeight:1.6 }}>
                    Se eliminarán permanentemente <strong>{confirmDelete.info?.total_ventas} venta(s)</strong> registradas.
                    Esta acción <strong>no se puede deshacer</strong>.
                  </div>
                </div>
              </div>

              {/* Botones */}
              <div style={{ display:'flex',gap:10,justifyContent:'flex-end' }}>
                <button
                  onClick={() => setConfirmDelete(null)}
                  disabled={deletingRifa}
                  style={{ background:'transparent',border:'1.5px solid var(--jordyn-border)',color:'var(--jordyn-muted)',borderRadius:8,padding:'8px 18px',cursor:'pointer',fontWeight:600,fontSize:'0.82rem' }}>
                  Cancelar
                </button>
                <button
                  onClick={handleDeleteForce}
                  disabled={deletingRifa}
                  style={{ background:'linear-gradient(135deg,#b91c1c,#e63946)',border:'none',color:'#fff',borderRadius:8,padding:'8px 20px',cursor:deletingRifa?'wait':'pointer',fontWeight:700,fontSize:'0.82rem',display:'flex',alignItems:'center',gap:8,opacity:deletingRifa?0.7:1 }}>
                  {deletingRifa
                    ? <><span style={{ width:14,height:14,border:'2px solid rgba(255,255,255,0.4)',borderTopColor:'#fff',borderRadius:'50%',display:'inline-block',animation:'spin 0.7s linear infinite' }}></span> Eliminando...</>
                    : <><i className="bi bi-trash3-fill"></i> Sí, eliminar todo</>}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal programar desactivación */}
      {modalDesactivar && (
        <ModalProgramarDesactivacion
          rifa={modalDesactivar}
          onClose={() => setModalDesactivar(null)}
          onSaved={load}
        />
      )}
    </Layout>
  );
}

// Otro diseño para los vendedores de una ciudad (al imprimir se elige solo por la ciudad del vendedor)
function TicketsPorCiudad({ plantillas, lista, onChange }) {
  const ubicaciones = useUbicaciones();
  const cambiar = (i, k, v) => onChange(lista.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <div style={{ marginTop: 14, borderTop: '1px dashed rgba(10,191,188,.3)', paddingTop: 12 }}>
      <label className="jd-label" style={{ marginBottom: 2 }}>OTRO DISEÑO PARA UNA CIUDAD</label>
      <div style={{ fontSize: '.68rem', color: 'var(--jordyn-muted)', marginBottom: 8, lineHeight: 1.45 }}>
        Ej.: San Cristóbal con el ticket de 4 millones. Al imprimir los números de un vendedor de esa ciudad, sale ese diseño solo; los demás usan el de arriba. También se puede cambiar al momento de imprimir.
      </div>
      <datalist id="ciudades-ticket">{ubicaciones.map(u => <option key={u.ubicacion} value={u.ubicacion} />)}</datalist>
      {lista.map((x, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
          <input className="jd-input" list="ciudades-ticket" value={x.ubicacion} maxLength={80} placeholder="Ciudad (ej: San Cristóbal)"
            onChange={e => cambiar(i, 'ubicacion', e.target.value)} aria-label={`Ciudad del diseño ${i + 1}`} style={{ flex: '1 1 160px', padding: '7px 10px' }} />
          <select className="jd-select" value={x.template_id || ''} onChange={e => cambiar(i, 'template_id', Number(e.target.value) || '')}
            aria-label={`Diseño para ${x.ubicacion || 'esa ciudad'}`} style={{ flex: '1 1 180px' }}>
            <option value="">Elige el diseño…</option>
            {plantillas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
          <button type="button" onClick={() => onChange(lista.filter((_, j) => j !== i))} aria-label="Quitar este diseño"
            style={{ border: '1.5px solid rgba(230,57,70,.4)', background: 'transparent', color: 'var(--jordyn-red)', borderRadius: 8, padding: '5px 10px', cursor: 'pointer' }}>
            <i className="bi bi-trash3"></i>
          </button>
        </div>
      ))}
      {lista.length < 8 && (
        <button type="button" onClick={() => onChange([...lista, { ubicacion: '', template_id: '' }])}
          style={{ border: '1.5px dashed rgba(10,191,188,.5)', background: 'rgba(10,191,188,.05)', color: 'var(--jordyn-primary-d)', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontSize: '.76rem', fontWeight: 700 }}>
          <i className="bi bi-plus-lg me-1"></i>Agregar diseño por ciudad
        </button>
      )}
    </div>
  );
}

function MiniaturasPlantillas({ plantillas, seleccionadaId, onSelect }) {
  // Opción "Default automática" + plantillas reales
  const opciones = [
    { id: null, nombre: '⭐ Default (automática)', design: null, isAuto: true },
    ...plantillas.map(p => ({ ...p, isAuto: false })),
  ];

  // Rifa fake para que el preview tenga datos plausibles
  const rifaPreview = {
    premio: '500 Dólares',
    precio: 6000,
    loteria_ref: 'Triple Táchira A',
    hora_sorteo: '20:00',
    fecha_sorteo: new Date().toISOString().split('T')[0],
    premio_secundario: 2000000,
  };

  return (
    <div>
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
        gap: 12,
        marginTop: 8,
      }}>
        {opciones.map(p => {
          const isSelected = String(p.id) === String(seleccionadaId)
            || (p.isAuto && !seleccionadaId);

          return (
            <button
              key={p.id || 'auto'}
              type="button"
              onClick={() => onSelect(p.id)}
              style={{
                position: 'relative',
                background: isSelected ? '#e0f9f8' : '#fff',
                border: `2px solid ${isSelected ? 'var(--jordyn-primary, #0abfbc)' : 'var(--jordyn-border, #e0e0e0)'}`,
                borderRadius: 10,
                padding: 10,
                cursor: 'pointer',
                textAlign: 'center',
                fontFamily: 'inherit',
                transition: 'all .15s',
                boxShadow: isSelected
                  ? '0 4px 14px rgba(10,191,188,.25)'
                  : '0 1px 2px rgba(0,0,0,.04)',
              }}
            >
              {/* Badge "Default" en plantilla real */}
              {p.is_default && !p.isAuto && (
                <span style={{
                  position: 'absolute',
                  top: 6, right: 6,
                  background: 'var(--jordyn-gold, #f0a500)',
                  color: '#fff',
                  fontSize: 9,
                  padding: '2px 6px',
                  borderRadius: 3,
                  fontWeight: 800,
                  letterSpacing: .5,
                  zIndex: 2,
                }}>⭐ DEFAULT</span>
              )}

              {/* Check de seleccionada */}
              {isSelected && (
                <div style={{
                  position: 'absolute',
                  top: 6, left: 6,
                  width: 22, height: 22,
                  background: 'var(--jordyn-primary, #0abfbc)',
                  color: '#fff',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 13,
                  fontWeight: 900,
                  zIndex: 2,
                  boxShadow: '0 1px 3px rgba(0,0,0,.2)',
                }}>✓</div>
              )}

              {/* Miniatura */}
              <div style={{
                width: '100%',
                height: 110,
                background: '#fafafa',
                border: '1px solid #eee',
                borderRadius: 6,
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                marginBottom: 8,
              }}>
                {p.isAuto ? (
                  <div style={{
                    display: 'flex', flexDirection: 'column',
                    alignItems: 'center', gap: 4,
                    color: '#aaa',
                  }}>
                    <div style={{ fontSize: 36, lineHeight: 1 }}>⭐</div>
                    <div style={{ fontSize: 10, fontWeight: 600 }}>
                      Plantilla del sistema
                    </div>
                  </div>
                ) : p.design ? (
                  <div style={{
                    transform: 'scale(0.22)',
                    transformOrigin: 'center center',
                    pointerEvents: 'none',
                    width: 'auto',
                  }}>
                    <TicketEditable
                      r={rifaPreview}
                      numero="000"
                      design={{ ...DEFAULT_DESIGN, ...p.design }}
                      printMode={true}
                    />
                  </div>
                ) : (
                  <div style={{ color: '#aaa', fontSize: 12 }}>(sin preview)</div>
                )}
              </div>

              {/* Nombre */}
              <div style={{
                fontSize: 12,
                fontWeight: 700,
                color: isSelected ? '#089a98' : 'var(--jordyn-text, #333)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}>
                {p.nombre}
              </div>
            </button>
          );
        })}
      </div>

      {/* Ayuda */}
      <div style={{
        fontSize: '.7rem',
        color: 'var(--jordyn-muted, #888)',
        marginTop: 10,
        fontStyle: 'italic',
      }}>
        {seleccionadaId
          ? <>Esta rifa usará: <b style={{ color: 'var(--jordyn-text, #222)' }}>
              {plantillas.find(p => String(p.id) === String(seleccionadaId))?.nombre}
            </b></>
          : <>Sin elegir → al imprimir se usa la marcada como ⭐ default del sistema.</>
        }
      </div>
    </div>
  );
}