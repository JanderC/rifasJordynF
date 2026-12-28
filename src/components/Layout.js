import React, { Suspense, lazy } from 'react';
import Sidebar from './Sidebar';
import { useAuth } from '../context/AuthContext';

// Asistente de voz: solo el dueño y solo dentro del panel. Va en un archivo aparte, así la
// página del cliente no lo descarga; si no carga, el panel sigue igual.
const AsistenteVoz = lazy(() => import('./AsistenteVoz').catch(() => ({ default: () => null })));

export default function Layout({ children, title }) {
  const { user } = useAuth();
  return (
    <div style={{ display: 'flex', minHeight: '100vh', height: '100%', width: '100%', background: 'var(--jordyn-black)' }}>
      <Sidebar />
      <main className="jd-main fade-in">
        {title && (
          <div className="jd-page-header">
            <h2 className="jd-page-title">{title}</h2>
          </div>
        )}
        {children}
      </main>
      {user?.rol === 'dueno' && <Suspense fallback={null}><AsistenteVoz usuarioId={user.id} /></Suspense>}
    </div>
  );
}