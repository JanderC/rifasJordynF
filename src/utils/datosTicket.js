// Datos del cliente que van escritos en la colilla del ticket.

// "hebert  VILLAMIZAR" → "Hebert Villamizar"
export function nombreTicket(nombre) {
  return String(nombre || '').trim().replace(/\s+/g, ' ').toLowerCase()
    .replace(/(^|[\s\-'’(])(\p{L})/gu, (_, antes, letra) => antes + letra.toUpperCase());
}

// Venezuela como se escribe allá (0414-1234567); los demás países con su código.
export function telefonoTicket(telefono) {
  const d = String(telefono || '').replace(/\D/g, '');
  if (!d) return '';
  const ve = d.match(/^(?:580?|0)([24]\d{2})(\d{7})$/);
  if (ve) return `0${ve[1]}-${ve[2]}`;
  const co = d.match(/^57(3\d{2})(\d{7})$/);
  if (co) return `+57 ${co[1]} ${co[2]}`;
  const us = d.match(/^1(\d{3})(\d{3})(\d{4})$/);
  if (us) return `+1 ${us[1]} ${us[2]} ${us[3]}`;
  return d.length > 10 ? `+${d}` : d;
}

const FUENTE = 'Arial, Helvetica, sans-serif';
const MIN_PX = 8;
let _ctx = null;
const anchoTexto = (texto, px) => {
  if (!_ctx) _ctx = document.createElement('canvas').getContext('2d');
  _ctx.font = `700 ${px}px ${FUENTE}`;
  return _ctx.measureText(texto).width;
};

// Achica la letra para que el texto quepa en `largo`; si ni así cabe, lo corta con "…".
// El alto de línea queda fijo para que el texto no se corra del centro del recuadro.
export function ajustarTexto(texto, px, largo, medir = anchoTexto) {
  let tam = px;
  while (tam > MIN_PX && medir(texto, tam) > largo) tam -= 0.5;
  let t = texto;
  while (t.length > 1 && medir(t, tam) > largo) t = `${t.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
  return { texto: t, estilo: { fontFamily: FUENTE, fontWeight: 700, fontSize: tam, lineHeight: `${px}px` } };
}
