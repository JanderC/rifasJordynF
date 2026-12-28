import { nombreTicket, telefonoTicket, ajustarTexto } from './datosTicket';
import { colillaDe } from './colillas';

test('la colilla sale del fondo y sigue a la imagen si la mueven', () => {
  const src = 'https://res.cloudinary.com/x/image/upload/v1/rifas-jordyn/gt2ftdnyo2o9alh66uii.jpg';
  const logo = { src: 'https://x/logo.jpg', x: 0, y: 0, width: 50, height: 50 };
  const c = colillaDe([logo, { src, x: 36, y: 12, width: 732, height: 316 }]);
  expect(c).toEqual({ pt: 13, positions: { clienteNombre: { x: 56, y: 276, rotation: -90 }, clienteTel: { x: 90, y: 276, rotation: -90 } } });
  expect(colillaDe([{ src, x: 46, y: 22, width: 732, height: 316 }]).positions.clienteNombre).toMatchObject({ x: 66, y: 286 });
  expect(colillaDe([logo])).toBe(null);
  expect(colillaDe(undefined)).toBe(null);
});

test('nombre con mayúscula inicial y sin espacios de más', () => {
  expect(nombreTicket('  hebert   VILLAMIZAR ')).toBe('Hebert Villamizar');
  expect(nombreTicket('ñoño pérez-ávila')).toBe('Ñoño Pérez-Ávila');
  expect(nombreTicket(null)).toBe('');
});

test('teléfono según el país', () => {
  expect(telefonoTicket('+584141234567')).toBe('0414-1234567');
  expect(telefonoTicket('+5804141234567')).toBe('0414-1234567');
  expect(telefonoTicket('04141234567')).toBe('0414-1234567');
  expect(telefonoTicket('+573001234567')).toBe('+57 300 1234567');
  expect(telefonoTicket('+17275551234')).toBe('+1 727 555 1234');
  expect(telefonoTicket('+56912345678')).toBe('+56912345678');
  expect(telefonoTicket('')).toBe('');
});

test('el texto largo se achica y, si no cabe, se corta', () => {
  const medir = (t, px) => t.length * px * 0.5;
  expect(ajustarTexto('Ana', 20, 100, medir)).toMatchObject({ texto: 'Ana', estilo: { fontSize: 20, lineHeight: '20px' } });
  const medio = ajustarTexto('Hebert Villamizar', 20, 100, medir);
  expect(medio.texto).toBe('Hebert Villamizar');
  expect(medir(medio.texto, medio.estilo.fontSize)).toBeLessThanOrEqual(100);
  const largo = ajustarTexto('x'.repeat(80), 20, 100, medir);
  expect(largo.estilo.fontSize).toBe(8);
  expect(largo.texto.endsWith('…')).toBe(true);
  expect(medir(largo.texto, 8)).toBeLessThanOrEqual(100);
});
