// ISRC: 2 letras (país) + 3 letras/números (quem registra) + 2 números (ano) + 5 números
export function normalizeIsrc(v) {
  return String(v || '').toUpperCase().replace(/[\s.-]/g, '');
}
export const isValidIsrc = (v) => /^[A-Z]{2}[A-Z0-9]{3}[0-9]{2}[0-9]{5}$/.test(v);
export function fmtIsrc(v) {
  const s = normalizeIsrc(v);
  return isValidIsrc(s) ? `${s.slice(0, 2)}-${s.slice(2, 5)}-${s.slice(5, 7)}-${s.slice(7)}` : s;
}

// UPC (12) / EAN (13): confere o dígito verificador
export function normalizeUpc(v) {
  return String(v || '').replace(/[\s.-]/g, '');
}
export function isValidUpc(v) {
  if (!/^\d{12,13}$/.test(v)) return false;
  const d = v.split('').map(Number);
  const check = d.pop();
  let sum = 0;
  for (let i = 0; i < d.length; i += 1) sum += d[d.length - 1 - i] * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === check;
}
