'use client';

import { useEffect } from 'react';

// Se uma tela quebrar no navegador, mostra uma saída em vez do erro genérico
export default function ErrorPage({ error, reset }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="center-page" style={{ minHeight: '60vh', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
      <div>
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>Algo deu errado nesta tela</h1>
        <p className="muted" style={{ marginBottom: 16 }}>
          Isso costuma acontecer logo depois de uma atualização do app. Recarregue e tente de novo.
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn pri" onClick={() => window.location.reload()}>
            Recarregar
          </button>
          <button type="button" className="btn ghost" onClick={() => reset()}>
            Tentar de novo
          </button>
          <a className="btn ghost" href="/painel">
            Ir para o painel
          </a>
        </div>
      </div>
    </main>
  );
}
