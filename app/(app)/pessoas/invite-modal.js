'use client';

import ModalButton from '@/components/modal';
import InviteForm from './invite-form';

export default function InviteModal({ children }) {
  return (
    <ModalButton label={children} title="Adicionar pessoa" className="btn pri">
      {() => (
        <div className="invite-in">
          <InviteForm />
        </div>
      )}
    </ModalButton>
  );
}
