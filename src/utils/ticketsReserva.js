import API from '../services/api';
import { generarImagenTicketTemplate, resolverPlantillaParaRifa } from './ticketImageHelper';

// Genera la foto del ticket de cada número (con la plantilla de la rifa) y la sube.
// Devuelve [{ numero, url }]; lanza si alguna no se pudo, para no aprobar a medias.
export async function prepararTickets({ rifa_id: rifaId, referencia, numeros, cliente }) {
  const { data: rifa } = await API.get(`/rifas/${rifaId}`);
  const plantilla = await resolverPlantillaParaRifa(rifa);
  const tickets = [];
  for (const numero of numeros) {
    const imagen = await generarImagenTicketTemplate({ rifa, numero, plantilla, cliente });
    if (!imagen) throw new Error(`No se pudo generar el ticket del número ${numero}.`);
    const fd = new FormData();
    fd.append('ticket', await (await fetch(imagen)).blob(), `ticket-${referencia}-${numero}.png`);
    const { data } = await API.post('/upload/ticket', fd);
    if (!data?.url) throw new Error(`No se pudo subir el ticket del número ${numero}.`);
    tickets.push({ numero, url: data.url });
  }
  return tickets;
}
