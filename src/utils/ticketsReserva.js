import API from '../services/api';
import { generarImagenTicketTemplate, resolverPlantillaParaRifa } from './ticketImageHelper';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const PAUSAS = [1000, 2500];   // entre un intento de subida y el siguiente

// Sube la foto de un ticket y devuelve su URL, o null si no se pudo. Con mala señal
// la subida se corta: se intenta 3 veces antes de rendirse.
export async function subirTicket(imagen, nombre) {
  const blob = await (await fetch(imagen)).blob();
  for (let i = 0; i <= PAUSAS.length; i++) {
    try {
      const fd = new FormData();
      fd.append('ticket', blob, nombre);
      const { data } = await API.post('/upload/ticket', fd, { timeout: 45000 });
      if (data?.url) return data.url;
    } catch (e) {
      console.warn(`[Ticket] No se pudo subir ${nombre} (intento ${i + 1}):`, e.message);
      if (e.response?.status >= 400 && e.response.status < 500) return null;
    }
    if (i < PAUSAS.length) await esperar(PAUSAS[i]);
  }
  return null;
}

// Foto y enlace del ticket de cada número: { fotos: [{ numero, imagen, url }], faltan: [numero] }.
// `listas` (objeto por número) guarda lo que ya salió bien, para que otro intento haga solo lo que falta.
export async function fotosDeTickets({ rifa, plantilla, numeros, cliente, referencia, listas = {}, onProgreso }) {
  for (let i = 0; i < numeros.length; i++) {
    const numero = numeros[i];
    const foto = listas[numero] || (listas[numero] = { numero, imagen: null, url: null });
    if (foto.url) continue;
    onProgreso?.(i + 1, numeros.length);
    if (!foto.imagen) {
      const generar = () => generarImagenTicketTemplate({ rifa, numero, plantilla, cliente });
      foto.imagen = await generar() || await generar();
    }
    if (foto.imagen) foto.url = await subirTicket(foto.imagen, `ticket-${referencia}-${numero}.jpg`);
  }
  const fotos = numeros.map((n) => listas[n]);
  return { fotos, faltan: fotos.filter((f) => !f.url).map((f) => f.numero) };
}

// Fotos de los tickets de una reserva a partir de su rifa. Devuelve [{ numero, url }];
// lanza si alguna no se pudo, para no aprobar a medias.
export async function prepararTickets({ rifa_id: rifaId, referencia, numeros, cliente }) {
  const { data: rifa } = await API.get(`/rifas/${rifaId}`);
  const plantilla = await resolverPlantillaParaRifa(rifa);
  const { fotos, faltan } = await fotosDeTickets({ rifa, plantilla, numeros, cliente, referencia });
  if (faltan.length) throw new Error(`No se pudo subir la foto del ticket ${faltan.join(', ')}. Revisa la señal e intenta de nuevo.`);
  return fotos.map(({ numero, url }) => ({ numero, url }));
}
