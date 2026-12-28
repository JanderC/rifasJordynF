// ============================================================
//  speech.js — Voz del asistente del panel (gratis, del navegador)
//   • escuchar: Web Speech API (Chrome, Edge, Safari; Firefox no la tiene)
//   • hablar: speechSynthesis, frase por frase mientras llega la respuesta
// ============================================================
const w = typeof window !== 'undefined' ? window : {};
const Reconocedor = w.SpeechRecognition || w.webkitSpeechRecognition;

export const canListen = () => !!Reconocedor;
export const canSpeak = () => !!(w.speechSynthesis && w.SpeechSynthesisUtterance);

const ERRORES = {
  'not-allowed': 'No tengo permiso para usar el micrófono. Actívalo en el candado de la barra de direcciones y recarga.',
  'service-not-allowed': 'El dictado está desactivado en este equipo. En iPhone: Ajustes → General → Teclado → Activar dictado.',
  'audio-capture': 'No encuentro ningún micrófono conectado.',
  'no-speech': 'No te escuché. Toca el círculo y habla de nuevo.',
  network: 'El dictado necesita internet. Revisa la conexión.',
  'language-not-supported': 'Este navegador no reconoce español.',
};

// Escucha una frase. Devuelve { stop (termina y entrega lo dicho), abort (descarta) }.
export function listen({ onInterim, onFinal, onError }) {
  if (!Reconocedor) { onError?.('Este navegador no permite dictar. Usa Chrome, Edge o Safari.', 'unsupported'); return null; }
  const rec = new Reconocedor();
  rec.lang = 'es-VE';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let texto = '', fallo = null, cerrado = false;

  rec.onresult = (e) => {
    texto = Array.from(e.results).map((r) => r[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
    if (!cerrado) onInterim?.(texto);
  };
  rec.onerror = (e) => { fallo = e.error; };
  // Se entrega al terminar y no con isFinal: Safari a veces nunca marca el resultado como final
  rec.onend = () => {
    if (cerrado) return;
    cerrado = true;
    if (texto && (!fallo || fallo === 'no-speech')) onFinal?.(texto);
    else if (fallo === 'aborted') onError?.('', 'aborted');
    else onError?.(ERRORES[fallo || 'no-speech'] || 'No pude escucharte. Intenta de nuevo.', fallo || 'no-speech');
  };
  try { rec.start(); } catch { cerrado = true; onError?.('El micrófono está ocupado. Intenta de nuevo.', 'busy'); return null; }
  return {
    stop: () => { try { rec.stop(); } catch { /* ya terminó */ } },
    abort: () => { cerrado = true; try { rec.abort(); } catch { /* ya terminó */ } },
  };
}

// ── De texto escrito a texto hablado ─────────────────────────
const N = '(\\d(?:[\\d.,]*\\d)?)';
const REGLAS = [
  [new RegExp(`(?:US\\$|USD\\s*\\$?)\\s*${N}`, 'gi'), '$1 dólares'],
  [new RegExp(`\\$?\\s*${N}\\s*(?:USD|US\\$)`, 'gi'), ' $1 dólares'],
  [new RegExp(`(?:COP\\s*\\$?|\\$)\\s*${N}(?:\\s*COP)?`, 'gi'), '$1 pesos'],
  [new RegExp(`${N}\\s*COP\\b`, 'gi'), '$1 pesos'],
  [new RegExp(`\\bBs\\.?\\s*${N}`, 'gi'), '$1 bolívares'],
  [new RegExp(`${N}\\s*Bs\\b\\.?`, 'gi'), '$1 bolívares'],
  [/#\s*(\d+)/g, 'número $1'],
  [/(\d),00(?!\d)/g, '$1'],
];

export function speakable(texto) {
  let t = String(texto || '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'el enlace');
  t = t.split('\n').map((l) => {
    if (/^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/.test(l)) return '';                        // separador de tabla o línea
    if (/^\s*\|/.test(l)) return `${l.split('|').map((c) => c.trim()).filter(Boolean).join(', ')}.`;
    return l.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s*(?:[-*•]|\d{1,2}[.)])\s+/, '').replace(/^\s*>\s?/, '');
  }).join('\n');
  t = t.replace(/\*\*|__|`|~~/g, '').replace(/(^|\s)[*_](\S[^*_]*)[*_](?=\W|$)/g, '$1$2');
  t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu, '');
  for (const [re, por] of REGLAS) t = t.replace(re, por);
  return t.replace(/\b([ap])\.\s?m\./gi, '$1m').replace(/[ \t]+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').replace(/ *\n\s*/g, '\n').trim();
}

// Ajustes de pronunciación: "50.000" se lee "cincuenta punto cero" en algunas voces,
// y el número "045" debe sonar "cero 45"
const pronunciar = (t) => t
  .replace(/\d{1,3}(?:\.\d{3})+/g, (n) => n.replace(/\./g, ''))
  .replace(/(^|[^\d:.,/-])(0{1,3})(\d{0,3})(?![\d:/])/g, (m, antes, ceros, resto) => `${antes}${'cero '.repeat(ceros.length)}${resto}`)
  .replace(/ {2,}/g, ' ');

function mejorVoz() {
  const voces = (w.speechSynthesis?.getVoices() || []).filter((v) => /^es/i.test(v.lang));
  const lugar = ['es-ve', 'es-us', 'es-mx', 'es-419', 'es-co'];
  const puntos = (v) => {
    const i = lugar.indexOf(v.lang.toLowerCase().replace('_', '-'));
    return (/natural|google|neural|premium|enhanced|mejorada/i.test(v.name) ? 10 : 0) + (i >= 0 ? 6 - i : 0) + (v.localService ? 0 : 1);
  };
  return voces.sort((a, b) => puntos(b) - puntos(a))[0] || null;
}

// Corta en frases completas. El punto de "50.000" o de "p. m." no termina una frase.
export function cortarFrases(buf, final = false) {
  const frases = [];
  let ini = 0;
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    const fin = c === '\n' || (/[.!?…]/.test(c) && /\s/.test(buf[i + 1] || '') && !/(^|\s)[a-zA-Z]$/.test(buf.slice(Math.max(0, i - 2), i)));
    if (fin) { frases.push(buf.slice(ini, i + 1)); ini = i + 1; }
  }
  if (final && ini < buf.length) { frases.push(buf.slice(ini)); ini = buf.length; }
  return { frases: frases.filter((f) => f.trim()), resto: buf.slice(ini) };
}

// Chrome corta las frases muy largas: se parten en comas o espacios
const partir = (t) => t.match(/.{1,200}(?:[,;:\s]|$)|.{1,200}/gs) || [];

export class Speaker {
  constructor({ onStart } = {}) { this.onStart = onStart; this.reset(); }

  reset() { this.buf = ''; this.cola = []; this.actual = null; this.terminado = false; this.onIdle = null; clearTimeout(this.reloj); }

  // iOS solo deja hablar si la primera vez fue por un toque de la persona
  static unlock() {
    if (Speaker.listo || !canSpeak()) return;
    Speaker.listo = true;
    try { const u = new w.SpeechSynthesisUtterance(' '); u.volume = 0; u.lang = 'es-ES'; w.speechSynthesis.getVoices(); w.speechSynthesis.speak(u); } catch { /* sin voz */ }
  }

  push(delta) {
    const { frases, resto } = cortarFrases(this.buf + delta);
    this.buf = resto;
    this.encolar(frases);
  }

  finish(onIdle) {
    const { frases } = cortarFrases(this.buf, true);
    this.buf = ''; this.terminado = true; this.onIdle = onIdle;
    this.encolar(frases);
    this.siguiente();
  }

  stop() { this.reset(); if (canSpeak()) w.speechSynthesis.cancel(); }

  encolar(frases) {
    for (const f of frases) for (const t of partir(pronunciar(speakable(f)))) if (/[\p{L}\p{N}]/u.test(t)) this.cola.push(t.trim());
    this.siguiente();
  }

  siguiente() {
    if (this.actual) return;
    const t = this.cola.shift();
    if (t === undefined || !canSpeak()) {
      if (this.terminado && this.onIdle) { const f = this.onIdle; this.reset(); f(); }
      return;
    }
    const u = new w.SpeechSynthesisUtterance(t);
    const voz = mejorVoz();
    if (voz) u.voice = voz;
    u.lang = voz?.lang || 'es-US';
    u.rate = 1.05;
    this.actual = u;   // la referencia evita que Chrome la descarte y nunca avise que terminó
    const seguir = () => { if (this.actual !== u) return; clearTimeout(this.reloj); this.actual = null; this.siguiente(); };
    u.onend = seguir; u.onerror = seguir;
    // Si el navegador nunca avisa que terminó, no se queda pegado
    this.reloj = setTimeout(() => { if (this.actual === u) { w.speechSynthesis.cancel(); seguir(); } }, 6000 + t.length * 130);
    this.onStart?.();
    w.speechSynthesis.speak(u);
  }
}
