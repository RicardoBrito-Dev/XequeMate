'use client';

import { useState } from 'react';

// No celular a semana mostra um dia por vez; a faixa de dias troca qual aparece.
// No computador a faixa fica escondida e a semana inteira aparece como antes.
export default function CalWrap({ days, initial, children }) {
  const [i, setI] = useState(initial);
  return (
    <div className="cal-wrap" data-day={i}>
      <div className="daystrip" role="tablist" aria-label="Dia da semana">
        {days.map((d, k) => (
          <button key={k} type="button" role="tab" aria-selected={i === k} className={`${i === k ? 'on' : ''} ${d.today ? 'today' : ''}`} onClick={() => setI(k)}>
            <small>{d.dow}</small>
            <b>{d.num}</b>
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}
