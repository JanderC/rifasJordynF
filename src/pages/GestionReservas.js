import React, { useState, useEffect, useCallback } from 'react';
import Layout from '../components/Layout';
import API from '../services/api';
import { toast } from 'react-toastify';
import RecordatoriosApartados from '../components/RecordatoriosApartados';
import { TicketPreview } from '../components/Ticket';
import TicketEditable from '../components/TicketEditable';
import {
  resolverPlantillaParaRifa,
  extraerDesign,
  generarImagenTicketTemplate,
} from '../utils/ticketImageHelper';
import { DEFAULT_DESIGN } from '../components/Ticket';
import { fmtFecha, fmtTimestamp } from '../utils/dates';
import { useAuth } from '../context/AuthContext';
import LecturaComprobante from '../components/LecturaComprobante';
import ArchivoComprobantes from '../components/ArchivoComprobantes';

const API_BASE = process.env.REACT_APP_API_URL || 'https://rifasjordynb-production.up.railway.app';

const COP = n =>
  new Intl.NumberFormat('es-CO',{style:'currency',currency:'COP',minimumFractionDigits:0}).format(n||0);

// Un monto en la moneda de su rifa (pesos o dólares)
const dinero = (n, moneda) => (moneda === 'USD'
  ? `$${new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 }).format(Number(n) || 0)} USD`
  : COP(n));
// Lo mismo en la otra moneda: pesos → dólares con la tasa de Zelle; dólares → pesos con el dólar oficial de Colombia
const tasaPara = (moneda, tasas) => (moneda === 'USD' && tasas?.COP_POR_USD_BS?.valor) || tasas?.COP_POR_USD?.valor || 0;
const equivalente = (n, moneda, copUsd) => (!(copUsd > 0) ? null
  : moneda === 'USD' ? `${COP(Math.round(n * copUsd))} COP` : `$${(n / copUsd).toFixed(2)} USD`);

const EST = {
  pendiente: { bg:'rgba(240,165,0,.10)',  color:'#b37700', border:'rgba(240,165,0,.30)',  label:'⏳ Pendiente', dot:'#f0a500' },
  aprobado:  { bg:'rgba(6,214,160,.10)',  color:'#059669', border:'rgba(6,214,160,.30)',  label:'✅ Aprobado',  dot:'#06d6a0' },
  rechazado: { bg:'rgba(230,57,70,.10)',  color:'#e63946', border:'rgba(230,57,70,.25)',  label:'❌ Rechazado', dot:'#e63946' },
  // Apartado sin pagar (rifas con pago diferido, o el bot esperando el comprobante)
  apartado:  { bg:'rgba(124,58,237,.09)', color:'#7c3aed', border:'rgba(124,58,237,.30)', label:'🔖 Sin pagar', dot:'#7c3aed' },
};

const fmtLimitePago = f => f ? new Date(f).toLocaleString('es-CO', {
  weekday:'short', day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', hour12:true, timeZone:'America/Caracas',
}) : null;

/* ─── WhatsApp icon ─── */
const WaIcon = ({ size=18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
);

/* ─── Estado del envío del ticket por WhatsApp (cola anti-bloqueo) ─── */
const ENVIO_ESTADOS = {
  en_cola:           { txt: 'Ticket en cola',            color: '#0b6e8e', bg: 'rgba(17,138,178,.10)' },
  enviando:          { txt: 'Enviando ticket…',          color: '#0b6e8e', bg: 'rgba(17,138,178,.10)' },
  esperando_cliente: { txt: 'Ticket: espera que escriba', color: '#a36d00', bg: 'rgba(240,165,0,.12)' },
  enviado:           { txt: 'Ticket enviado',            color: '#047857', bg: 'rgba(6,214,160,.12)' },
  error:             { txt: 'Ticket no enviado',         color: '#c62e3a', bg: 'rgba(230,57,70,.10)' },
};
function EnvioTicketChip({ r, onCambio }) {
  const e = ENVIO_ESTADOS[r.envio_estado];
  if (!e) return null;
  const titulo = r.envio_estado === 'en_cola' && r.envio_frio
    ? 'El cliente nunca ha escrito: sale con pausas de seguridad para no arriesgar el número (o al instante si escribe)'
    : r.envio_error || '';
  return (
    <span title={titulo} onClick={ev => ev.stopPropagation()}
      style={{ fontSize:'.65rem', fontWeight:700, background:e.bg, color:e.color, borderRadius:20, padding:'1px 8px', display:'inline-flex', alignItems:'center', gap:4 }}>
      <WaIcon size={10}/> {e.txt}
      {r.envio_estado === 'error' && (
        <button onClick={async ev => {
          ev.stopPropagation();
          try { await API.post(`/baileys/envios/${r.envio_id}/reintentar`); toast.info('Reintentando el envío del ticket'); onCambio?.(); }
          catch { toast.error('No se pudo reintentar'); }
        }} style={{ border:'none', background:'#c62e3a', color:'#fff', borderRadius:10, padding:'0 7px', fontSize:'.6rem', fontWeight:800, cursor:'pointer' }}>Reintentar</button>
      )}
    </span>
  );
}

/* ─── Construir mensaje WhatsApp — ahora acepta urlsTicket ─── */
function buildTicketMsg(r, nota, tasas = {}, urlsTicket = []) {
  const id     = r.id?.slice(0,8).toUpperCase() || '-------';
  const numeros= Array.isArray(r._numeros) ? r._numeros : [r.numero];
  const numStr = numeros.map(n => `*${n}*`).join(' · ');
  const total  = (r._total_real || r.precio) * numeros.length;

  const totalUSD = equivalente(total, r.moneda, tasaPara(r.moneda, tasas));

  // Si hay URLs de Cloudinary, las agrega al mensaje
  const lineasTicket = urlsTicket.length > 0
    ? `\n🔗 ${urlsTicket.length === 1 ? 'Tu ticket' : 'Tus tickets'}:\n` +
      urlsTicket.map((u, i) => `  🎟 #${numeros[i] ?? i+1}: ${u}`).join('\n') + '\n'
    : '';

  return (
    `*RIFAS JORDYN* — ✅ PAGO CONFIRMADO\n\n` +
    `Hola *${r.nombre_cliente}* 🎉 ¡Tu${numeros.length>1?'s números fueron aprobados':' número fue aprobado'}!\n\n` +
    `🎟 Número${numeros.length>1?'s':''}: ${numStr}\n` +
    `🏆 Premio: ${r.premio || ''}\n` +
    `🎪 Rifa: ${r.rifa_nombre}\n` +
    `📅 Sorteo: ${fmtFecha(r.fecha_sorteo)}\n` +
    `💰 Total: ${dinero(total, r.moneda)}${totalUSD ? ` · ${totalUSD}` : ''}\n` +
    `🔖 ID Reserva: #${id}\n` +
    lineasTicket +
    `\n` +
    (nota ? `📝 Nota: ${nota}\n\n` : '') +
    `🎊 _¡Estás participando! Guarda este mensaje como tu comprobante._\n` +
    `🌐 rifasjordyn.com`
  );
}

const abrirWA = (telefono, texto) => {
  const num = telefono?.replace(/\D/g,'') || '';
  const url = num
    ? `https://wa.me/${num}?text=${encodeURIComponent(texto)}`
    : `https://wa.me/?text=${encodeURIComponent(texto)}`;
  window.open(url, '_blank');
};

/* ════════════════════════════════════════════════════════════
   NUEVO — Sube dataURL a Cloudinary vía backend.
   Endpoint: POST /api/upload/ticket
   Devuelve la URL pública o null si falla silenciosamente.
════════════════════════════════════════════════════════════ */
async function subirTicketACloudinary(dataUrl, nombreArchivo) {
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const fd   = new FormData();
    fd.append('ticket', blob, nombreArchivo);

    const token = localStorage.getItem('jordyn_token');
    const res   = await fetch(`${API_BASE}/api/upload/ticket`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.url || null;
  } catch (e) {
    console.warn('[Cloudinary] No se pudo subir ticket:', e.message);
    return null;
  }
}

/* ════════════════════════════════════════════════════════════
   COMPROBANTE PAGINADO
════════════════════════════════════════════════════════════ */
function ComprobantePaginado({ reserva, hermanas = [] }) {
  const [pagina, setPagina] = React.useState(0);

  const lista = [reserva, ...hermanas]
    .filter(r => r.comprobante_base64)
    .map(r => ({
      id: r.id,
      numero: r.numero,
      metodo: r.metodo_pago || null,
      datos: r.comprobante_datos || null,   // leído con IA (compras por WhatsApp)
      // Nuevos: URL de Cloudinary. Antiguos: base64 (con o sin prefijo data:)
      src: /^(data:|https?:\/\/)/.test(r.comprobante_base64)
        ? r.comprobante_base64
        : `data:image/jpeg;base64,${r.comprobante_base64}`,
    }));

  if (lista.length === 0) return null;

  const total   = lista.length;
  const actual  = lista[pagina] || lista[0];
  const esUnico = total === 1;

  return (
    <div style={{ marginBottom: '1.25rem' }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8, gap:8, flexWrap:'wrap' }}>
        <div style={{ fontSize:'.7rem', fontWeight:700, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'1px', display:'flex', alignItems:'center', gap:6 }}>
          <i className="bi bi-paperclip" style={{ color:'var(--jordyn-primary)' }}></i>
          COMPROBANTE{!esUnico?'S':''} DE PAGO
        </div>
        {!esUnico && (
          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
            <button type="button" onClick={() => setPagina(p => Math.max(0, p-1))} disabled={pagina===0}
              style={{ background:pagina===0?'var(--jordyn-bg2)':'var(--jordyn-primary)', border:'none', color:pagina===0?'var(--jordyn-muted)':'#fff', borderRadius:7, width:28, height:28, cursor:pagina===0?'not-allowed':'pointer', fontFamily:'inherit', fontSize:'.85rem', display:'flex', alignItems:'center', justifyContent:'center', opacity:pagina===0?.45:1, transition:'all .12s' }}>
              <i className="bi bi-chevron-left"></i></button>
            <div style={{ display:'flex', gap:5, alignItems:'center' }}>
              {lista.map((_,i) => (
                <button key={i} type="button" onClick={() => setPagina(i)} title={`Comprobante ${i+1} — #${lista[i].numero}`}
                  style={{ width:pagina===i?22:8, height:8, borderRadius:4, border:'none', background:pagina===i?'var(--jordyn-primary)':'var(--jordyn-border)', cursor:'pointer', padding:0, transition:'all .2s' }} />
              ))}
            </div>
            <button type="button" onClick={() => setPagina(p => Math.min(total-1, p+1))} disabled={pagina===total-1}
              style={{ background:pagina===total-1?'var(--jordyn-bg2)':'var(--jordyn-primary)', border:'none', color:pagina===total-1?'var(--jordyn-muted)':'#fff', borderRadius:7, width:28, height:28, cursor:pagina===total-1?'not-allowed':'pointer', fontFamily:'inherit', fontSize:'.85rem', display:'flex', alignItems:'center', justifyContent:'center', opacity:pagina===total-1?.45:1, transition:'all .12s' }}>
              <i className="bi bi-chevron-right"></i></button>
          </div>
        )}
      </div>
      {!esUnico && (
        <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8, flexWrap:'wrap' }}>
          <span style={{ fontSize:'.65rem', fontWeight:700, color:'var(--jordyn-muted)' }}>{pagina+1} de {total}</span>
          <span style={{ background:'rgba(124,58,237,.1)', border:'1px solid rgba(124,58,237,.25)', color:'#7c3aed', borderRadius:20, padding:'2px 10px', fontSize:'.7rem', fontWeight:800, letterSpacing:1 }}>🎟 #{actual.numero}</span>
          {actual.metodo && <span style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', background:'var(--jordyn-bg2)', border:'1px solid var(--jordyn-border)', borderRadius:20, padding:'2px 8px' }}><i className="bi bi-credit-card me-1"></i>{actual.metodo}</span>}
        </div>
      )}
      {actual.datos?.monto_esperado && (
        <div style={{ display:'flex', flexWrap:'wrap', gap:6, alignItems:'center', marginBottom:8, fontSize:'.76rem', background:'rgba(37,211,102,.08)', border:'1px solid rgba(37,211,102,.25)', borderRadius:10, padding:'7px 10px' }}>
          <span style={{ fontWeight:700, color:'#128c7e' }}><i className="bi bi-cash-coin me-1"></i>Se le pidió pagar:</span>
          <span style={{ fontWeight:900, color:'var(--jordyn-text)' }}>{actual.datos.monto_esperado}</span>
          {actual.datos.metodo && <span style={{ color:'var(--jordyn-muted)' }}>por {actual.datos.metodo}</span>}
          <span style={{ color:'var(--jordyn-muted)' }}>· revisa que la captura coincida</span>
        </div>
      )}
      {/* Datos leídos con IA (se leen al abrir si no se habían leído) y aviso de referencia repetida */}
      <LecturaComprobante key={`lectura-${actual.id}`} tipo="reserva" id={actual.id} datos={actual.datos} />
      {actual.datos?.referencia_cliente && (
        <div style={{ fontSize:'.74rem', marginBottom:8, color:'var(--jordyn-text)' }}>
          <i className="bi bi-hash me-1" style={{ color:'var(--jordyn-primary)' }}></i>
          Referencia que escribió el cliente: <b style={{ letterSpacing:1 }}>…{actual.datos.referencia_cliente}</b>
        </div>
      )}
      <ComprobanteVisor key={`visor-${pagina}`} src={actual.src} />
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   VISOR DE COMPROBANTE — zoom, pan y pantalla completa
════════════════════════════════════════════════════════════ */
function ComprobanteVisor({ src, label = null }) {
  const [zoom, setZoom]             = React.useState(1);
  const [pan, setPan]               = React.useState({ x:0, y:0 });
  const [dragging, setDragging]     = React.useState(false);
  const [dragStart, setDragStart]   = React.useState({ x:0, y:0 });
  const [fullscreen, setFullscreen] = React.useState(false);
  const containerRef = React.useRef(null);
  const MIN_ZOOM=1, MAX_ZOOM=5, STEP=0.4;

  const clampPan = (px,py,z) => z<=1 ? {x:0,y:0} : {x:px,y:py};
  const changeZoom = delta => setZoom(prev => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +(prev+delta).toFixed(2)));
    if (next===1) setPan({x:0,y:0}); else setPan(p => clampPan(p.x,p.y,next));
    return next;
  });
  const resetView = () => { setZoom(1); setPan({x:0,y:0}); };

  const onMouseDown = e => { if(zoom<=1) return; e.preventDefault(); setDragging(true); setDragStart({x:e.clientX-pan.x,y:e.clientY-pan.y}); };
  const onMouseMove = e => { if(!dragging) return; setPan({x:e.clientX-dragStart.x,y:e.clientY-dragStart.y}); };
  const onMouseUp   = () => setDragging(false);

  const touchRef = React.useRef(null);
  const onTouchStart = e => { if(zoom<=1||e.touches.length!==1) return; touchRef.current={x:e.touches[0].clientX-pan.x,y:e.touches[0].clientY-pan.y}; };
  const onTouchMove  = e => { if(!touchRef.current||e.touches.length!==1) return; e.preventDefault(); setPan({x:e.touches[0].clientX-touchRef.current.x,y:e.touches[0].clientY-touchRef.current.y}); };
  const onTouchEnd   = () => { touchRef.current=null; };
  const onWheel      = e => { e.preventDefault(); changeZoom(e.deltaY<0?STEP:-STEP); };

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.addEventListener('wheel', onWheel, { passive:false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const pct = Math.round(zoom*100);
  const toolbarBtn = (onClick, icon, title, active=false, danger=false) => (
    <button type="button" onClick={onClick} title={title} style={{ background:active?'var(--jordyn-primary)':danger?'rgba(230,57,70,.12)':'rgba(255,255,255,.12)', border:`1px solid ${active?'var(--jordyn-primary)':danger?'rgba(230,57,70,.4)':'rgba(255,255,255,.2)'}`, color:active?'#fff':danger?'#e63946':'#fff', borderRadius:7, padding:'5px 10px', cursor:'pointer', fontSize:'.8rem', fontWeight:700, display:'flex', alignItems:'center', gap:4, transition:'all .12s', fontFamily:'inherit' }}>
      <i className={`bi ${icon}`}></i>
      {title && <span style={{ fontSize:'.7rem' }}>{title}</span>}
    </button>
  );

  return (
    <div style={{ marginBottom:0 }}>
      {!label && <div style={{ fontSize:'.65rem', color:'var(--jordyn-muted)', fontWeight:500, fontStyle:'italic', marginBottom:6, textAlign:'right' }}>Scroll o botones para hacer zoom · Arrastra para mover</div>}
      <div ref={containerRef}
        style={{ position:'relative', border:'2px solid var(--jordyn-border)', borderRadius:10, overflow:'hidden', background:'#111', display:'flex', alignItems:'center', justifyContent:'center', minHeight:fullscreen?'60vh':200, maxHeight:fullscreen?'80vh':320, cursor:zoom>1?(dragging?'grabbing':'grab'):'default' }}
        onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseUp}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        <img src={src} alt="Comprobante" draggable={false}
          style={{ transform:`translate(${pan.x}px,${pan.y}px) scale(${zoom})`, transformOrigin:'center center', transition:dragging?'none':'transform .15s ease', cursor:zoom>1?(dragging?'grabbing':'grab'):'zoom-in', userSelect:'none', display:'block', maxWidth:'100%', maxHeight:fullscreen?'80vh':320, objectFit:'contain' }} />
        <div style={{ position:'absolute', top:8, right:8, display:'flex', gap:5, alignItems:'center', background:'rgba(0,0,0,.55)', backdropFilter:'blur(6px)', borderRadius:10, padding:'5px 8px', zIndex:10 }}>
          {toolbarBtn(()=>changeZoom(-STEP),'bi-zoom-out','')}
          <span style={{ color:'#fff', fontSize:'.72rem', fontWeight:800, minWidth:38, textAlign:'center', letterSpacing:.5 }}>{pct}%</span>
          {toolbarBtn(()=>changeZoom(STEP),'bi-zoom-in','')}
          {toolbarBtn(resetView,'bi-arrow-counterclockwise','Reset',false,zoom>1)}
          {toolbarBtn(()=>setFullscreen(f=>!f),fullscreen?'bi-fullscreen-exit':'bi-fullscreen','',fullscreen)}
          <a href={src} download="comprobante.jpg" title="Descargar comprobante"
            style={{ background:'rgba(255,255,255,.12)', border:'1px solid rgba(255,255,255,.2)', color:'#fff', borderRadius:7, padding:'5px 10px', fontSize:'.8rem', display:'flex', alignItems:'center', gap:4, textDecoration:'none', transition:'all .12s' }}>
            <i className="bi bi-download"></i>
          </a>
        </div>
        {zoom>1 && <div style={{ position:'absolute', bottom:8, left:8, background:'rgba(0,0,0,.6)', color:'#fff', borderRadius:6, padding:'3px 8px', fontSize:'.65rem', fontWeight:700, letterSpacing:.5, pointerEvents:'none' }}>🔍 {pct}% — arrastra para mover</div>}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   NUEVO — Panel de URLs de ticket generadas (Cloudinary)
   Muestra cada URL con botón "Copiar URL" y "Ver en navegador"
════════════════════════════════════════════════════════════ */
function PanelUrlsTicket({ urls = [] }) {
  const [copiado, setCopiado] = React.useState(null);
  if (urls.length === 0) return null;

  const copiar = async (url, i) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiado(i);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      toast.error('No se pudo copiar al portapapeles');
    }
  };

  return (
    <div style={{ marginBottom:'1.25rem', background:'rgba(10,191,188,.05)', border:'1.5px solid rgba(10,191,188,.25)', borderRadius:12, padding:'12px 14px' }}>
      <div style={{ fontSize:'.68rem', fontWeight:700, color:'var(--jordyn-primary)', textTransform:'uppercase', letterSpacing:'1px', marginBottom:10, display:'flex', alignItems:'center', gap:6 }}>
        <i className="bi bi-link-45deg"></i>
        URL{urls.length>1?'S':''} DEL TICKET
        <span style={{ background:'rgba(10,191,188,.15)', borderRadius:20, padding:'1px 8px', fontSize:'.6rem', fontWeight:800 }}>{urls.length}</span>
      </div>
      <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
        {urls.map((url, i) => (
          <div key={i} style={{ background:'var(--jordyn-bg,#fff)', border:'1px solid var(--jordyn-border)', borderRadius:8, padding:'8px 10px', display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            {/* URL truncada */}
            <div style={{ flex:1, fontSize:'.72rem', color:'var(--jordyn-muted)', fontFamily:'monospace', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', minWidth:0 }}>
              {url}
            </div>
            {/* Botón copiar */}
            <button onClick={() => copiar(url, i)} title="Copiar URL"
              style={{ background:copiado===i?'rgba(6,214,160,.15)':'var(--jordyn-bg2)', border:`1px solid ${copiado===i?'rgba(6,214,160,.4)':'var(--jordyn-border)'}`, color:copiado===i?'#059669':'var(--jordyn-text)', borderRadius:6, padding:'5px 10px', cursor:'pointer', fontSize:'.75rem', fontWeight:700, display:'flex', alignItems:'center', gap:4, flexShrink:0, transition:'all .15s', fontFamily:'inherit' }}>
              <i className={`bi ${copiado===i?'bi-check-lg':'bi-clipboard'}`}></i>
              {copiado===i?'Copiado':'Copiar URL'}
            </button>
            {/* Botón ver en navegador */}
            <a href={url} target="_blank" rel="noreferrer" title="Ver en navegador"
              style={{ background:'rgba(10,191,188,.1)', border:'1px solid rgba(10,191,188,.3)', color:'var(--jordyn-primary)', borderRadius:6, padding:'5px 10px', fontSize:'.75rem', fontWeight:700, display:'flex', alignItems:'center', gap:4, textDecoration:'none', flexShrink:0, transition:'all .15s' }}>
              <i className="bi bi-box-arrow-up-right"></i> Ver
            </a>
          </div>
        ))}
      </div>
      <div style={{ fontSize:'.62rem', color:'var(--jordyn-muted)', marginTop:8, fontStyle:'italic' }}>
        💡 Estas URLs se abren en cualquier navegador y puedes compartirlas directamente.
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   MODAL DETALLE DE RESERVA
════════════════════════════════════════════════════════════ */
function ModalReserva({ reserva: inicial, hermanas = [], onClose, onAccion, saving, tasas }) {
  const [reserva,         setReserva]        = useState(inicial);
  const [nota,            setNota]           = useState(inicial.nota_admin || '');
  const [generandoWA,     setGenerandoWA]    = useState(false);
  const [mostrandoPreview,setMostrandoPreview] = useState(false);
  const [previewIndex,    setPreviewIndex]   = useState(0);
  const [plantilla,       setPlantilla]      = useState(null);
  const [rifaCompleta,    setRifaCompleta]   = useState(null);
  const [cargandoTpl,     setCargandoTpl]    = useState(false);

  // ── NUEVO ──
  const [urlsTicket,       setUrlsTicket]       = useState([]);
  const [subiendoTicket,   setSubiendoTicket]   = useState(false);
  const [enviandoBaileys,  setEnviandoBaileys]  = useState(false);
  const [baileysStatus,    setBaileysStatus]    = useState(null); // 'ok' | 'error' | null

  const est       = EST[reserva.estado] || EST.pendiente;
  const pendiente = reserva.estado === 'pendiente';
  const todosNumeros = [reserva, ...hermanas].map(r => r.numero);
  const cliente      = { nombre: reserva.nombre_cliente, telefono: reserva.telefono };   // va en la colilla del ticket
  const totalPrecio  = reserva.precio * todosNumeros.length;
  const copUsd   = tasaPara(reserva.moneda, tasas);
  const totalUSD = equivalente(totalPrecio, reserva.moneda, copUsd);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setCargandoTpl(true);
      try {
        const [rifaR] = await Promise.all([
          API.get(`/rifas/${reserva.rifa_id}`).catch(() => ({ data:null })),
        ]);
        if (cancelado) return;
        const rifaData = rifaR.data || { id:reserva.rifa_id, nombre:reserva.rifa_nombre, premio:reserva.premio, precio:reserva.precio, moneda: reserva.moneda, fecha_sorteo:reserva.fecha_sorteo };
        setRifaCompleta(rifaData);
        const tpl = await resolverPlantillaParaRifa(rifaData);
        if (!cancelado) setPlantilla(tpl);
      } catch (e) { console.warn('No se pudo cargar plantilla/rifa:', e); }
      finally { if (!cancelado) setCargandoTpl(false); }
    })();
    return () => { cancelado = true; };
  }, [reserva.rifa_id, reserva.rifa_nombre, reserva.premio, reserva.precio, reserva.fecha_sorteo]);

  const designPreview = React.useMemo(() => {
    const extraido = extraerDesign(plantilla);
    return extraido ? { ...DEFAULT_DESIGN, ...extraido } : { ...DEFAULT_DESIGN };
  }, [plantilla]);

  useEffect(() => {
    const fn = e => {
      if (e.key === 'Escape') { if (mostrandoPreview) setMostrandoPreview(false); else onClose(); }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  }, [onClose, mostrandoPreview]);

  const handleAprobarPrevio = () => { setPreviewIndex(0); setMostrandoPreview(true); };

  const handleAccion = async (estado) => {
    const hermanasPendientes = hermanas.filter(h => h.estado === 'pendiente');
    const todasPendientes    = [reserva, ...hermanasPendientes].filter(r => r.estado === 'pendiente');

    // ── Si es rechazo, flujo normal ──────────────────────────────
    if (estado !== 'aprobado') {
      let ok;
      if (todasPendientes.length > 1)
        ok = await onAccion(todasPendientes.map(r => r.id), estado, nota, true);
      else
        ok = await onAccion(reserva.id, estado, nota, false);
      if (ok) { setReserva(p => ({ ...p, estado, nota_admin: nota })); setMostrandoPreview(false); }
      return;
    }

    // ── APROBADO: intentar Baileys primero ───────────────────────
    setEnviandoBaileys(true);
    setBaileysStatus(null);
    try {
      // 1. Generar imágenes de tickets
      const rifaPara = rifaCompleta || {
        id: reserva.rifa_id, nombre: reserva.rifa_nombre, premio: reserva.premio,
        precio: reserva.precio, moneda: reserva.moneda, fecha_sorteo: reserva.fecha_sorteo,
        loteria_ref: reserva.loteria_ref, hora_sorteo: reserva.hora_sorteo,
      };
      const ticketsBase64 = [];
      const urlsCloud     = [];
      const ticketsPorNumero = [];   // [{ numero, url }] — cada foto con su número

      for (const num of todosNumeros) {
        const imgDataUrl = await generarImagenTicketTemplate({ rifa: rifaPara, numero: num, plantilla, cliente });
        if (imgDataUrl) {
          ticketsBase64.push(imgDataUrl);
          const urlPublica = await subirTicketACloudinary(imgDataUrl, `ticket-${reserva.id?.slice(0,8)}-${num}.png`);
          if (urlPublica) { urlsCloud.push(urlPublica); ticketsPorNumero.push({ numero: num, url: urlPublica }); }
        }
      }

      if (urlsCloud.length > 0) setUrlsTicket(urlsCloud);

      // 2. Construir mensaje de confirmación
      const msg = buildTicketMsg({ ...reserva, _numeros: todosNumeros }, nota, tasas, urlsCloud);

      // 3. Llamar al endpoint de Baileys que aprueba en BD y envía WA
      const token = localStorage.getItem('jordyn_token');
      const resp  = await fetch(`${API_BASE}/api/baileys/reservas/${reserva.id}/confirmar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ nota, ticketUrls: urlsCloud, tickets: ticketsPorNumero, mensajeTexto: msg }),
      });
      const data = await resp.json();

      if (resp.ok && data.ok) {
        setBaileysStatus('ok');
        setReserva(p => ({ ...p, estado: 'aprobado', nota_admin: nota, envio_estado: data.envio?.estado, envio_frio: data.envio?.frio }));
        setMostrandoPreview(false);
        if (data.waEncolado) {
          // El ticket sale solo desde la cola anti-bloqueo (no hay que esperar aquí)
          toast.success(data.envio?.frio
            ? '✅ Aprobada. El cliente nunca ha escrito: su ticket sale por WhatsApp con pausas de seguridad (o al instante si escribe).'
            : '✅ Aprobada. El ticket sale por WhatsApp en unos segundos 🎉', { autoClose: 6000 });
        } else if (data.sinTelefono) {
          toast.success('✅ Aprobada — cliente sin teléfono registrado');
        } else if (data.waError) {
          // Aprobada en BD pero WA (Baileys) falló → fallback automático a WA Web
          setBaileysStatus('error');
          toast.warn(`✅ Aprobada. Baileys no disponible — abriendo WhatsApp Web para envío manual...`, { autoClose: 4000 });
          if (reserva.telefono) {
            // Construir el mensaje con las URLs de ticket si las hay
            const msgFallback = buildTicketMsg({ ...reserva, _numeros: todosNumeros }, nota, tasas, urlsCloud);
            // Pequeño delay para que el toast sea visible antes de abrir la ventana
            setTimeout(() => abrirWA(reserva.telefono, msgFallback), 1200);
          }
        }
        // Refrescar lista padre
        await onAccion(reserva.id, 'aprobado', nota, false, true /* skipBD */);
      } else {
        throw new Error(data.error || 'Error desconocido en el servidor');
      }

    } catch (baileysErr) {
      console.error('[GestionReservas] Error al confirmar:', baileysErr.message);
      setBaileysStatus('error');
      // Si Baileys no está disponible (QR caído, cuenta suspendida, error de red),
      // hacer fallback automático a WhatsApp Web desde el dispositivo del admin.
      // Así el mensaje sale desde el número personal del admin (tablet/teléfono),
      // no desde el bot, y no arriesga la cuenta de Baileys.
      if (reserva.telefono) {
        toast.warn('⚠️ Baileys no disponible — abriendo WhatsApp Web para envío manual desde tu dispositivo...', { autoClose: 5000 });
        const msgFallback = buildTicketMsg({ ...reserva, _numeros: todosNumeros }, nota, tasas, urlsTicket);
        setTimeout(() => abrirWA(reserva.telefono, msgFallback), 1500);
      } else {
        toast.error(`Error al confirmar con Baileys: ${baileysErr.message}. El cliente no tiene teléfono registrado.`);
      }
    } finally {
      setEnviandoBaileys(false);
    }
  };

  /* ── NUEVO: Generar imágenes y subirlas a Cloudinary sin enviar WA ── */
  const generarYSubirTickets = async () => {
    const rifaPara = rifaCompleta || {
      id:reserva.rifa_id, nombre:reserva.rifa_nombre, premio:reserva.premio,
      precio:reserva.precio, moneda: reserva.moneda, fecha_sorteo:reserva.fecha_sorteo,
      loteria_ref:reserva.loteria_ref, hora_sorteo:reserva.hora_sorteo,
    };
    setSubiendoTicket(true);
    const urls = [];
    for (let i = 0; i < todosNumeros.length; i++) {
      const num = todosNumeros[i];
      const imgDataUrl = await generarImagenTicketTemplate({ rifa:rifaPara, numero:num, plantilla, cliente });
      if (imgDataUrl) {
        const urlPublica = await subirTicketACloudinary(imgDataUrl, `ticket-${reserva.id?.slice(0,8)}-${num}.png`);
        if (urlPublica) urls.push(urlPublica);
      }
    }
    setSubiendoTicket(false);
    setUrlsTicket(urls);
    if (urls.length > 0) {
      toast.success(`🔗 ${urls.length} URL${urls.length>1?'s':''} de ticket lista${urls.length>1?'s':''}`);
    } else {
      toast.error('No se pudo generar la URL. Revisa las variables de Cloudinary.');
    }
  };

  /* ── Enviar WA con imagen del ticket (incluye URLs en el mensaje) ── */
  const enviarWAConTicket = async () => {
    if (!reserva.telefono) {
      abrirWA('', buildTicketMsg({ ...reserva, _numeros:todosNumeros }, nota, tasas));
      return;
    }
    setGenerandoWA(true);
    try {
      const rifaPara = rifaCompleta || {
        id:reserva.rifa_id, nombre:reserva.rifa_nombre, premio:reserva.premio,
        precio:reserva.precio, moneda: reserva.moneda, fecha_sorteo:reserva.fecha_sorteo,
        loteria_ref:reserva.loteria_ref, hora_sorteo:reserva.hora_sorteo,
      };
      const archivos  = [];
      const dataUrls  = [];
      const urlsCloud = [];

      for (let i = 0; i < todosNumeros.length; i++) {
        const num        = todosNumeros[i];
        const imgDataUrl = await generarImagenTicketTemplate({ rifa:rifaPara, numero:num, plantilla, cliente });
        if (imgDataUrl) {
          dataUrls.push({ num, url:imgDataUrl });
          try {
            const blob = await (await fetch(imgDataUrl)).blob();
            archivos.push(new File([blob], `ticket-${reserva.id?.slice(0,8)}-${num}.png`, { type:'image/png' }));
          } catch(e) { console.warn('No se pudo convertir imagen a File:', e); }
          const urlPublica = await subirTicketACloudinary(imgDataUrl, `ticket-${reserva.id?.slice(0,8)}-${num}.png`);
          if (urlPublica) urlsCloud.push(urlPublica);
        }
      }

      if (urlsCloud.length > 0) setUrlsTicket(urlsCloud);

      const msg = buildTicketMsg({ ...reserva, _numeros:todosNumeros }, nota, tasas, urlsCloud);

      const puedeCompartirFiles =
        typeof navigator !== 'undefined' &&
        navigator.canShare && archivos.length > 0 && navigator.canShare({ files:archivos });

      if (puedeCompartirFiles) {
        try {
          await navigator.share({ files:archivos, text:msg, title:`Ticket Rifas Jordyn #${reserva.id?.slice(0,8).toUpperCase()}` });
          toast.success('✅ Compartido. El cliente recibirá imagen + texto juntos.');
          return;
        } catch(e) { if (e.name !== 'AbortError') console.warn('share falló, usando fallback:', e); }
      }

      for (let i = 0; i < dataUrls.length; i++) {
        const { num, url } = dataUrls[i];
        const a = document.createElement('a');
        a.href = url; a.download = `ticket-${reserva.id?.slice(0,8)}-${num}.png`; a.click();
        if (i < dataUrls.length-1) await new Promise(r => setTimeout(r, 300));
      }
      if (dataUrls.length > 0) {
        toast.info(`📸 ${dataUrls.length} ticket${dataUrls.length>1?'s':''} descargado${dataUrls.length>1?'s':''} — adjúnta${dataUrls.length>1?'los':'lo'} en WhatsApp`, { autoClose:6000 });
      }
      abrirWA(reserva.telefono, msg);
    } catch(e) {
      console.error('Error enviando WA con ticket:', e);
      abrirWA(reserva.telefono, buildTicketMsg({ ...reserva, _numeros:todosNumeros }, nota, tasas));
    } finally { setGenerandoWA(false); }
  };

  const copiarTexto = async () => {
    await navigator.clipboard.writeText(buildTicketMsg({ ...reserva, _numeros:todosNumeros }, nota, tasas, urlsTicket));
    toast.success('Texto del ticket copiado 📋');
  };

  return (
    <div onClick={e => e.target===e.currentTarget && onClose()}
      style={{ position:'fixed', inset:0, zIndex:9999, background:'rgba(10,30,30,.55)', backdropFilter:'blur(5px)', display:'flex', alignItems:'center', justifyContent:'center', padding:'1rem' }}>
      <div style={{ position:'relative', width:'100%', maxWidth:640, maxHeight:'92vh', background:'var(--jordyn-bg,#fff)', borderRadius:16, overflow:'hidden', display:'flex', flexDirection:'column', boxShadow:'0 24px 64px rgba(10,191,188,.20)' }}>

        {/* Header */}
        <div style={{ background:'linear-gradient(135deg,var(--jordyn-primary),var(--jordyn-primary-d))', padding:'1.1rem 1.5rem', display:'flex', alignItems:'center', justifyContent:'space-between', flexShrink:0 }}>
          <div>
            <div style={{ color:'#fff', fontWeight:800, fontSize:'1rem' }}>
              Reserva #{reserva.id?.slice(0,8).toUpperCase()}
              {todosNumeros.length>1 && <span style={{ marginLeft:8, background:'rgba(255,255,255,.25)', borderRadius:20, padding:'2px 10px', fontSize:'.72rem' }}>{todosNumeros.length} números</span>}
            </div>
            <div style={{ color:'rgba(255,255,255,.75)', fontSize:'.7rem', marginTop:2 }}>{fmtTimestamp(reserva.created_at)}</div>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <span style={{ background:'rgba(255,255,255,.2)', color:'#fff', border:'1px solid rgba(255,255,255,.35)', borderRadius:20, padding:'3px 12px', fontSize:'.72rem', fontWeight:700 }}>
              {EST[reserva.estado]?.label || est.label}
            </span>
            <button onClick={onClose} style={{ background:'rgba(255,255,255,.2)', border:'none', color:'#fff', borderRadius:8, padding:'6px 11px', cursor:'pointer', fontSize:'1rem' }}>
              <i className="bi bi-x-lg"></i>
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex:1, overflowY:'auto', padding:'1.25rem 1.5rem' }}>

          {/* Números */}
          <div style={{ display:'flex', flexWrap:'wrap', gap:8, marginBottom:'1rem' }}>
            {todosNumeros.map((n,i) => (
              <div key={`${n}-${i}`} style={{ background:'linear-gradient(135deg,rgba(10,191,188,.08),rgba(10,191,188,.04))', border:'2px solid rgba(10,191,188,.25)', borderRadius:10, padding:'8px 16px', display:'flex', flexDirection:'column', alignItems:'center' }}>
                <div style={{ fontSize:'.55rem', fontWeight:700, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'1px', marginBottom:2 }}>Nº</div>
                <div style={{ fontSize:'2rem', fontWeight:900, color:'var(--jordyn-primary)', letterSpacing:'4px', lineHeight:1 }}>{n}</div>
              </div>
            ))}
          </div>

          {/* Datos del cliente */}
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:'1.25rem' }}>
            {[
              { l:'Cliente',     v:reserva.nombre_cliente, bold:true },
              { l:'Teléfono',    v:reserva.telefono||'—' },
              { l:'Rifa',        v:reserva.rifa_nombre },
              { l:'Valor c/u',   v:dinero(reserva.precio, reserva.moneda), color:'#059669' },
              { l:'Método pago', v:reserva.metodo_pago||'—' },
              { l:'Total',       v:dinero(totalPrecio, reserva.moneda), color:'var(--jordyn-primary)', bold:true },
              { l:'Premio',      v:reserva.premio||'—' },
              { l:'Sorteo',      v:fmtFecha(reserva.fecha_sorteo) },
            ].map(({ l,v,bold,color }) => (
              <div key={l} style={{ background:'var(--jordyn-bg2)', borderRadius:8, padding:'8px 12px', border:'1px solid var(--jordyn-border)' }}>
                <div style={{ fontSize:'.6rem', fontWeight:700, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'.5px', marginBottom:2 }}>{l}</div>
                <div style={{ fontSize:'.85rem', fontWeight:bold?700:500, color:color||'var(--jordyn-text)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{v}</div>
              </div>
            ))}
          </div>

          {/* USD */}
          {totalUSD && (
            <div style={{ background:'rgba(10,191,188,.06)', border:'1px solid rgba(10,191,188,.2)', borderRadius:10, padding:'8px 14px', marginBottom:'1rem', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <div style={{ fontSize:'.72rem', color:'var(--jordyn-muted)', fontWeight:600 }}>Equivalente en {reserva.moneda === 'USD' ? 'pesos' : 'USD'} <span style={{ fontSize:'.6rem' }}>(tasa: {copUsd.toLocaleString()} COP)</span></div>
              <div style={{ fontWeight:800, color:'var(--jordyn-primary)', fontSize:'.95rem' }}>{totalUSD}</div>
            </div>
          )}

          {/* Preview del ticket */}
          <div style={{ marginBottom:'1.25rem' }}>
            <div style={{ fontSize:'.68rem', fontWeight:700, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'1px', marginBottom:10, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <span><i className="bi bi-ticket-perforated-fill me-1" style={{ color:'var(--jordyn-primary)' }}></i>Vista previa del ticket</span>
              {plantilla && (
                <span style={{ background:'rgba(10,191,188,.1)', color:'var(--jordyn-primary)', border:'1px solid rgba(10,191,188,.25)', borderRadius:4, padding:'1px 8px', fontSize:'.6rem', fontWeight:700, textTransform:'none', letterSpacing:0 }}>
                  📄 {plantilla.nombre}
                </span>
              )}
            </div>
            <div style={{ display:'flex', justifyContent:'center', background:'#fafafa', borderRadius:8, padding:10, border:'1px dashed #d0d0d0', overflow:'hidden' }}>
              {cargandoTpl ? (
                <div style={{ padding:30, color:'#999', fontSize:13 }}>⏳ Cargando plantilla…</div>
              ) : (() => {
                const SCALE=0.55, W=designPreview.ticketWidth||680, H=designPreview.ticketHeight||280;
                return (
                  <div style={{ width:W*SCALE, height:H*SCALE, flexShrink:0, position:'relative', overflow:'visible' }}>
                    <div style={{ position:'absolute', top:0, left:0, transformOrigin:'top left', transform:`scale(${SCALE})` }}>
                      <TicketEditable r={rifaCompleta||reserva} numero={todosNumeros[0]} design={{ ...designPreview, numBoleto:todosNumeros[0] }} printMode={true} cliente={cliente} />
                    </div>
                  </div>
                );
              })()}
            </div>
            {todosNumeros.length>1 && (
              <div style={{ fontSize:'.7rem', color:'var(--jordyn-muted)', textAlign:'center', marginTop:6, fontStyle:'italic' }}>
                Mostrando el primero de {todosNumeros.length} boletos. Al confirmar se generarán todos.
              </div>
            )}

            {/* ── NUEVO: botón Generar URL del ticket ── */}
            <div style={{ marginTop:10, display:'flex', justifyContent:'center' }}>
              <button
                onClick={generarYSubirTickets}
                disabled={subiendoTicket || cargandoTpl}
                style={{
                  background: subiendoTicket ? 'var(--jordyn-bg2)' : 'linear-gradient(135deg,var(--jordyn-primary),var(--jordyn-primary-d))',
                  border:'none', color: subiendoTicket ? 'var(--jordyn-muted)' : '#fff',
                  borderRadius:8, padding:'8px 18px',
                  cursor: subiendoTicket ? 'not-allowed' : 'pointer',
                  fontSize:'.8rem', fontWeight:700,
                  display:'flex', alignItems:'center', gap:6,
                  fontFamily:'inherit', transition:'all .15s',
                }}
              >
                {subiendoTicket
                  ? <><span className="jd-spinner" style={{ width:12, height:12, borderWidth:2 }}></span> Generando URL…</>
                  : <><i className="bi bi-link-45deg"></i> Generar URL del ticket</>}
              </button>
            </div>
          </div>

          {/* ── NUEVO: Panel de URLs generadas ── */}
          <PanelUrlsTicket urls={urlsTicket} />

          {/* Comprobantes */}
          <ComprobantePaginado reserva={reserva} hermanas={hermanas} />

          {/* Nota admin (solo lectura) */}
          {!pendiente && reserva.nota_admin && (
            <div style={{ background:'var(--jordyn-bg2)', border:'1px solid var(--jordyn-border)', borderRadius:10, padding:'10px 14px', marginBottom:'1rem', fontSize:'.82rem' }}>
              <span style={{ fontWeight:700, color:'var(--jordyn-muted)', fontSize:'.65rem', textTransform:'uppercase' }}>Nota: </span>
              {reserva.nota_admin}
            </div>
          )}

          {/* Nota editable */}
          <div style={{ marginBottom:'1rem' }}>
            <label style={{ fontSize:'.7rem', fontWeight:700, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'1px', display:'block', marginBottom:6 }}>
              Nota para el cliente (opcional)
            </label>
            <textarea className="jd-input" rows={2} value={nota} onChange={e => setNota(e.target.value)}
              placeholder="Ej: ¡Tu número está confirmado, mucha suerte!"
              style={{ resize:'vertical', fontSize:'.85rem' }} disabled={!pendiente} />
          </div>
        </div>

        {/* Footer */}
        <div style={{ padding:'1rem 1.5rem', borderTop:'1px solid var(--jordyn-border)', background:'var(--jordyn-bg2)', flexShrink:0, display:'flex', gap:8, flexWrap:'wrap', justifyContent:'flex-end' }}>
          {(reserva.estado==='aprobado' || pendiente) && (
            <>
              <button onClick={copiarTexto}
                style={{ background:'var(--jordyn-bg)', border:'1.5px solid var(--jordyn-border)', color:'var(--jordyn-text)', borderRadius:9, padding:'9px 16px', cursor:'pointer', fontSize:'.82rem', fontWeight:600, display:'flex', alignItems:'center', gap:6 }}>
                <i className="bi bi-clipboard"></i> Copiar texto
              </button>
              {reserva.telefono && (
                <button onClick={enviarWAConTicket} disabled={generandoWA}
                  title="Reenviar ticket abriendo WhatsApp Web — el mensaje se envía DESDE TU DISPOSITIVO (tablet/teléfono), no desde Baileys"
                  style={{ background:'linear-gradient(135deg,#25d366,#128c7e)', border:'none', color:'#fff', borderRadius:9, padding:'9px 16px', cursor:'pointer', fontSize:'.82rem', fontWeight:700, display:'flex', alignItems:'center', gap:6 }}>
                  {generandoWA
                    ? <><span className="jd-spinner" style={{ width:13, height:13, borderWidth:2 }}></span> Generando...</>
                    : <><WaIcon size={15}/> Enviar desde mi WA</>}
                </button>
              )}
              {baileysStatus === 'ok' && (
                <span style={{ display:'flex', alignItems:'center', gap:5, fontSize:'.78rem', color:'#059669', fontWeight:700, padding:'9px 14px', background:'rgba(6,214,160,.08)', border:'1px solid rgba(6,214,160,.3)', borderRadius:9 }}>
                  <i className="bi bi-send-check-fill"></i> Enviado por Baileys
                </span>
              )}
              {baileysStatus === 'error' && reserva.telefono && (
                <span style={{ display:'flex', alignItems:'center', gap:5, fontSize:'.78rem', color:'#d97706', fontWeight:700, padding:'9px 14px', background:'rgba(251,191,36,.08)', border:'1px solid rgba(251,191,36,.3)', borderRadius:9 }}>
                  <i className="bi bi-exclamation-triangle-fill"></i> Baileys falló — usa "Enviar desde mi WA" ↑
                </span>
              )}
            </>
          )}
          {pendiente && (
            <>
              <button onClick={() => handleAccion('rechazado')} disabled={saving}
                style={{ background:'rgba(230,57,70,.08)', border:'1.5px solid rgba(230,57,70,.3)', color:'#e63946', borderRadius:9, padding:'9px 16px', cursor:'pointer', fontSize:'.82rem', fontWeight:700, display:'flex', alignItems:'center', gap:6 }}>
                <i className="bi bi-x-circle-fill"></i> Rechazar
              </button>
              <button onClick={handleAprobarPrevio} disabled={saving||generandoWA||cargandoTpl}
                style={{ background:'linear-gradient(135deg,var(--jordyn-primary),var(--jordyn-primary-d))', border:'none', color:'#fff', borderRadius:9, padding:'9px 20px', cursor:'pointer', fontSize:'.82rem', fontWeight:700, display:'flex', alignItems:'center', gap:6 }}>
                {saving
                  ? <><span className="jd-spinner" style={{ width:13, height:13, borderWidth:2 }}></span> Guardando...</>
                  : <><i className="bi bi-eye-fill"></i> Revisar y aprobar</>}
              </button>
            </>
          )}
        </div>

        {/* ═══ Overlay PREVIEW ═══ */}
        {mostrandoPreview && (
          <div onClick={e => e.target===e.currentTarget && setMostrandoPreview(false)}
            style={{ position:'absolute', inset:0, background:'rgba(0,0,0,.5)', backdropFilter:'blur(3px)', display:'flex', alignItems:'center', justifyContent:'center', padding:20, zIndex:10 }}>
            <div style={{ background:'#fff', borderRadius:14, boxShadow:'0 20px 60px rgba(0,0,0,.3)', width:'100%', maxWidth:720, maxHeight:'90vh', display:'flex', flexDirection:'column', overflow:'hidden' }}>
              <div style={{ background:'linear-gradient(135deg,#f0a500,#d68f00)', padding:'14px 20px', color:'#fff', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                <div>
                  <div style={{ fontSize:15, fontWeight:800 }}>🎫 Revisar antes de enviar</div>
                  <div style={{ fontSize:11, opacity:.9, marginTop:2 }}>Verifica que el ticket esté correcto. Luego se enviará al cliente por WhatsApp.</div>
                </div>
                <button onClick={() => setMostrandoPreview(false)} style={{ background:'rgba(255,255,255,.2)', border:'none', color:'#fff', width:28, height:28, borderRadius:6, cursor:'pointer', fontSize:18, lineHeight:1, padding:0 }}>×</button>
              </div>

              <div style={{ flex:1, overflowY:'auto', padding:20, background:'#f7f7f7' }}>
                {todosNumeros.length > 1 && (
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:12, marginBottom:14, fontSize:13 }}>
                    <button onClick={() => setPreviewIndex(i => Math.max(0, i-1))} disabled={previewIndex===0}
                      style={{ background:'#fff', border:'1.5px solid #ddd', borderRadius:6, padding:'6px 12px', cursor:previewIndex===0?'not-allowed':'pointer', opacity:previewIndex===0?.4:1, fontFamily:'inherit' }}>← Anterior</button>
                    <span style={{ fontWeight:700, color:'#333' }}>
                      Boleto {previewIndex+1} de {todosNumeros.length}
                      <span style={{ marginLeft:8, color:'var(--jordyn-primary,#0abfbc)', fontFamily:'monospace', fontSize:16 }}>#{todosNumeros[previewIndex]}</span>
                    </span>
                    <button onClick={() => setPreviewIndex(i => Math.min(todosNumeros.length-1, i+1))} disabled={previewIndex>=todosNumeros.length-1}
                      style={{ background:'#fff', border:'1.5px solid #ddd', borderRadius:6, padding:'6px 12px', cursor:previewIndex>=todosNumeros.length-1?'not-allowed':'pointer', opacity:previewIndex>=todosNumeros.length-1?.4:1, fontFamily:'inherit' }}>Siguiente →</button>
                  </div>
                )}
                <div style={{ display:'flex', justifyContent:'center', overflowX:'auto' }}>
                  {cargandoTpl ? (
                    <div style={{ padding:60, color:'#999' }}>⏳ Cargando plantilla…</div>
                  ) : (
                    <div style={{ transform:'scale(0.8)', transformOrigin:'top center' }}>
                      <TicketEditable r={rifaCompleta||reserva} numero={todosNumeros[previewIndex]} design={{ ...designPreview, numBoleto:todosNumeros[previewIndex] }} printMode={true} cliente={cliente} />
                    </div>
                  )}
                </div>
                <div style={{ marginTop:20, padding:14, background:'#fff', border:'1px solid #e0e0e0', borderRadius:8, fontSize:13 }}>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                    {[
                      { l:'Cliente', v:reserva.nombre_cliente },
                      { l:'Teléfono', v:reserva.telefono||'(sin teléfono)', color:reserva.telefono?'#25d366':'#888' },
                      { l:'Números', v:todosNumeros.join(' · '), mono:true },
                      { l:'Total', v:dinero(totalPrecio, reserva.moneda), color:'#059669' },
                    ].map(({ l,v,color,mono }) => (
                      <div key={l}>
                        <div style={{ fontSize:10, color:'#888', fontWeight:700, textTransform:'uppercase' }}>{l}</div>
                        <div style={{ fontWeight:700, color:color||'#333', fontFamily:mono?'monospace':'inherit' }}>{v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ padding:14, background:'#f0f0f0', borderTop:'1px solid #ddd', display:'flex', gap:10, justifyContent:'flex-end' }}>
                <button onClick={() => setMostrandoPreview(false)} disabled={saving||generandoWA||enviandoBaileys}
                  style={{ padding:'10px 18px', background:'#fff', color:'#666', border:'1.5px solid #ccc', borderRadius:8, fontSize:13, fontWeight:700, cursor:'pointer', fontFamily:'inherit' }}>← Volver</button>
                <button onClick={() => handleAccion('aprobado')} disabled={saving||generandoWA||enviandoBaileys}
                  style={{ padding:'10px 22px', background:'linear-gradient(135deg,#25d366,#128c7e)', color:'#fff', border:'none', borderRadius:8, fontSize:13, fontWeight:800, cursor:(saving||generandoWA||enviandoBaileys)?'not-allowed':'pointer', opacity:(saving||generandoWA||enviandoBaileys)?.6:1, fontFamily:'inherit', boxShadow:'0 3px 10px rgba(37,211,102,.4)', display:'flex', alignItems:'center', gap:6 }}>
                  {saving
                    ? <><span className="jd-spinner" style={{ width:13, height:13, borderWidth:2 }}></span> Aprobando…</>
                    : enviandoBaileys
                      ? <><span className="jd-spinner" style={{ width:13, height:13, borderWidth:2 }}></span> Enviando ticket…</>
                      : generandoWA
                        ? <><span className="jd-spinner" style={{ width:13, height:13, borderWidth:2 }}></span> Generando ticket…</>
                        : <><i className="bi bi-send-fill me-1"></i> Confirmar y enviar ticket</>}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   Panel de números bloqueados
════════════════════════════════════════════════════════════ */
function PanelBloqueados({ reservas }) {
  const grupos = {};
  reservas.filter(r => r.estado==='pendiente').forEach(r => {
    if (!grupos[r.numero]) grupos[r.numero]=[];
    grupos[r.numero].push(r);
  });
  const conflictos = Object.entries(grupos).filter(([,rs]) => rs.length > 1);
  if (!conflictos.length) return null;
  return (
    <div className="jd-alert jd-alert-warning" style={{ marginBottom:'1.25rem' }}>
      <div style={{ fontWeight:800, marginBottom:6 }}>
        <i className="bi bi-exclamation-triangle-fill me-1"></i>
        {conflictos.length} número{conflictos.length>1?'s':''} con reservas en conflicto
      </div>
      <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
        {conflictos.map(([num,rs]) => (
          <span key={num} style={{ fontWeight:700, background:'rgba(240,165,0,.15)', border:'1px solid rgba(240,165,0,.4)', borderRadius:20, padding:'2px 12px', fontSize:'.78rem' }}>
            {num} ({rs.length} reservas)
          </span>
        ))}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════
   PÁGINA PRINCIPAL
════════════════════════════════════════════════════════════ */
export default function GestionReservas() {
  const { user } = useAuth();
  const [reservas, setReservas] = useState([]);
  const [todas,    setTodas]    = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [filtro,   setFiltro]   = useState('pendiente');
  const [saving,   setSaving]   = useState(false);
  const [selR,     setSelR]     = useState(null);
  const [selHerm,  setSelHerm]  = useState([]);
  const [tasas,    setTasas]    = useState({});
  const [nApartados, setNApartados] = useState(0);
  // Abonos (pagos parciales de números apartados)
  const [abonos,     setAbonos]     = useState([]);
  const [nAbonos,    setNAbonos]    = useState(0);      // por confirmar
  const [montosAbono, setMontosAbono] = useState({});   // id → monto corregido antes de confirmar
  // Vista separada por rifa (como en Caja) y por páginas
  const [rifaSel, setRifaSel] = useState('');           // '' = todas las rifas
  const [pagina,  setPagina]  = useState(1);
  const [busca,   setBusca]   = useState('');           // buscador: nombre, teléfono, cédula o número
  useEffect(() => { setPagina(1); }, [filtro, rifaSel, busca]);

  useEffect(() => { API.get('/tasas').then(r => setTasas(r.data)).catch(() => {}); }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (filtro === 'comprobantes') { setReservas([]); return; }   // el archivo carga lo suyo
      if (filtro === 'abonos') {
        const a = await API.get('/publico/admin/abonos');
        setAbonos(a.data); setReservas([]);
        return;
      }
      const url = filtro==='todos' ? '/publico/admin/reservas' : `/publico/admin/reservas?estado=${filtro}`;
      const r   = await API.get(url);
      setReservas(r.data);
    } catch { toast.error('Error cargando reservas'); }
    finally { setLoading(false); }
  }, [filtro]);

  const loadTodas = useCallback(async () => {
    try { const r = await API.get('/publico/admin/reservas'); setTodas(r.data); } catch {}
    // Los apartados sin pagar van aparte (no entran en "Todos")
    try { const r = await API.get('/publico/admin/reservas?estado=apartado'); setNApartados(r.data.length); } catch {}
    try { const r = await API.get('/publico/admin/abonos?estado=pendiente'); setNAbonos(r.data.length); } catch {}
  }, []);

  /* ── Abonos ── */
  // Se escribe en la moneda de la rifa, aunque el pago haya llegado en otra
  const enQue = (moneda) => (moneda === 'USD' ? 'en dólares, aunque haya pagado en pesos o bolívares' : 'en pesos');
  const pedirMonto = (texto, moneda) => {
    const v = window.prompt(texto, '');
    if (v === null) return null;
    const n = Math.round(moneda === 'USD' ? parseFloat(String(v).replace(',', '.').replace(/[^\d.]/g, '')) : Number(String(v).replace(/[^\d]/g, '')));
    if (!(n > 0)) { toast.error('Escribe un monto válido'); return null; }
    return n;
  };
  const resolverAbono = async (a, accion) => {
    const monto = Number(montosAbono[a.id] ?? a.monto);
    if (accion === 'aprobar' && !(monto > 0)) { toast.error('Escribe el monto que llegó'); return; }
    let nota = null;
    if (accion === 'rechazar') {
      nota = window.prompt(`¿Por qué rechazas el abono de ${a.nombre_cliente}? (se le dice al cliente; puedes dejarlo vacío)`, '');
      if (nota === null) return;
    } else if (!window.confirm(`¿Confirmas que llegó el abono de ${dinero(monto, a.moneda)} de ${a.nombre_cliente}?${a.total != null && monto >= (a.saldo ?? Infinity) ? '\n\nCon este abono completa el pago: los números pasan a Pendientes para aprobarlos y enviar el ticket.' : ''}`)) return;
    setSaving(true);
    try {
      const r = await API.put(`/publico/admin/abonos/${a.id}`, { accion, monto, nota });
      if (accion === 'rechazar') toast.success('Abono rechazado');
      else if (r.data.completo) { toast.success('✅ Pago completo: apruébalo en Pendientes para enviar el ticket'); setFiltro('pendiente'); }
      else toast.success(`✅ Abono confirmado. Le faltan ${dinero(r.data.saldo, a.moneda)}`);
      load(); loadTodas();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo procesar el abono'); }
    finally { setSaving(false); }
  };
  // Recordatorio de pago a mano (el bot ya los manda solo; esto es para insistir cuando quieras)
  const recordarPago = async (ids, nombre) => {
    if (!window.confirm(`¿Enviarle ahora a ${nombre} un recordatorio de pago por WhatsApp?\n\nEl bot le dice qué números tiene apartados, cuánto le falta y hasta cuándo puede pagar.`)) return;
    setSaving(true);
    try {
      await API.post('/publico/admin/apartados/recordar', { ids });
      toast.success(`🔔 Recordatorio enviado a ${nombre}`);
      load();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo enviar el recordatorio'); }
    finally { setSaving(false); }
  };
  // El dueño recibió un abono en efectivo / en persona
  const registrarAbono = async (ids, nombre, falta, moneda) => {
    const monto = pedirMonto(`¿Cuánto abonó ${nombre}? (${enQue(moneda)})${falta > 0 ? `\nLe faltan ${dinero(falta, moneda)}.` : ''}`, moneda);
    if (!monto) return;
    setSaving(true);
    try {
      const r = await API.post('/publico/admin/abonos', { ids, monto });
      if (r.data.completo) { toast.success('✅ Con ese abono completó el pago: apruébalo en Pendientes'); setFiltro('pendiente'); }
      else toast.success(`Abono de ${dinero(monto, moneda)} registrado. Le faltan ${dinero(r.data.saldo, moneda)}`);
      load(); loadTodas();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo registrar el abono'); }
    finally { setSaving(false); }
  };
  // Un comprobante entró como pago completo pero era solo una parte
  const pasarAAbono = async (ids, nombre, moneda) => {
    const monto = pedirMonto(`El comprobante de ${nombre} no cubre el total.\n¿Cuánto pagó en realidad? (${enQue(moneda)})\n\nLos números vuelven a "Apartados sin pagar" y este pago queda como abono confirmado.`, moneda);
    if (!monto) return;
    setSaving(true);
    try {
      const r = await API.put('/publico/admin/reservas-a-abono', { ids, monto });
      toast.success(`Registrado como abono de ${dinero(monto, moneda)}. Le faltan ${dinero(r.data.saldo, moneda)}`);
      load(); loadTodas();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo registrar como abono'); }
    finally { setSaving(false); }
  };

  /* Apartados: el cliente pagó por fuera (efectivo, en persona) o se libera el número */
  const marcarPagado = async (ids, nombre) => {
    if (!window.confirm(`¿${nombre} ya pagó? ${ids.length === 1 ? 'El número pasa' : `Los ${ids.length} números pasan`} a Pendientes para que lo apruebes y salga el ticket.`)) return;
    setSaving(true);
    try {
      await API.put('/publico/admin/apartados/pagado', { ids });
      toast.success('Pago registrado: apruébalo en Pendientes para enviar el ticket');
      setFiltro('pendiente'); loadTodas();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo registrar el pago'); }
    finally { setSaving(false); }
  };
  const liberarApartado = async (ids, nombre, abonado = 0) => {
    if (!window.confirm(`¿Liberar ${ids.length === 1 ? 'el número' : `los ${ids.length} números`} de ${nombre}? Vuelven a estar disponibles para cualquiera.${abonado > 0 ? `\n\n⚠ OJO: este cliente ya abonó ${COP(abonado)}. Al liberar, ese dinero sigue registrado como recibido en Caja: si se lo vas a devolver, tenlo en cuenta.` : ''}`)) return;
    setSaving(true);
    try {
      await API.delete('/publico/admin/apartados', { data: { ids } });
      toast.success('Números liberados');
      load(); loadTodas();
    } catch (e) { toast.error(e.response?.data?.error || 'No se pudo liberar'); }
    finally { setSaving(false); }
  };

  useEffect(() => { load(); loadTodas(); }, [load, loadTodas]);

  const abrirModal = (r) => {
    const hermanas = todas.filter(
      x => x.id !== r.id && x.rifa_id === r.rifa_id && x.estado === r.estado &&
           x.nombre_cliente.trim().toLowerCase() === r.nombre_cliente.trim().toLowerCase()
    );
    setSelR(r); setSelHerm(hermanas);
  };

  const handleAccion = async (idOrIds, estado, nota, bulk = false, skipBD = false) => {
    // skipBD=true cuando Baileys ya aprobó en BD y solo queremos refrescar la lista
    if (skipBD) { load(); loadTodas(); return true; }
    setSaving(true);
    try {
      if (bulk) await API.put('/publico/admin/reservas-bulk', { ids: idOrIds, estado, nota_admin: nota });
      else      await API.put(`/publico/admin/reservas/${idOrIds}`, { estado, nota_admin: nota });
      if (estado !== 'aprobado') toast.success('❌ Rechazada — número liberado');
      load(); loadTodas();
      return true;
    } catch (e) {
      toast.error(e.response?.data?.error || 'Error procesando reserva');
      return false;
    } finally { setSaving(false); }
  };

  const conteos = todas.reduce((acc, r) => {
    acc[r.estado] = (acc[r.estado]||0)+1;
    acc.todos = (acc.todos||0)+1;
    return acc;
  }, {});

  const TABS = [
    { key:'pendiente', label:'Pendientes', icon:'bi-hourglass-split',   color:'#b37700',             count:conteos.pendiente||0 },
    { key:'apartado',  label:'Apartados sin pagar', icon:'bi-bookmark-star-fill', color:'#7c3aed',    count:nApartados },
    { key:'abonos',    label:'Abonos',     icon:'bi-piggy-bank-fill',   color:'#0891b2',             count:nAbonos },
    { key:'aprobado',  label:'Aprobados',  icon:'bi-check-circle-fill', color:'#059669',             count:conteos.aprobado||0  },
    { key:'rechazado', label:'Rechazados', icon:'bi-x-circle-fill',     color:'#e63946',             count:conteos.rechazado||0 },
    { key:'todos',     label:'Todos',      icon:'bi-list-ul',            color:'var(--jordyn-muted)', count:conteos.todos||0     },
    { key:'comprobantes', label:'Comprobantes', icon:'bi-images',        color:'#0f766e',             count:0 },
  ];

  const reservasAgrupadas = (() => {
    const grupos = {};
    reservas.forEach(r => {
      const key = `${r.rifa_id}||${r.nombre_cliente.trim().toLowerCase()}||${r.estado}`;
      if (!grupos[key]) grupos[key] = { principal:r, extras:[] };
      else grupos[key].extras.push(r);
    });
    return Object.values(grupos);
  })();

  /* ── Separar por rifa y paginar ──
     Los botones de rifa salen de lo que hay en la pestaña actual. En "Todas" la lista
     va agrupada por rifa, con un título al empezar cada una. */
  const POR_PAGINA = 15;
  const enAbonos = filtro === 'abonos';
  const rifasVista = [...(enAbonos
      ? abonos.map(a => [a.rifa_id, a.rifa_nombre])
      : reservasAgrupadas.map(g => [g.principal.rifa_id, g.principal.rifa_nombre]))
    .reduce((m, [id, nombre]) => m.set(id, { id, nombre: nombre || 'Rifa', n: (m.get(id)?.n || 0) + 1 }), new Map()).values()]
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  const rifaActual = rifasVista.some(r => r.id === rifaSel) ? rifaSel : '';
  const deLaRifa = (id) => !rifaActual || id === rifaActual;
  // En "Todas": ordenado por rifa (el orden dentro de cada rifa se conserva)
  const porRifa = (lista, nombreDe) => (rifaActual ? lista : [...lista].sort((a, b) => nombreDe(a).localeCompare(nombreDe(b))));
  // Buscador: sin tildes ni mayúsculas; el teléfono y la cédula por sus dígitos
  const plano = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const qTexto = plano(busca).trim();
  const qDigitos = busca.replace(/\D/g, '');
  const coincide = (r) => {
    if (!qTexto) return true;
    if (plano(r.nombre_cliente).includes(qTexto)) return true;
    if (!qDigitos) return false;
    return String(r.numero || '').trim() === qDigitos
      || (qDigitos.length >= 4 && (String(r.telefono || '').replace(/\D/g, '').includes(qDigitos)
        || String(r.cedula || '').replace(/\D/g, '').includes(qDigitos)));
  };
  const gruposFiltrados = porRifa(reservasAgrupadas.filter(g => deLaRifa(g.principal.rifa_id) && [g.principal, ...g.extras].some(coincide)), g => g.principal.rifa_nombre || '');
  const abonosFiltrados = porRifa(abonos.filter(a => deLaRifa(a.rifa_id) && coincide(a)), a => a.rifa_nombre || '');
  const totalItems = enAbonos ? abonosFiltrados.length : gruposFiltrados.length;
  const paginas = Math.max(1, Math.ceil(totalItems / POR_PAGINA));
  const pag = Math.min(pagina, paginas);
  const dePagina = (lista) => lista.slice((pag - 1) * POR_PAGINA, pag * POR_PAGINA);
  const gruposPagina = dePagina(gruposFiltrados);
  const abonosPagina = dePagina(abonosFiltrados);
  // Título de rifa: al empezar la página y cada vez que cambia la rifa (solo en "Todas" con varias rifas)
  const TituloRifa = ({ lista, i, idDe, nombreDe }) => {
    if (rifaActual || rifasVista.length < 2) return null;
    if (i > 0 && idDe(lista[i - 1]) === idDe(lista[i])) return null;
    const info = rifasVista.find(r => r.id === idDe(lista[i]));
    return (
      <div style={{ display:'flex', alignItems:'center', gap:10, margin: i === 0 ? '0 0 2px' : '14px 0 2px' }}>
        <i className="bi bi-trophy-fill" style={{ color:'var(--jordyn-primary)' }}></i>
        <span style={{ fontWeight:800, fontSize:'.9rem', color:'var(--jordyn-text)' }}>{nombreDe(lista[i])}</span>
        <span style={{ fontSize:'.68rem', fontWeight:700, color:'var(--jordyn-muted)', background:'var(--jordyn-bg2)', borderRadius:20, padding:'1px 9px' }}>{info?.n || 0}</span>
        <span style={{ flex:1, height:1, background:'var(--jordyn-border)' }}></span>
      </div>
    );
  };

  return (
    <Layout title="RESERVAS DE CLIENTES" vendorName={user?.rol==='vendedor' ? user?.nombre : null}>

      {user?.rol==='vendedor' && (
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:'1.25rem', padding:'10px 16px', borderRadius:12, background:'rgba(10,191,188,.07)', border:'1px solid rgba(10,191,188,.2)' }}>
          <div style={{ width:36, height:36, borderRadius:'50%', flexShrink:0, background:'linear-gradient(135deg,var(--jordyn-primary),#089a97)', display:'flex', alignItems:'center', justifyContent:'center', color:'#fff', fontWeight:900, fontSize:'.9rem' }}>
            {user.nombre?.charAt(0).toUpperCase()}
          </div>
          <div>
            <div style={{ fontWeight:800, fontSize:'.9rem', color:'var(--jordyn-primary)' }}>{user.nombre}</div>
            <div style={{ fontSize:'.62rem', color:'var(--jordyn-muted)', marginTop:1 }}>Vendedor activo</div>
          </div>
        </div>
      )}

      <PanelBloqueados reservas={todas} />

      <div style={{ display:'flex', gap:8, marginBottom:'1.25rem', flexWrap:'wrap' }}>
        {TABS.map(t => (
          <button key={t.key} onClick={() => setFiltro(t.key)} style={{ display:'flex', alignItems:'center', gap:6, padding:'7px 16px', borderRadius:20, cursor:'pointer', fontWeight:700, fontSize:'.8rem', transition:'all .15s', border:`1.5px solid ${filtro===t.key?t.color:'var(--jordyn-border)'}`, background:filtro===t.key?`${t.color}14`:'var(--jordyn-bg,#fff)', color:filtro===t.key?t.color:'var(--jordyn-muted)' }}>
            <i className={`bi ${t.icon}`}></i>{t.label}
            {t.count>0 && <span style={{ background:filtro===t.key?t.color:'var(--jordyn-bg2)', color:filtro===t.key?'#fff':'var(--jordyn-muted)', borderRadius:20, padding:'0 7px', fontSize:'.7rem', fontWeight:800 }}>{t.count}</span>}
          </button>
        ))}
      </div>

      {/* Buscador: para no tener que bajar y bajar */}
      {filtro !== 'comprobantes' && (
        <div style={{ position:'relative', marginBottom:'1.1rem', maxWidth:460 }}>
          <i className="bi bi-search" style={{ position:'absolute', left:14, top:'50%', transform:'translateY(-50%)', color:'var(--jordyn-muted)' }}></i>
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por nombre, teléfono, cédula o número…"
            type="search" aria-label="Buscar reservas"
            style={{ width:'100%', padding:'11px 40px 11px 38px', borderRadius:12, fontSize:'.9rem', border:'1.5px solid var(--jordyn-border)', background:'#fff', color:'var(--jordyn-text)', outline:'none' }} />
          {busca && (
            <button onClick={() => setBusca('')} aria-label="Limpiar búsqueda"
              style={{ position:'absolute', right:8, top:'50%', transform:'translateY(-50%)', border:'none', background:'transparent', color:'var(--jordyn-muted)', fontSize:'1.1rem', cursor:'pointer', padding:4 }}>
              <i className="bi bi-x-circle-fill"></i>
            </button>
          )}
        </div>
      )}

      {/* Rifa: como en Caja, se elige una para ver solo lo suyo */}
      {!loading && rifasVista.length > 1 && (
        <div style={{ display:'flex', gap:8, marginBottom:'1.1rem', flexWrap:'wrap', alignItems:'center' }}>
          <span style={{ fontSize:'.64rem', fontWeight:800, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'1px' }}>
            <i className="bi bi-funnel-fill me-1"></i>Rifa
          </span>
          {[{ id:'', nombre:'Todas', n: rifasVista.reduce((t, r) => t + r.n, 0) }, ...rifasVista].map(r => {
            const sel = rifaActual === r.id;
            return (
              <button key={r.id || 'todas'} onClick={() => setRifaSel(r.id)} aria-pressed={sel}
                style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'6px 13px', borderRadius:10, cursor:'pointer', fontWeight:700, fontSize:'.78rem', maxWidth:260,
                  border:`1.5px solid ${sel ? '#7c3aed' : 'var(--jordyn-border)'}`, background: sel ? 'rgba(124,58,237,.1)' : '#fff', color: sel ? '#7c3aed' : 'var(--jordyn-text)' }}>
                <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{r.nombre}</span>
                <span style={{ background: sel ? '#7c3aed' : 'var(--jordyn-bg2)', color: sel ? '#fff' : 'var(--jordyn-muted)', borderRadius:20, padding:'0 7px', fontSize:'.68rem', fontWeight:800, flexShrink:0 }}>{r.n}</span>
              </button>
            );
          })}
        </div>
      )}

      {filtro === 'apartado' && !qTexto && <RecordatoriosApartados />}
      {qTexto && filtro !== 'comprobantes' && !loading && (
        <div style={{ fontSize:'.78rem', color:'var(--jordyn-muted)', marginBottom:'.8rem', fontWeight:600 }}>
          {totalItems} resultado{totalItems === 1 ? '' : 's'} para «{busca.trim()}»
        </div>
      )}

      {filtro === 'comprobantes' ? (
        <ArchivoComprobantes />
      ) : loading ? (
        <div style={{ display:'flex', justifyContent:'center', padding:'4rem' }}>
          <div className="jd-spinner" style={{ width:44, height:44 }}></div>
        </div>
      ) : filtro === 'abonos' ? (
        abonosFiltrados.length === 0 ? (
          <div style={{ textAlign:'center', padding:'4rem 2rem' }}>
            <div style={{ fontSize:'3rem', marginBottom:'.75rem' }}>🐷</div>
            <div style={{ fontWeight:800, fontSize:'1.1rem', color:'var(--jordyn-text)', marginBottom:4 }}>Sin abonos</div>
            <div style={{ fontSize:'.82rem', color:'var(--jordyn-muted)' }}>Aquí llegan los pagos parciales de quienes apartaron un número para pagar después.</div>
          </div>
        ) : (
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {abonosPagina.map((a, i) => {
              const pend = a.estado === 'pendiente';
              const color = pend ? '#b37700' : a.estado === 'aprobado' ? '#059669' : '#e63946';
              const montoEdit = montosAbono[a.id] ?? String(a.monto);
              return (
                <React.Fragment key={a.id}>
                <TituloRifa lista={abonosPagina} i={i} idDe={x => x.rifa_id} nombreDe={x => x.rifa_nombre} />
                <div className="jd-card" style={{ padding:'.9rem 1.25rem', display:'flex', alignItems:'center', gap:'1rem', flexWrap:'wrap', borderLeft:`3px solid ${color}`, opacity: pend ? 1 : .75 }}>
                  {a.comprobante_url ? (
                    <a href={a.comprobante_url} target="_blank" rel="noreferrer" title="Ver el comprobante" style={{ flexShrink:0 }}>
                      <img src={a.comprobante_url} alt="Comprobante" style={{ width:58, height:58, objectFit:'cover', borderRadius:10, border:'1.5px solid var(--jordyn-border2)', display:'block' }} />
                    </a>
                  ) : (
                    <div style={{ width:58, height:58, borderRadius:10, background:'var(--jordyn-bg2)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'1.4rem', flexShrink:0 }} title="Sin comprobante (registrado a mano)">💵</div>
                  )}
                  <div style={{ flex:'1 1 220px', minWidth:0 }}>
                    <div style={{ fontWeight:700, fontSize:'.92rem', color:'var(--jordyn-text)', display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                      {a.nombre_cliente}
                      {a.origen === 'whatsapp' && <span style={{ fontSize:'.65rem', fontWeight:700, background:'rgba(37,211,102,.12)', color:'#128c7e', border:'1px solid rgba(37,211,102,.3)', borderRadius:20, padding:'1px 8px', display:'inline-flex', alignItems:'center', gap:3 }}><WaIcon size={10}/> WhatsApp</span>}
                      {a.origen === 'panel' && <span style={{ fontSize:'.65rem', fontWeight:700, background:'var(--jordyn-bg2)', color:'var(--jordyn-muted)', borderRadius:20, padding:'1px 8px' }}>Registrado a mano</span>}
                    </div>
                    <div style={{ fontSize:'.72rem', color:'var(--jordyn-muted)' }}>
                      {a.rifa_nombre}
                      {a.numeros.length > 0 && <span style={{ marginLeft:8 }}>🎟 {a.numeros.join(', ')}</span>}
                      {a.telefono && <span style={{ marginLeft:8 }}><i className="bi bi-telephone-fill me-1"></i>{a.telefono}</span>}
                      {a.metodo_pago && <span style={{ marginLeft:8 }}><i className="bi bi-credit-card me-1"></i>{a.metodo_pago}</span>}
                      {a.pagador && <span style={{ marginLeft:8, color:'#4361ee', fontWeight:700 }}><i className="bi bi-person-check-fill me-1"></i>Envió: {a.pagador}</span>}
                    </div>
                    <div style={{ fontSize:'.72rem', marginTop:3, fontWeight:600, color: a.apartado_vigente ? '#0e7490' : 'var(--jordyn-muted)' }}>
                      {a.apartado_vigente
                        ? <>Total {dinero(a.total, a.moneda)} · ya abonado {dinero(a.abonado, a.moneda)} · le falta {dinero(a.saldo, a.moneda)}{pend && Number(montoEdit) >= a.saldo ? ' → con este abono completa el pago' : ''}</>
                        : a.aplicado ? 'Ya quedó dentro del pago completo' : pend ? '⚠ Esos números ya no están apartados' : 'Los números ya no están apartados'}
                    </div>
                    {pend && a.moneda === 'USD' && a.comprobante_datos?.monto_esperado && <div style={{ fontSize:'.72rem', color:'var(--jordyn-text)', fontWeight:700, marginTop:2 }}>El comprobante debe decir: {a.comprobante_datos.monto_esperado}</div>}
                    {a.nota_admin && !pend && <div style={{ fontSize:'.68rem', color:'var(--jordyn-muted)', marginTop:2 }}>{a.nota_admin}</div>}
                  </div>
                  <div style={{ textAlign:'right', flexShrink:0 }}>
                    {pend ? (
                      <div>
                        <label style={{ display:'block', fontSize:'.56rem', fontWeight:700, color:'var(--jordyn-muted)', textTransform:'uppercase', letterSpacing:'.5px' }}>Monto que llegó{a.moneda === 'USD' ? ' (en dólares)' : ''}</label>
                        <input className="jd-input" value={montoEdit} inputMode="numeric" aria-label={`Monto del abono de ${a.nombre_cliente}`}
                          onChange={e => setMontosAbono(m => ({ ...m, [a.id]: e.target.value.replace(/\D/g, '').slice(0, 9) }))}
                          style={{ width:120, fontWeight:800, textAlign:'right', padding:'6px 10px' }} />
                        {a.moneda === 'USD' && Number(montoEdit) > 0 && <div style={{ fontSize:'.65rem', color:'var(--jordyn-muted)', marginTop:2 }}>≈ {equivalente(Number(montoEdit), 'USD', tasaPara('USD', tasas)) || '—'} hoy</div>}
                      </div>
                    ) : (
                      <div style={{ fontWeight:800, fontSize:'.95rem', color }}>{dinero(a.monto, a.moneda)}</div>
                    )}
                    <div style={{ fontSize:'.65rem', color:'var(--jordyn-muted)', marginTop:2 }}>{fmtTimestamp(a.created_at)}</div>
                  </div>
                  {pend ? (
                    <div style={{ display:'flex', gap:6, flexShrink:0 }}>
                      <button onClick={() => resolverAbono(a, 'aprobar')} disabled={saving}
                        style={{ background:'linear-gradient(135deg,#059669,#06d6a0)', border:'none', color:'#fff', borderRadius:8, padding:'7px 12px', cursor:'pointer', fontSize:'.74rem', fontWeight:700 }}>
                        <i className="bi bi-check-lg me-1"></i>Confirmar
                      </button>
                      <button onClick={() => resolverAbono(a, 'rechazar')} disabled={saving} className="btn-jordyn-danger" style={{ fontSize:'.74rem', padding:'7px 12px' }}>
                        Rechazar
                      </button>
                    </div>
                  ) : (
                    <span style={{ color, border:`1.5px solid ${color}55`, borderRadius:20, padding:'3px 12px', fontSize:'.7rem', fontWeight:700, flexShrink:0 }}>
                      {a.estado === 'aprobado' ? '✅ Confirmado' : '❌ Rechazado'}
                    </span>
                  )}
                </div>
                </React.Fragment>
              );
            })}
          </div>
        )
      ) : gruposFiltrados.length===0 ? (
        <div style={{ textAlign:'center', padding:'4rem 2rem' }}>
          <div style={{ fontSize:'3rem', marginBottom:'.75rem' }}>📭</div>
          <div style={{ fontWeight:800, fontSize:'1.1rem', color:'var(--jordyn-text)', marginBottom:4 }}>Sin reservas</div>
          <div style={{ fontSize:'.82rem', color:'var(--jordyn-muted)' }}>
            {qTexto
              ? `Nadie coincide con «${busca.trim()}» en esta pestaña. Prueba en otra pestaña o revisa cómo está escrito.`
              : filtro === 'apartado'
              ? 'Nadie tiene números apartados sin pagar. Aparecen aquí cuando un cliente aparta en una rifa con pago diferido.'
              : 'No hay reservas con el filtro seleccionado'}
          </div>
        </div>
      ) : (
        <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
          {gruposPagina.map(({ principal:r, extras }, i) => {
            const est     = EST[r.estado] || EST.pendiente;
            const numeros = [r.numero, ...extras.map(e => e.numero)];
            const esGrupo = numeros.length > 1;
            const totalVal= r.precio * numeros.length;
            return (
              <React.Fragment key={r.id}>
              <TituloRifa lista={gruposPagina} i={i} idDe={g => g.principal.rifa_id} nombreDe={g => g.principal.rifa_nombre} />
              <div onClick={() => r.estado !== 'apartado' && abrirModal(r)} className="jd-card"
                style={{ cursor: r.estado === 'apartado' ? 'default' : 'pointer', padding:'.9rem 1.25rem', display:'flex', alignItems:'center', gap:'1rem', flexWrap:'wrap', borderLeft:`3px solid ${est.dot}`, transition:'box-shadow .15s, transform .12s' }}
                onMouseEnter={e => { e.currentTarget.style.boxShadow='0 4px 16px rgba(10,191,188,.12)'; e.currentTarget.style.transform='translateY(-1px)'; }}
                onMouseLeave={e => { e.currentTarget.style.boxShadow=''; e.currentTarget.style.transform=''; }}>
                <div style={{ minWidth:52, flexShrink:0, background:est.bg, border:`1.5px solid ${est.border}`, borderRadius:10, padding:'6px 10px', display:'flex', flexDirection:'column', alignItems:'center', gap:2 }}>
                  <span style={{ fontWeight:900, fontSize:esGrupo?'.9rem':'1.1rem', color:est.color, letterSpacing:2 }}>{numeros[0]}</span>
                  {esGrupo && <span style={{ fontSize:'.58rem', color:est.color, opacity:.75 }}>+{numeros.length-1}</span>}
                </div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:700, fontSize:'.92rem', color:'var(--jordyn-text)', marginBottom:1, display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                    {r.nombre_cliente}
                    {r.comprobante_base64 && <span style={{ fontSize:'.7rem', color:'var(--jordyn-primary)', fontWeight:600 }}><i className="bi bi-paperclip me-1"></i>Comprobante</span>}
                    {r.origen === 'whatsapp' && <span style={{ fontSize:'.65rem', fontWeight:700, background:'rgba(37,211,102,.12)', color:'#128c7e', border:'1px solid rgba(37,211,102,.3)', borderRadius:20, padding:'1px 8px', display:'inline-flex', alignItems:'center', gap:3 }}><WaIcon size={10}/> WhatsApp</span>}
                    {r.estado === 'aprobado' && r.envio_estado && <EnvioTicketChip r={r} onCambio={() => { load(); loadTodas(); }} />}
                    {esGrupo && <span style={{ fontSize:'.68rem', background:'rgba(10,191,188,.1)', color:'var(--jordyn-primary)', border:'1px solid rgba(10,191,188,.25)', borderRadius:20, padding:'1px 8px', fontWeight:700 }}>🎟 {numeros.length} números</span>}
                  </div>
                  <div style={{ fontSize:'.72rem', color:'var(--jordyn-muted)' }}>
                    {r.rifa_nombre}
                    {r.telefono    && <span style={{ marginLeft:10 }}><i className="bi bi-telephone-fill me-1"></i>{r.telefono}</span>}
                    {r.metodo_pago && <span style={{ marginLeft:10 }}><i className="bi bi-credit-card me-1"></i>{r.metodo_pago}</span>}
                    {r.pagador && <span style={{ marginLeft:10, color:'#4361ee', fontWeight:700 }}><i className="bi bi-person-check-fill me-1"></i>Envió: {r.pagador}</span>}
                  </div>
                  {r.estado === 'apartado' && (
                    <div style={{ fontSize:'.72rem', color:'#7c3aed', fontWeight:700, marginTop:3 }}>
                      <i className="bi bi-alarm me-1"></i>
                      {r.pago_diferido ? 'Puede pagar hasta' : 'El bot espera su comprobante hasta'}: {fmtLimitePago(r.apartado_hasta) || '—'}
                      {Number(r.abonado) > 0 && (
                        <span style={{ marginLeft:10, color:'#059669' }}>
                          <i className="bi bi-piggy-bank-fill me-1"></i>Abonado {dinero(r.abonado, r.moneda)} · falta {dinero(Math.max(r.precio * numeros.length - Number(r.abonado), 0), r.moneda)}
                        </span>
                      )}
                      {(r.recordatorios || []).length > 0 && (
                        <span style={{ marginLeft:10, fontWeight:600, color:'var(--jordyn-muted)' }}>
                          <i className="bi bi-bell-fill me-1"></i>{r.recordatorios.length} recordatorio{r.recordatorios.length === 1 ? '' : 's'} enviado{r.recordatorios.length === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                  )}
                  {esGrupo && (
                    <div style={{ display:'flex', flexWrap:'wrap', gap:4, marginTop:5 }}>
                      {numeros.map((n,i) => <span key={`${n}-${i}`} style={{ background:est.bg, color:est.color, border:`1px solid ${est.border}`, borderRadius:6, padding:'2px 8px', fontSize:'.72rem', fontWeight:800, letterSpacing:1 }}>{n}</span>)}
                    </div>
                  )}
                </div>
                <div style={{ textAlign:'right', flexShrink:0 }}>
                  <div style={{ fontWeight:800, fontSize:'.92rem', color:'var(--jordyn-green)' }}>{dinero(esGrupo?totalVal:r.precio, r.moneda)}</div>
                  {esGrupo && <div style={{ fontSize:'.65rem', color:'var(--jordyn-muted)' }}>{dinero(r.precio, r.moneda)} c/u</div>}
                  <div style={{ fontSize:'.65rem', color:'var(--jordyn-muted)', marginTop:2 }}>{fmtTimestamp(r.created_at)}</div>
                </div>
                <span style={{ background:est.bg, color:est.color, border:`1.5px solid ${est.border}`, borderRadius:20, padding:'3px 12px', fontSize:'.7rem', fontWeight:700, flexShrink:0 }}>{est.label}</span>
                {r.estado==='aprobado' && r.telefono && (
                  <button onClick={e => { e.stopPropagation(); abrirWA(r.telefono, buildTicketMsg({ ...r, _numeros:numeros }, r.nota_admin, tasas)); }}
                    title="Reenviar ticket por WhatsApp"
                    style={{ background:'linear-gradient(135deg,#25d366,#128c7e)', border:'none', color:'#fff', borderRadius:8, padding:'6px 10px', cursor:'pointer', flexShrink:0, display:'flex', alignItems:'center', gap:4 }}>
                    <WaIcon size={14}/> <span style={{ fontSize:'.72rem', fontWeight:700 }}>WA</span>
                  </button>
                )}
                {r.estado === 'apartado' ? (
                  <div style={{ display:'flex', gap:6, flexShrink:0, flexWrap:'wrap' }}>
                    <button onClick={e => { e.stopPropagation(); recordarPago([r.id, ...extras.map(x => x.id)], r.nombre_cliente); }} disabled={saving}
                      title="El bot le envía ahora un recordatorio de pago por WhatsApp"
                      style={{ background:'rgba(37,211,102,.1)', border:'1.5px solid rgba(37,211,102,.5)', color:'#128c7e', borderRadius:8, padding:'6px 11px', cursor:'pointer', fontSize:'.72rem', fontWeight:700, display:'inline-flex', alignItems:'center', gap:5 }}>
                      <WaIcon size={12}/> Recordar
                    </button>
                    <button onClick={e => { e.stopPropagation(); marcarPagado([r.id, ...extras.map(x => x.id)], r.nombre_cliente); }} disabled={saving}
                      title="El cliente ya pagó (efectivo o en persona)"
                      style={{ background:'linear-gradient(135deg,#059669,#06d6a0)', border:'none', color:'#fff', borderRadius:8, padding:'6px 11px', cursor:'pointer', fontSize:'.72rem', fontWeight:700 }}>
                      <i className="bi bi-cash-coin me-1"></i>Ya pagó todo
                    </button>
                    <button onClick={e => { e.stopPropagation(); registrarAbono([r.id, ...extras.map(x => x.id)], r.nombre_cliente, Math.max(r.precio * numeros.length - Number(r.abonado || 0), 0), r.moneda); }} disabled={saving}
                      title="El cliente dio una parte (efectivo o en persona)"
                      style={{ background:'rgba(8,145,178,.1)', border:'1.5px solid rgba(8,145,178,.45)', color:'#0e7490', borderRadius:8, padding:'6px 11px', cursor:'pointer', fontSize:'.72rem', fontWeight:700 }}>
                      <i className="bi bi-piggy-bank-fill me-1"></i>Abonó
                    </button>
                    <button onClick={e => { e.stopPropagation(); liberarApartado([r.id, ...extras.map(x => x.id)], r.nombre_cliente, Number(r.abonado || 0)); }} disabled={saving}
                      className="btn-jordyn-danger" style={{ fontSize:'.72rem', padding:'6px 11px' }} title="Liberar los números">
                      <i className="bi bi-unlock-fill me-1"></i>Liberar
                    </button>
                  </div>
                ) : (
                  <>
                    {r.estado === 'pendiente' && r.pago_diferido && (
                      <button onClick={e => { e.stopPropagation(); pasarAAbono([r.id, ...extras.map(x => x.id)], r.nombre_cliente, r.moneda); }} disabled={saving}
                        title="El comprobante no cubre el total: registrarlo como abono y dejar los números apartados"
                        style={{ background:'rgba(8,145,178,.1)', border:'1.5px solid rgba(8,145,178,.45)', color:'#0e7490', borderRadius:8, padding:'6px 10px', cursor:'pointer', fontSize:'.7rem', fontWeight:700, flexShrink:0 }}>
                        <i className="bi bi-piggy-bank-fill me-1"></i>Fue un abono
                      </button>
                    )}
                    <i className="bi bi-chevron-right" style={{ color:'var(--jordyn-muted)', flexShrink:0 }}></i>
                  </>
                )}
              </div>
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Paginación */}
      {!loading && paginas > 1 && (
        <nav aria-label="Páginas" style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:6, flexWrap:'wrap', marginTop:'1.25rem' }}>
          <button className="btn-jordyn-outline" onClick={() => setPagina(pag - 1)} disabled={pag === 1} style={{ fontSize:'.78rem', padding:'6px 12px' }}>
            <i className="bi bi-chevron-left me-1"></i>Anterior
          </button>
          {Array.from({ length: paginas }, (_, i) => i + 1)
            .filter(n => n === 1 || n === paginas || Math.abs(n - pag) <= 1)
            .map((n, i, arr) => (
              <React.Fragment key={n}>
                {i > 0 && n - arr[i - 1] > 1 && <span style={{ color:'var(--jordyn-muted)' }}>…</span>}
                <button onClick={() => setPagina(n)} aria-current={n === pag ? 'page' : undefined}
                  style={{ minWidth:34, height:34, borderRadius:8, cursor:'pointer', fontWeight:800, fontSize:'.8rem',
                    border:`1.5px solid ${n === pag ? 'var(--jordyn-primary)' : 'var(--jordyn-border)'}`, background: n === pag ? 'var(--jordyn-primary)' : '#fff', color: n === pag ? '#fff' : 'var(--jordyn-text)' }}>
                  {n}
                </button>
              </React.Fragment>
            ))}
          <button className="btn-jordyn-outline" onClick={() => setPagina(pag + 1)} disabled={pag === paginas} style={{ fontSize:'.78rem', padding:'6px 12px' }}>
            Siguiente<i className="bi bi-chevron-right ms-1"></i>
          </button>
          <span style={{ fontSize:'.72rem', color:'var(--jordyn-muted)', marginLeft:6 }}>
            {(pag - 1) * POR_PAGINA + 1}–{Math.min(pag * POR_PAGINA, totalItems)} de {totalItems}
          </span>
        </nav>
      )}

      {selR && (
        <ModalReserva
          reserva={selR}
          hermanas={selHerm}
          onClose={() => { setSelR(null); setSelHerm([]); }}
          onAccion={handleAccion}
          saving={saving}
          tasas={tasas}
        />
      )}
    </Layout>
  );
}