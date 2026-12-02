-- Gerar de novo direto na tela de Aprovações, pela fila em segundo plano.
-- O pedido guarda o que refazer (legenda, arte ou os dois) e a orientação para a IA.

alter table generation_requests
  add column options jsonb not null default '{}'::jsonb
  check (jsonb_typeof(options) = 'object');

-- Pessoa (admin/editor) pede uma nova versão de um post da IA.
-- Se o post estava esperando aprovação, sai da aprovação (vai para 'rejected' com a orientação
-- como nota) e entra na fila; quando a IA termina, finish_generation devolve para a aprovação.
create or replace function enqueue_regeneration(p_post uuid, p_only text default null, p_hint text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_tenant uuid; v_from post_status; v_origin text; v_batch uuid := gen_random_uuid(); v_hint text := nullif(trim(p_hint), '');
begin
  select tenant_id, status, origin::text into v_tenant, v_from, v_origin from posts where id = p_post for update;
  if v_tenant is null then raise exception 'post não encontrado' using errcode = 'P0002'; end if;
  if not has_tenant_role(v_tenant, array['admin','editor']::member_role[]) then
    raise exception 'sem permissão para gerar' using errcode = '42501';
  end if;
  if v_origin <> 'ai' then
    raise exception 'só posts criados pela IA podem ser gerados de novo' using errcode = '22023';
  end if;
  if p_only is not null and p_only not in ('caption', 'image') then
    raise exception 'opção inválida' using errcode = '22023';
  end if;
  if length(v_hint) > 500 then raise exception 'orientação longa demais' using errcode = '22023'; end if;
  if exists (select 1 from generation_requests where post_id = p_post and status in ('queued', 'running')) then
    raise exception 'post já está na fila de geração' using errcode = '55P03';
  end if;
  if v_from = 'pending_approval' then
    update posts set status = 'rejected', approved_by = null, approved_at = null where id = p_post;
    insert into post_events (tenant_id, post_id, from_status, to_status, actor, note)
    values (v_tenant, p_post, v_from, 'rejected', auth.uid(),
            left('gerar de novo' || coalesce(': ' || v_hint, ''), 500));
  elsif v_from not in ('planned', 'rejected', 'generation_failed') then
    raise exception 'transição % → generating não permitida', v_from using errcode = '22023';
  end if;
  insert into generation_requests (tenant_id, post_id, batch_id, requested_by, options)
  values (v_tenant, p_post, v_batch, auth.uid(),
          jsonb_strip_nulls(jsonb_build_object('only', p_only, 'hint', v_hint, 'source', 'review')));
  return v_batch;
end $$;
revoke all on function enqueue_regeneration(uuid, text, text) from public, anon;
grant execute on function enqueue_regeneration(uuid, text, text) to authenticated, service_role;
