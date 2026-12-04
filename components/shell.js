'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Icon from './icon';
import Avatar from './avatar';
import Flash from './flash';
import InstallPrompt from './install-prompt';

const NAV = {
  admin: [
    ['/painel', 'Painel', 'painel'],
    ['/agenda', 'Agenda', 'agenda'],
    ['/eps', 'EPs', 'eps'],
    ['/projetos', 'Projetos', 'projetos'],
    ['/pessoas', 'Pessoas', 'pessoas'],
    ['/servicos', 'Serviços', 'servicos'],
    ['/documentos', 'Documentos', 'documentos'],
    ['/financeiro', 'Financeiro', 'financeiro'],
    ['/relatorios', 'Relatórios', 'relatorios'],
    ['/configuracoes', 'Ajustes', 'config'],
    ['/perfil', 'Meu perfil', 'perfil'],
  ],
  staff: [
    ['/painel', 'Painel', 'painel'],
    ['/agenda', 'Agenda', 'agenda'],
    ['/eps', 'EPs', 'eps'],
    ['/projetos', 'Projetos', 'projetos'],
    ['/pessoas', 'Pessoas', 'pessoas'],
    ['/servicos', 'Serviços', 'servicos'],
    ['/perfil', 'Meu perfil', 'perfil'],
  ],
  artist: [
    ['/painel', 'Meu painel', 'painel'],
    ['/agenda', 'Agenda', 'agenda'],
    ['/eps', 'EPs', 'eps'],
    ['/projetos', 'Projetos', 'projetos'],
    ['/pagamentos', 'Pagamentos', 'financeiro'],
    ['/documentos', 'Documentos', 'documentos'],
    ['/servicos', 'Serviços', 'servicos'],
    ['/perfil', 'Meu perfil', 'perfil'],
  ],
};

const ROLE_LABEL = { admin: 'Admin', staff: 'Equipe', artist: 'Artista' };

export default function Shell({ profile, children }) {
  const path = usePathname();
  const items = (NAV[profile.role] || NAV.artist).filter(([href]) => !(profile.house && profile.role === 'artist' && href === '/pagamentos'));
  const isOn = (href) => path === href || path.startsWith(href + '/');
  // No celular só 4 abas cabem na barra de baixo; as outras ficam no "Mais"
  const MAIN = 4;
  const extra = items.length > MAIN + 1 ? items.slice(MAIN) : [];
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  useEffect(() => {
    if (!more) return undefined;
    const onKey = (e) => e.key === 'Escape' && setMore(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [more]);

  return (
    <div className="app">
      <aside className="side">
        <Link href="/painel" className="brand">
          <span className="king" aria-hidden="true">♚</span>
          <span>
            <b>Xeque Mate</b>
            <small>STUDIO</small>
          </span>
        </Link>
        <nav className="menu" aria-label="Seções">
          {items.map(([href, label, icon], i) => (
            <Link
              key={href}
              href={href}
              prefetch
              className={`nav-a ${isOn(href) ? 'on' : ''} ${extra.length && i >= MAIN ? 'extra' : ''}`}
              aria-current={isOn(href) ? 'page' : undefined}
            >
              <Icon name={icon} />
              <span>{label}</span>
            </Link>
          ))}
          {extra.length ? (
            <button type="button" className={`nav-a nav-more ${more || extra.some(([h]) => isOn(h)) ? 'on' : ''}`} aria-expanded={more} aria-haspopup="true" onClick={() => setMore((v) => !v)}>
              <Icon name="more" />
              <span>Mais</span>
            </button>
          ) : null}
        </nav>
        {more && extra.length ? (
          <div className="more-back" onClick={() => setMore(false)}>
            <div className="more-sheet" role="menu" aria-label="Mais seções" onClick={(e) => e.stopPropagation()}>
              {extra.map(([href, label, icon]) => (
                <Link key={href} href={href} role="menuitem" className={`more-a ${isOn(href) ? 'on' : ''}`} onClick={() => setMore(false)}>
                  <Icon name={icon} />
                  <span>{label}</span>
                </Link>
              ))}
            </div>
          </div>
        ) : null}
        <div className="side-foot">
          <div className="who">
            <Avatar p={profile} size="sm" />
            <div>
              <b>{profile.stage_name || profile.name}</b>
              <span className="label">{ROLE_LABEL[profile.role]}</span>
            </div>
          </div>
          <form action="/sair" method="post">
            <button className="linkbtn">Sair</button>
          </form>
        </div>
      </aside>
      <main>{children}</main>
      <Suspense fallback={null}>
        <Flash />
      </Suspense>
      <InstallPrompt />
    </div>
  );
}
