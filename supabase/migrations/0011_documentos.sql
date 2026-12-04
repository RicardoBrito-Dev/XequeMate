-- Etapa 7: Documentos e contratos (modelos, envio, aceite eletrônico).
-- Rode uma vez no SQL Editor, depois da 0010.
-- O admin cria o documento a partir de um modelo, revisa, envia; o artista lê e aceita no app.
-- Ficam registrados: nome digitado, data/hora, endereço de acesso e a impressão digital (SHA-256) do texto.

create table if not exists public.doc_templates (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique check (char_length(name) between 1 and 80),
  body       text not null default '',
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.doc_templates enable row level security;
drop policy if exists "modelos: admin" on public.doc_templates;
create policy "modelos: admin" on public.doc_templates for all to authenticated
  using (public.is_admin() and public.is_active()) with check (public.is_admin() and public.is_active());

create table if not exists public.documents (
  id             uuid primary key default gen_random_uuid(),
  artist_id      uuid not null references public.profiles (id) on delete cascade,
  ep_id          uuid references public.eps (id) on delete set null,
  template_id    uuid references public.doc_templates (id) on delete set null,
  title          text not null check (char_length(title) between 1 and 160),
  body           text not null default '',
  status         text not null default 'rascunho' check (status in ('rascunho', 'enviado', 'assinado', 'recusado', 'cancelado')),
  body_hash      text,
  sent_at        timestamptz,
  signed_at      timestamptz,
  signed_name    text,
  signed_ip      text,
  declined_reason text,
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index if not exists documents_artist_idx on public.documents (artist_id, status);
alter table public.documents enable row level security;
drop policy if exists "documentos: ver" on public.documents;
create policy "documentos: ver" on public.documents for select to authenticated
  using (public.is_active() and (public.is_admin() or (artist_id = auth.uid() and status <> 'rascunho')));
drop policy if exists "documentos: admin cria" on public.documents;
create policy "documentos: admin cria" on public.documents for insert to authenticated
  with check (public.is_admin() and public.is_active());
drop policy if exists "documentos: admin edita" on public.documents;
create policy "documentos: admin edita" on public.documents for update to authenticated
  using (public.is_admin() and public.is_active()) with check (public.is_admin() and public.is_active());
drop policy if exists "documentos: admin apaga rascunho" on public.documents;
create policy "documentos: admin apaga rascunho" on public.documents for delete to authenticated
  using (public.is_admin() and public.is_active() and status in ('rascunho', 'cancelado'));

create or replace function public.documents_guard()
returns trigger language plpgsql set search_path = public as $$
declare server boolean := auth.uid() is null;
begin
  if server then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'rascunho';
    new.body_hash := null; new.sent_at := null; new.signed_at := null;
    new.signed_name := null; new.signed_ip := null; new.declined_reason := null;
    new.created_by := auth.uid();
    return new;
  end if;
  -- UPDATE
  if coalesce(current_setting('xm.sign', true), '') = '1' then
    if (new.body, new.title, new.artist_id) is distinct from (old.body, old.title, old.artist_id) then
      raise exception 'O texto do documento não pode mudar depois de enviado.' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.status <> 'rascunho' and (new.body, new.title, new.artist_id, new.ep_id) is distinct from (old.body, old.title, old.artist_id, old.ep_id) then
    raise exception 'Documento enviado não pode ser editado. Cancele e crie outro.' using errcode = '42501';
  end if;
  if (new.signed_at, new.signed_name, new.signed_ip, new.declined_reason, new.body_hash, new.sent_at)
     is distinct from (old.signed_at, old.signed_name, old.signed_ip, old.declined_reason, old.body_hash, old.sent_at) then
    raise exception 'O aceite só é registrado pelo artista.' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'rascunho' and new.status = 'enviado' then
      new.sent_at := now();
      new.body_hash := encode(sha256(convert_to(new.body, 'UTF8')), 'hex');
    elsif old.status in ('rascunho', 'enviado') and new.status = 'cancelado' then
      null;
    else
      raise exception 'Mudança de situação não permitida.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists documents_guard on public.documents;
create trigger documents_guard before insert or update on public.documents
  for each row execute function public.documents_guard();

-- Artista aceita (assina) o documento enviado para ele
create or replace function public.sign_document(p_doc uuid, p_name text, p_ip text default null)
returns void language plpgsql security definer set search_path = public as $$
declare d public.documents;
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 3 then
    raise exception 'Digite o seu nome completo para assinar.' using errcode = '23514';
  end if;
  select * into d from public.documents where id = p_doc and artist_id = auth.uid() for update;
  if not found or d.status <> 'enviado' then
    raise exception 'Este documento não está disponível para assinatura.' using errcode = '23514';
  end if;
  perform set_config('xm.sign', '1', true);
  update public.documents
     set status = 'assinado', signed_at = now(), signed_name = btrim(p_name), signed_ip = left(coalesce(p_ip, ''), 64),
         body_hash = encode(sha256(convert_to(d.body, 'UTF8')), 'hex')
   where id = p_doc;
end $$;

-- Artista recusa o documento
create or replace function public.decline_document(p_doc uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_active() then
    raise exception 'Entre na sua conta para continuar.' using errcode = '42501';
  end if;
  perform set_config('xm.sign', '1', true);
  update public.documents
     set status = 'recusado', declined_reason = left(btrim(coalesce(p_reason, '')), 500)
   where id = p_doc and artist_id = auth.uid() and status = 'enviado';
  if not found then
    raise exception 'Este documento não está disponível.' using errcode = '23514';
  end if;
end $$;

revoke execute on function public.sign_document(uuid, text, text) from public, anon;
revoke execute on function public.decline_document(uuid, text) from public, anon;
grant execute on function public.sign_document(uuid, text, text) to authenticated;
grant execute on function public.decline_document(uuid, text) to authenticated;

-- Modelos iniciais (modelos gerais: peça a um advogado para revisar antes de usar com clientes)
insert into public.doc_templates (name, body, sort) values
  ('Contrato de gravação e produção', 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS DE GRAVAÇÃO E PRODUÇÃO MUSICAL

CONTRATADO: {{estudio}}, doravante "ESTÚDIO".
CONTRATANTE: {{nome}} (nome artístico: {{artista}}), e-mail {{email}}, doravante "ARTISTA".

1. OBJETO
O ESTÚDIO prestará ao ARTISTA serviços de gravação, produção, mixagem e/ou masterização{{projeto_frase}}, conforme combinado entre as partes.

2. VALOR E PAGAMENTO
O valor dos serviços é de {{valor}}. O pagamento é feito por Pix, conforme as cobranças geradas no aplicativo do ESTÚDIO, e a sessão só é considerada quitada depois da confirmação do recebimento pelo ESTÚDIO.

3. AGENDAMENTO E CANCELAMENTO
As sessões são solicitadas pelo aplicativo e passam a valer depois da confirmação do ESTÚDIO. O ARTISTA pode cancelar uma sessão futura pelo aplicativo. Faltas sem aviso podem ser cobradas.

4. ENTREGA DO MATERIAL
Os arquivos finais são entregues pelo aplicativo depois da quitação dos valores devidos. Versões de trabalho (prévias) servem apenas para aprovação e não autorizam lançamento.

5. DIREITOS
Os direitos autorais e conexos das obras e fonogramas pertencem ao ARTISTA e aos demais titulares, salvo se acordado de outra forma por escrito. O ESTÚDIO poderá divulgar trechos curtos do trabalho para fins de portfólio, salvo se o ARTISTA pedir o contrário por escrito.

6. CONFIDENCIALIDADE
As partes mantêm sigilo sobre materiais inéditos até a data de lançamento combinada.

7. OBSERVAÇÕES
{{observacoes}}

8. DISPOSIÇÕES GERAIS
Este contrato é aceito eletronicamente pelo aplicativo do ESTÚDIO, com registro de nome, data, hora e endereço de acesso de quem aceita. Qualquer alteração deve ser feita por escrito.

{{cidade_data}}', 1),
  ('Acordo de produção de EP', 'ACORDO DE PRODUÇÃO{{projeto_titulo}}

PRODUTOR/ESTÚDIO: {{estudio}}.
ARTISTA: {{nome}} ({{artista}}), e-mail {{email}}.

1. PROJETO
Produção musical do projeto{{projeto_frase}}, incluindo as etapas combinadas entre as partes (gravação, edição, mixagem e masterização).

2. REMUNERAÇÃO
Valor combinado: {{valor}}.

3. PRAZOS E APROVAÇÕES
As versões de cada faixa são enviadas pelo aplicativo para comentários. Cada rodada de ajustes deve ser pedida pelo aplicativo. Ajustes além do combinado podem ser cobrados à parte.

4. CRÉDITOS
O ESTÚDIO e os profissionais envolvidos serão creditados nas plataformas de distribuição, conforme a lista de créditos do projeto no aplicativo.

5. OBSERVAÇÕES
{{observacoes}}

6. ACEITE
Este acordo é aceito eletronicamente pelo aplicativo, com registro de nome, data, hora e endereço de acesso.

{{cidade_data}}', 2),
  ('Autorização de uso de imagem e material', 'TERMO DE AUTORIZAÇÃO DE USO DE IMAGEM E DE MATERIAL

{{nome}} ({{artista}}), e-mail {{email}}, autoriza {{estudio}} a usar, para divulgação do próprio estúdio (redes sociais, site e portfólio), trechos curtos de áudio e vídeo e fotografias das sessões realizadas{{projeto_frase}}, sem fins comerciais diretos e sem pagamento.

A autorização vale por prazo indeterminado e pode ser retirada a qualquer momento por pedido escrito, sem efeito sobre o que já foi publicado antes do pedido.

Observações: {{observacoes}}

{{cidade_data}}', 3)
on conflict (name) do nothing;
