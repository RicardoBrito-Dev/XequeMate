import crypto from 'node:crypto';

// Armazenamento de áudio no Cloudflare R2 (compatível com S3).
// Links assinados: o navegador envia e baixa direto do R2, sem passar pelo site.
// Sem bibliotecas externas: a assinatura (AWS Signature V4) é feita aqui.

const clean = (v) => String(v || '').trim().replace(/^["']|["']$/g, '');

export function r2Config() {
  const account = clean(process.env.R2_ACCOUNT_ID);
  const accessKey = clean(process.env.R2_ACCESS_KEY_ID);
  const secretKey = clean(process.env.R2_SECRET_ACCESS_KEY);
  const bucket = clean(process.env.R2_BUCKET);
  if (!account || !accessKey || !secretKey || !bucket) return null;
  return { account, accessKey, secretKey, bucket };
}

export const r2Ready = () => Boolean(r2Config());

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data, 'utf8').digest();
const sha = (data) => crypto.createHash('sha256').update(data, 'utf8').digest('hex');

// Gera um link assinado (válido por "expires" segundos)
export function presign({ method, host, path, query = {}, accessKey, secretKey, region = 'auto', service = 's3', expires = 900, now = new Date() }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const params = {
    ...query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKey}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  };
  const canonicalQuery = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`)
    .join('&');
  const canonicalPath = path.split('/').map(enc).join('/');
  const canonical = [method, canonicalPath, canonicalQuery, `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha(canonical)].join('\n');
  const kDate = hmac('AWS4' + secretKey, day);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(toSign, 'utf8').digest('hex');
  return `https://${host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function target(key) {
  const c = r2Config();
  if (!c) throw new Error('O armazenamento de áudio (R2) ainda não está configurado.');
  return { c, host: `${c.account}.r2.cloudflarestorage.com`, path: `/${c.bucket}/${key}` };
}

// Link para o navegador enviar o arquivo (PUT)
export function signedPutUrl(key, expires = 1800) {
  const { c, host, path } = target(key);
  return presign({ method: 'PUT', host, path, accessKey: c.accessKey, secretKey: c.secretKey, expires });
}

// Link para tocar ou baixar o arquivo (GET)
// stable: o link só muda a cada hora, então o navegador guarda a imagem em cache
export function signedGetUrl(key, { expires = 3600, download = '', stable = false } = {}) {
  const { c, host, path } = target(key);
  const query = download ? { 'response-content-disposition': `attachment; filename="${download.replace(/["\\\r\n]/g, '_')}"` } : {};
  const now = stable ? new Date(Math.floor(Date.now() / 3600000) * 3600000) : new Date();
  return presign({ method: 'GET', host, path, query, accessKey: c.accessKey, secretKey: c.secretKey, expires: stable ? 7200 : expires, now });
}

// Confere se o arquivo chegou ao R2 e qual o tamanho dele
export async function headObject(key) {
  const { c, host, path } = target(key);
  const url = presign({ method: 'HEAD', host, path, accessKey: c.accessKey, secretKey: c.secretKey, expires: 120 });
  const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
  if (!res.ok) return { ok: false, size: 0 };
  return { ok: true, size: Number(res.headers.get('content-length') || 0) };
}

// Guarda um JSON pequeno (forma de onda)
export async function putJson(key, value) {
  const { c, host, path } = target(key);
  const url = presign({ method: 'PUT', host, path, accessKey: c.accessKey, secretKey: c.secretKey, expires: 120 });
  const res = await fetch(url, { method: 'PUT', body: JSON.stringify(value), headers: { 'content-type': 'application/json' }, cache: 'no-store' });
  return res.ok;
}

// Lê um JSON pequeno (null se não existir)
export async function getJson(key) {
  try {
    const { c, host, path } = target(key);
    const url = presign({ method: 'GET', host, path, accessKey: c.accessKey, secretKey: c.secretKey, expires: 120 });
    const res = await fetch(url, { cache: 'no-store' });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export const peaksKey = (key) => `${key}.peaks`;
export const previewKey = (key) => `${key}.preview.mp3`;
const isSide = (k) => k.endsWith('.peaks') || k.endsWith('.preview.mp3');

// Apaga arquivos (sem travar se algum falhar); apaga também a forma de onda e a prévia MP3 de cada áudio
export async function deleteObjects(input) {
  const keys = [...new Set(input.flatMap((k) => (k && !isSide(k) ? [k, peaksKey(k), previewKey(k)] : [k])))];
  await Promise.all(
    keys.map(async (key) => {
      try {
        const { c, host, path } = target(key);
        const url = presign({ method: 'DELETE', host, path, accessKey: c.accessKey, secretKey: c.secretKey, expires: 120 });
        await fetch(url, { method: 'DELETE', cache: 'no-store' });
      } catch (e) {
        console.error('[r2] não consegui apagar', key, e?.message || e);
      }
    })
  );
}
