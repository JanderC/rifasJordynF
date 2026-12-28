// Dónde van el nombre y el teléfono del cliente en la colilla de cada fondo de ticket.
// Los recuadros vienen pintados en la imagen, así que se midieron una vez por imagen.
// Si en el editor se mueve el texto, manda la posición guardada en la plantilla.
// fondo: [x, y, ancho, alto de la imagen al medir, letra (pt), x nombre, x teléfono, y donde empieza]
const COLILLAS = {
  'roczani4ilymcwo7i8yq': [35, 6, 723, 335, 15, 59, 110, 314], // 500$ DOLARES (RUBIO)
  'vptd0w7qb9raina8jy8a': [45, 4, 713, 339, 15, 71, 126, 307], // 2 MILLONES DE PESOS (SAN CRISTOBAL)
  'jxkcnewqs060e3ixe6st': [26, 9, 740, 326, 15, 48, 90, 295], // RIFA DEL CARRO
  'gt2ftdnyo2o9alh66uii': [36, 12, 732, 316, 13, 56, 90, 276], // TOYOTA COROLLA
  'lmdbeojnz0ip29d1hrqb': [54, 13, 688, 314, 13, 80, 112, 267], // 4 MILLONES DE PESOS (SAN CRISTOBAL)
  'j9u2l6ulhsquknnsfk34': [61, 12, 681, 313, 13, 86, 118, 264], // 1,000$ DOLARES (RUBIO)
  'ye8ejlqmf43ujjpudxyf': [53, 12, 702, 320, 13, 82, 114, 276], // TICKET DE RIFA YORMI Y JORDYN
  's4uenjhgy9j48vx4qv5e': [50, 12, 704, 315, 13, 81, 112, 268], // TICKET DE MOTO
  'bzm1rp3q5zqtmajiemux': [33, 18, 720, 303, 15, 70, 113, 272], // 500$ DOLARES (RUBIO) (copia)
  'jwkfctpmfx2fysxajjke': [2, 9, 774, 332, 15, 50, 89, 304], // EL FRESA
  'nzq5l3lenarfc7nrgwai': [21, 13, 726, 306, 12, 58, 104, 200], // TICKET DE AVEO
  'ox8tbxyru5pgi6kgf9wk': [38, 10, 715, 307, 12, 58, 104, 192], // 3 PREMIOS (SAN CRISTOBAL)
  'sbbfptby136xnubfxpjp': [28, 18, 717, 296, 12, 60, 123, 206], // RIFA YORMI
  'gjdefa0x4nziszcu3gqm': [42, 16, 706, 310, 12, 63, 106, 219], // RIFA DE LUIS
  'zaq6kmrnsyebyk54qh4w': [29, 9, 716, 314, 12, 52, 98, 205], // RIFAS TERMINALES
  'k3brllfs3gzyivow9lae': [40, 15, 723, 309, 12, 67, 122, 217], // TICKET DE MOTO
  'm8bhlbeexh3zskog4wbw': [38, 11, 724, 314, 14, 77, 146, 278], // 20 MILLONES DE PESOS
  'azwbafkhnoon6n2kpyoh': [20, 5, 746, 329, 15, 72, 105, 280], // OTROS
};

const nombreArchivo = (src) => String(src || '').split('/').pop().split('.')[0];

// Devuelve { pt, positions } o null si el fondo no está medido. Sigue a la imagen
// si en la plantilla la movieron o le cambiaron el tamaño.
export function colillaDe(imagenes) {
  const img = (imagenes || []).find((i) => COLILLAS[nombreArchivo(i.src)]);
  if (!img) return null;
  const [ix, iy, iw, ih, pt, xNombre, xTel, y] = COLILLAS[nombreArchivo(img.src)];
  const kx = img.width / iw, ky = img.height / ih;
  const punto = (x) => ({ x: Math.round(img.x + (x - ix) * kx), y: Math.round(img.y + (y - iy) * ky), rotation: -90 });
  return { pt, positions: { clienteNombre: punto(xNombre), clienteTel: punto(xTel) } };
}
