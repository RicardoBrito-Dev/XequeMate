// Pix "copia e cola" (BR Code estático): chave, valor e identificação da cobrança

export function crc16(text) {
  let c = 0xffff;
  for (let i = 0; i < text.length; i += 1) {
    c ^= text.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1;
    c &= 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, '0');
}

const field = (id, value) => `${id}${String(value.length).padStart(2, '0')}${value}`;

// Nome e cidade do Pix aceitam só letras sem acento, números e espaço
const plain = (s, max) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

export function pixPayload({ key, name, city, amount, txid }) {
  const account = field('00', 'br.gov.bcb.pix') + field('01', normalizePixKey(key));
  const id = plain(txid, 25).replace(/ /g, '') || '***';
  let p =
    field('00', '01') +
    field('01', '11') +
    field('26', account) +
    field('52', '0000') +
    field('53', '986') +
    (Number(amount) > 0 ? field('54', Number(amount).toFixed(2)) : '') +
    field('58', 'BR') +
    field('59', plain(name, 25) || 'ESTUDIO') +
    field('60', plain(city, 15) || 'SAO PAULO') +
    field('62', field('05', id)) +
    '6304';
  return p + crc16(p);
}

const cpfOk = (d) => {
  if (!/^\d{11}$/.test(d) || /^(\d)\1+$/.test(d)) return false;
  const dv = (n) => {
    let sum = 0;
    for (let i = 0; i < n; i += 1) sum += Number(d[i]) * (n + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
};

// Deixa a chave do jeito que o Pix espera: CPF/CNPJ só com números, e-mail em minúsculas,
// celular com +55 (mesmo se a pessoa digitou sem), chave aleatória como está
export function normalizePixKey(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (v.includes('@')) return v.toLowerCase();
  if (/^[\d.\-/\s()+]+$/.test(v)) {
    const digits = v.replace(/\D/g, '');
    if (v.startsWith('+')) return `+${digits}`;
    if (digits.length === 14) return digits; // CNPJ
    if (digits.length === 11 && cpfOk(digits)) return digits; // CPF
    if (/^55\d{10,11}$/.test(digits)) return `+${digits}`;
    if (/^\d{10,11}$/.test(digits)) return `+55${digits}`; // celular sem +55
    return digits;
  }
  return v;
}
