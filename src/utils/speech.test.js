import { speakable, cortarFrases, Speaker } from './speech';

test('montos y números se dicen con palabras', () => {
  expect(speakable('US$ 50')).toBe('50 dólares');
  expect(speakable('Son $50 USD.')).toBe('Son 50 dólares.');
  expect(speakable('Bs 1.200')).toBe('1.200 bolívares');
  expect(speakable('Bs. 55.899,50 hoy')).toBe('55.899,50 bolívares hoy');
  expect(speakable('El #45 cuesta $20.000,00')).toBe('El número 45 cuesta 20.000 pesos');
  expect(speakable('Pagó 100 USD, y ya.')).toBe('Pagó 100 dólares, y ya.');
});

test('quita formato, tablas, viñetas y emojis', () => {
  expect(speakable('## Hola\n- **Ana** 🍀\n- `Luis`')).toBe('Hola\nAna\nLuis');
  expect(speakable('| Rifa | Total |\n|---|---|\n| Fresa | 5 |')).toBe('Rifa, Total.\nFresa, 5.');
  expect(speakable('[ver](https://x.com) https://y.com')).toBe('ver el enlace');
});

test('corta por frases sin partir montos ni horas', () => {
  const r = cortarFrases('Vendiste 50.000 pesos hoy. Juega a las 7 p. m. del lunes. Fal');
  expect(r.frases.map((f) => f.trim())).toEqual(['Vendiste 50.000 pesos hoy.', 'Juega a las 7 p. m. del lunes.']);
  expect(r.resto.trim()).toBe('Fal');
  expect(cortarFrases('Van 50.').frases).toEqual([]);
  expect(cortarFrases('Van 50.', true).frases).toEqual(['Van 50.']);
});

test('sin voz en el navegador igual avisa que terminó', () => {
  const fin = jest.fn();
  const s = new Speaker(); s.push('Hola. '); s.finish(fin);
  expect(fin).toHaveBeenCalledTimes(1);
});
