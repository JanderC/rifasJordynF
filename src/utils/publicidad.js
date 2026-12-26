/* ============================================================
   publicidad.js — Foto o video de la publicidad a los vendedores
   Las fotos van a Cloudinary; los videos, al disco del servidor, que los
   convierte a MP4 para que abran en cualquier teléfono (se sube, se espera
   a que esté listo y se obtiene su dirección).
   ============================================================ */
import API from '../services/api';

export const ACEPTA = 'image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/*';
const MAX_FOTO_MB  = 8;
const MAX_VIDEO_MB = 100;
const RE_VIDEO = /\/api\/videos\/[a-f0-9]{32}\.mp4$/;

export const esVideo = (url) => RE_VIDEO.test(String(url || ''));
// La foto que representa a la publicidad: la portada si es un video, ella misma si es una foto
export const portadaDe = (url) => (esVideo(url) ? url.replace(/\.mp4$/, '.jpg') : url);
// Al revés: el video de una portada (cualquier otra foto queda igual). Cuando la principal de la rifa es
// un video se guarda su portada: el panel, la tablita y WhatsApp siguen usando una foto, y la página
// del cliente saca de ahí el video.
export const videoDe = (url) => String(url || '').replace(/(\/api\/videos\/[a-f0-9]{32})\.jpg$/, '$1.mp4');

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// onAvance(texto): "Subiendo 45%" / "Preparando…". Devuelve la dirección; si falla, Error con el motivo.
export async function subirPublicidad(archivo, onAvance = () => {}) {
  const video = archivo.type.startsWith('video/') || /\.(mp4|mov|m4v)$/i.test(archivo.name);
  if (!video && !archivo.type.startsWith('image/')) throw new Error('El archivo debe ser una foto o un video');
  const max = video ? MAX_VIDEO_MB : MAX_FOTO_MB;
  if (archivo.size > max * 1024 * 1024) throw new Error(`${video ? 'El video' : 'La foto'} pesa más de ${max}MB`);
  const motivo = (e) => new Error(e.response?.data?.error || `No se pudo subir ${video ? 'el video' : 'la foto'}`);
  const fd = new FormData();
  if (!video) {
    fd.append('imagen', archivo);
    try { return (await API.post('/upload/decoracion', fd)).data.url; } catch (e) { throw motivo(e); }
  }
  fd.append('video', archivo);
  let id;
  try {
    id = (await API.post('/videos', fd, {
      onUploadProgress: (p) => { if (p.total) onAvance(p.loaded < p.total ? `Subiendo ${Math.round((p.loaded / p.total) * 100)}%` : 'Preparando…'); },
    })).data.id;
  } catch (e) { throw motivo(e); }
  onAvance('Preparando…');
  let fallos = 0;
  for (;;) {
    await esperar(1500);
    let r;
    try { r = (await API.get(`/videos/estado/${id}`)).data; fallos = 0; }
    catch (e) {
      // Un corte de internet no cancela nada: el servidor lo sigue preparando
      if (e.response?.status === 404 || (fallos += 1) >= 10) throw motivo(e);
      continue;
    }
    if (r.estado === 'listo') return r.url;
    if (r.estado === 'error') throw new Error(r.error);
  }
}
