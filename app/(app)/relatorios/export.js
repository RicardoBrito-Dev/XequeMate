'use client';

// Baixa a tabela como CSV (separador ; e BOM, abre direto no Excel em português)
export default function ExportCsv({ rows, name }) {
  const go = () => {
    const esc = (v) => {
      const s = String(v ?? '');
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = `﻿${rows.map((r) => r.map(esc).join(';')).join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <button type="button" className="btn" onClick={go} disabled={rows.length < 2}>
      Baixar CSV
    </button>
  );
}
