import AuthShell from '@/components/auth-shell';

export const metadata = { title: 'Continuar' };

const TEXTOS = {
  recovery: ['Nova senha', 'Toque em continuar para escolher a sua nova senha.'],
  invite: ['Bem-vindo ao Xeque Mate', 'Toque em continuar para criar a sua senha.'],
  magiclink: ['Entrar', 'Toque em continuar para entrar no app.'],
};

export default async function ContinuarPage({ searchParams }) {
  const sp = (await searchParams) || {};
  const tokenHash = String(sp.token_hash || '');
  const type = String(sp.type || '');
  const [title, subtitle] = TEXTOS[type] || ['Continuar', 'Toque em continuar para seguir.'];
  if (!tokenHash || !type) {
    return (
      <AuthShell title="Link inválido" subtitle="Peça um novo link na tela de entrada.">
        <a className="btn pri" href="/login">
          Ir para a entrada
        </a>
      </AuthShell>
    );
  }
  return (
    <AuthShell title={title} subtitle={subtitle}>
      <form action="/auth/confirm" method="get" className="form">
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        {sp.next ? <input type="hidden" name="next" value={String(sp.next)} /> : null}
        <input type="hidden" name="go" value="1" />
        <button className="btn pri full">Continuar</button>
      </form>
    </AuthShell>
  );
}
