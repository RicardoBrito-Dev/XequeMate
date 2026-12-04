// Prévia em MP3 feita no navegador (decodifica o áudio e codifica com lamejs em um Worker).
// Só use em componentes de cliente.
import { registerPreview, startPreviewUpload } from '@/lib/actions/eps';

export const PREVIEW_KBPS = 128;
export const PREVIEW_RATE = 44100;

export async function decodeAudio(arrayBuffer) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  let ctx;
  try {
    ctx = new Ctx({ sampleRate: PREVIEW_RATE });
  } catch {
    ctx = new Ctx();
  }
  try {
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    ctx.close?.();
  }
}

// AudioBuffer -> Blob MP3 (estéreo ou mono)
export function encodeMp3(buf, { kbps = PREVIEW_KBPS, onProgress } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('/vendor/mp3-worker.js');
    const nch = Math.min(2, buf.numberOfChannels);
    const L = buf.getChannelData(0);
    const R = nch > 1 ? buf.getChannelData(1) : null;
    const STEP = 1152 * 40;
    let pos = 0;
    const fail = (e) => {
      worker.terminate();
      reject(e instanceof Error ? e : new Error(String(e)));
    };
    const send = () => {
      if (pos >= L.length) {
        worker.postMessage({ cmd: 'end' });
        return;
      }
      const end = Math.min(L.length, pos + STEP);
      worker.postMessage({ cmd: 'data', l: L.slice(pos, end), r: R ? R.slice(pos, end) : null });
      pos = end;
      onProgress?.(pos / L.length);
    };
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.error) fail(new Error(m.error));
      else if (m.ack) send();
      else if (m.done) {
        worker.terminate();
        resolve(new Blob(m.chunks, { type: 'audio/mpeg' }));
      }
    };
    worker.onerror = (e) => fail(new Error(e.message || 'Não consegui iniciar o conversor de MP3.'));
    worker.postMessage({ cmd: 'init', channels: nch, sampleRate: buf.sampleRate, kbps });
    send();
  });
}

// Vale a pena gerar prévia? Arquivos já pequenos em MP3 tocam bem como estão.
export function needsPreview(fileName, size) {
  const isMp3 = /\.mp3$/i.test(fileName || '');
  return !(isMp3 && size <= 12 * 1024 * 1024);
}

// Envia o MP3 para o link assinado
export function putBlob(url, blob) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`O armazenamento recusou a prévia (código ${x.status}).`)));
    x.onerror = () => reject(new Error('Falha ao enviar a prévia.'));
    x.send(blob);
  });
}

export const PREVIEW_MAX = 150 * 1024 * 1024; // acima disso o navegador pode ficar sem memória

// Codifica o áudio decodificado e guarda a prévia ao lado do original
export async function uploadPreview(versionId, buf, onProgress) {
  const s = await startPreviewUpload(versionId);
  if (s.error) throw new Error(s.error);
  const blob = await encodeMp3(buf, { onProgress });
  await putBlob(s.url, blob);
  const r = await registerPreview(versionId);
  if (r.error) throw new Error(r.error);
  return r.size;
}

// Para áudios que já estão no R2: baixa, converte e guarda a prévia
export async function buildPreviewFromStorage(versionId, url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Não consegui baixar o áudio.');
  const buf = await decodeAudio(await res.arrayBuffer());
  return uploadPreview(versionId, buf, onProgress);
}
