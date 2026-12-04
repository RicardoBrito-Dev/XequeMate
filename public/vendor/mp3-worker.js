/* Codifica MP3 fora da tela principal (usa lamejs, LGPL, arquivo separado e sem alterações). */
importScripts('/vendor/lame.min.js');

let enc = null;
let out = [];

const toI16 = (f) => {
  const o = new Int16Array(f.length);
  for (let i = 0; i < f.length; i += 1) {
    const s = f[i] < -1 ? -1 : f[i] > 1 ? 1 : f[i];
    o[i] = s < 0 ? s * 32768 : s * 32767;
  }
  return o;
};
const keep = (b) => {
  if (b && b.length) out.push(new Uint8Array(b.buffer, b.byteOffset, b.length).slice());
};

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.cmd === 'init') {
      enc = new self.lamejs.Mp3Encoder(m.channels, m.sampleRate, m.kbps);
      out = [];
    } else if (m.cmd === 'data') {
      const l = toI16(m.l);
      keep(m.r ? enc.encodeBuffer(l, toI16(m.r)) : enc.encodeBuffer(l));
      self.postMessage({ ack: true });
    } else if (m.cmd === 'end') {
      keep(enc.flush());
      const chunks = out;
      out = [];
      enc = null;
      self.postMessage({ done: true, chunks }, chunks.map((c) => c.buffer));
    }
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) });
  }
};
