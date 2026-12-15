// ============================================================
//  AvisoPlan.jsx — Aviso del plan contratado
//  Sale donde se hacen envíos masivos (cartera, vendedores, recordatorios)
//  cuando el plan no los permite o ya se llegó al tope del día, y en la
//  conexión de WhatsApp cuando el plan no incluye WhatsApp (tipo="whatsapp").
//  El plan lo cambia el administrador del sistema (no se cambia desde aquí).
// ============================================================
import React, { useEffect, useState } from 'react';
import API from '../services/api';

// Una sola consulta por carga de página, compartida por todos los avisos
let pedido = null;
export function usePlan() {
  const [plan, setPlan] = useState(null);
  useEffect(() => {
    let vivo = true;
    if (!pedido) pedido = API.get('/plan').then((r) => r.data).catch(() => { pedido = null; return null; });
    pedido.then((p) => { if (vivo) setPlan(p); });
    return () => { vivo = false; };
  }, []);
  return plan;
}

export default function AvisoPlan({ tipo = 'mensajes', style }) {
  const plan = usePlan();
  if (!plan) return null;
  const sinWhatsApp = plan.whatsapp === false;
  const sinMensajes = sinWhatsApp || plan.bloqueado || plan.usados_hoy >= plan.masivosDia;
  const sinSesiones = sinWhatsApp || plan.sesiones < 2;
  if (tipo === 'mensajes' && !sinMensajes) return null;
  if (tipo === 'sesiones' && !sinSesiones) return null;
  if (tipo === 'whatsapp' && !sinWhatsApp) return null;
  const titulo = sinWhatsApp
    ? 'No se pueden enviar mensajes hasta actualizar tu plan'
    : tipo === 'sesiones' ? 'Tu plan incluye 1 sesión vinculada' : 'Límite de mensajes alcanzado';

  return (
    <div role="alert" style={{
      display: 'flex', gap: 12, alignItems: 'flex-start', padding: '12px 14px', borderRadius: 12, marginBottom: 14,
      background: 'linear-gradient(135deg, rgba(229,72,77,.10), rgba(240,165,0,.08))', border: '1.5px solid rgba(229,72,77,.35)', ...style,
    }}>
      <i className="bi bi-lock-fill" style={{ color: '#e5484d', fontSize: '1.25rem', lineHeight: 1 }}></i>
      <div style={{ fontSize: '.8rem', color: 'var(--jordyn-text)', lineHeight: 1.5 }}>
        <div style={{ fontWeight: 900, fontSize: '.88rem', color: '#c62828' }}>
          {titulo}
        </div>
        <div><b>Actualiza tu plan</b> y obtienes:</div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 4, fontWeight: 700 }}>
          <span><i className="bi bi-send-check-fill me-1" style={{ color: 'var(--jordyn-primary)' }}></i>500 mensajes diarios</span>
          <span><i className="bi bi-phone-fill me-1" style={{ color: 'var(--jordyn-primary)' }}></i>3 sesiones vinculadas</span>
          <span><i className="bi bi-cloud-check-fill me-1" style={{ color: 'var(--jordyn-primary)' }}></i>Respaldo de mensajes</span>
        </div>
        <div style={{ fontSize: '.72rem', color: 'var(--jordyn-muted)', marginTop: 4 }}>
          Plan actual: {plan.nombre}. Para actualizarlo, comunícate con el administrador del sistema.
        </div>
      </div>
    </div>
  );
}
