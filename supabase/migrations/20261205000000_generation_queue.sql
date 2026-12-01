-- Geração em segundo plano: "Gerar legendas e criativos" vira uma fila no banco.
-- A pessoa pede (enqueue_generation), o servidor processa (claim + start) e a tela só mostra o progresso.
-- Sair da tela não para a geração.

create table generation_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  post_id uuid not null,
  batch_id uuid not null,                     -- um clique em "Gerar" = um lote
  requested_by uuid references auth.users(id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'canceled')),
  error text,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  foreign key (post_id, tenant_id) references posts (id, tenant_id) on delete cascade
);
-- Um post só pode estar uma vez na fila
create unique index generation_requests_active on generation_requests (post_id) where status in ('queued', 'running');
create index generation_requests_pending on generation_requests (created_at) where status in ('queued', 'running');
create index on generation_requests (tenant_id, batch_id);

alter table generation_requests enable row level security;
-- Leitura pelos integrantes do cliente; escrita só pelas funções abaixo e pelo servidor (service_role)
create policy gr_read on generation_requests for select using (has_tenant_role(tenant_id));

-- Pessoa (admin/editor) põe posts na fila. Só entram posts da IA que ainda podem ser gerados.
create or replace function enqueue_generation(p_tenant uuid, p_posts uuid[])
returns table (batch_id uuid, queued int) language plpgsql security definer set search_path = public as $$
declare v_batch uuid := gen_random_uuid(); v_count int;
begin
  if not has_tenant_role(p_tenant, array['admin','editor']::member_role[]) then
    raise exception 'sem permissão para gerar' using errcode = '42501';
  end if;
  insert into generation_requests (tenant_id, post_id, batch_id, requested_by)
  select p.tenant_id, p.id, v_batch, auth.uid()
  from posts p
  where p.tenant_id = p_tenant
    and p.id = any(p_posts)
    and p.origin = 'ai'
    and p.status in ('planned', 'rejected', 'generation_failed')
    and not exists (select 1 from generation_requests r where r.post_id = p.id and r.status in ('queued', 'running'))
  order by p.scheduled_at
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return query select v_batch, v_count;
end $$;
revoke all on function enqueue_generation(uuid, uuid[]) from public, anon;
grant execute on function enqueue_generation(uuid, uuid[]) to authenticated, service_role;

-- Pessoa (admin/editor) tira da fila o que ainda não começou
create or replace function cancel_generation(p_tenant uuid, p_batch uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_count int;
begin
  if not has_tenant_role(p_tenant, array['admin','editor']::member_role[]) then
    raise exception 'sem permissão para gerar' using errcode = '42501';
  end if;
  update generation_requests set status = 'canceled', finished_at = now()
  where tenant_id = p_tenant and batch_id = p_batch and status = 'queued';
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function cancel_generation(uuid, uuid) from public, anon;
grant execute on function cancel_generation(uuid, uuid) to authenticated, service_role;

-- Servidor pega os próximos da fila (skip locked; no máximo p_per_tenant rodando por cliente).
-- Um pedido "rodando" há mais de 10 min é de uma função que caiu: volta para a fila uma vez, depois falha.
create or replace function claim_generation_requests(p_limit int default 1, p_per_tenant int default 2)
returns setof generation_requests language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in
    select * from generation_requests
    where status = 'running' and started_at < now() - interval '10 minutes'
    for update skip locked
  loop
    if r.attempts >= 2 then
      update generation_requests set status = 'failed', finished_at = now(),
        error = 'A geração demorou demais e foi interrompida. Tente gerar de novo.'
      where id = r.id;
      if exists (select 1 from posts where id = r.post_id and status = 'generating')
         and not exists (select 1 from generation_jobs where post_id = r.post_id and status = 'running') then
        perform finish_generation(r.post_id, 'A geração demorou demais e foi interrompida. Tente gerar de novo.');
      end if;
    else
      update generation_requests set status = 'queued' where id = r.id;
    end if;
  end loop;

  return query
  update generation_requests g set status = 'running', started_at = now(), attempts = g.attempts + 1
  where g.id in (
    select q.id from generation_requests q
    join posts p on p.id = q.post_id and p.tenant_id = q.tenant_id
    where q.status = 'queued'
      and (select count(*) from generation_requests x where x.tenant_id = q.tenant_id and x.status = 'running') < p_per_tenant
    order by q.created_at, p.scheduled_at   -- no lote, primeiro os posts mais próximos
    for update of q skip locked
    limit p_limit
  )
  returning g.*;
end $$;
revoke all on function claim_generation_requests(int, int) from public, anon, authenticated;
grant execute on function claim_generation_requests(int, int) to service_role;

-- Servidor começa a geração de um pedido: o post vai para 'generating' em nome de quem pediu.
-- Devolve false (e fecha o pedido) quando o post não pode mais ser gerado.
create or replace function start_generation_request(p_request uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_req generation_requests; v_from post_status;
begin
  select * into v_req from generation_requests where id = p_request for update;
  if v_req.id is null or v_req.status <> 'running' then return false; end if;
  select status into v_from from posts where id = v_req.post_id and tenant_id = v_req.tenant_id for update;
  if v_from in ('planned', 'rejected', 'generation_failed') then
    update posts set status = 'generating', last_error = null where id = v_req.post_id;
    insert into post_events (tenant_id, post_id, from_status, to_status, actor, note)
    values (v_req.tenant_id, v_req.post_id, v_from, 'generating', v_req.requested_by, 'geração com IA (em segundo plano)');
    return true;
  end if;
  -- Nova tentativa depois de uma função que caiu: o post ficou em 'generating'
  if v_from = 'generating' and v_req.attempts > 1
     and not exists (select 1 from generation_jobs where post_id = v_req.post_id and status = 'running') then
    return true;
  end if;
  update generation_requests set status = 'canceled', finished_at = now(),
    error = case when v_from = 'generating' then 'O post já estava sendo gerado.' else 'O post mudou de status e não foi gerado.' end
  where id = p_request;
  return false;
end $$;
revoke all on function start_generation_request(uuid) from public, anon, authenticated;
grant execute on function start_generation_request(uuid) to service_role;

-- Gerar um post na hora (tela do post) não pode atropelar o mesmo post na fila
create or replace function begin_generation(p_post uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_tenant uuid; v_from post_status; v_origin text; v_since timestamptz;
begin
  select tenant_id, status, origin::text into v_tenant, v_from, v_origin from posts where id = p_post for update;
  if v_tenant is null then raise exception 'post não encontrado' using errcode = 'P0002'; end if;
  if not has_tenant_role(v_tenant, array['admin','editor']::member_role[]) then
    raise exception 'sem permissão para alterar o post' using errcode = '42501';
  end if;
  if exists (select 1 from generation_requests where post_id = p_post and status in ('queued', 'running')) then
    raise exception 'post já está na fila de geração' using errcode = '55P03';
  end if;
  if v_from = 'generating' then
    select max(created_at) into v_since from post_events where post_id = p_post and to_status = 'generating';
    if (v_since is not null and v_since > now() - interval '10 minutes')
       or exists (select 1 from generation_jobs where post_id = p_post and status = 'running' and created_at > now() - interval '30 minutes') then
      raise exception 'post já está sendo gerado' using errcode = '55P03';
    end if;
    -- O que ficou para trás não é mais esperado
    update generation_jobs set status = 'failed', error = 'substituído por um novo pedido', finished_at = now()
    where post_id = p_post and status = 'running';
  elsif v_from in ('pending_approval', 'scheduled') then
    if v_origin <> 'ai' then
      raise exception 'só posts criados pela IA podem ser gerados de novo' using errcode = '22023';
    end if;
  elsif v_from not in ('planned', 'rejected', 'generation_failed') then
    raise exception 'transição % → generating não permitida', v_from using errcode = '22023';
  end if;
  update posts set status = 'generating', last_error = null where id = p_post;
  insert into post_events (tenant_id, post_id, from_status, to_status, actor, note)
  values (v_tenant, p_post, v_from, 'generating', auth.uid(), coalesce(p_note, 'geração com IA'));
end $$;
revoke all on function begin_generation(uuid, text) from public, anon;
grant execute on function begin_generation(uuid, text) to authenticated, service_role;
