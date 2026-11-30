'use client';

import { useEffect, useState } from 'react';

// Botão que abre um modal; o filho recebe `close`
export default function ModalButton({ label, title, className = 'btn', children }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    document.body.classList.add('modal-open');
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.classList.remove('modal-open');
    };
  }, [open]);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open ? (
        <div className="mback">
          <div className="mback-close" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
            <h2>{title}</h2>
            {children(() => setOpen(false))}
          </div>
        </div>
      ) : null}
    </>
  );
}
