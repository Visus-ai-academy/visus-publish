-- Perfil do negócio por conta: o que a IA precisa saber do cliente para gerar
-- temas, legendas, artes e vídeos dentro do nicho. Estende brand_profiles
-- (já tem tom, público, temas proibidos, hashtags, cores, fontes e saúde).
alter table brand_profiles
  add column segment text,               -- ramo e segmento
  add column business_description text,  -- o que a empresa faz, diferencial, onde atende
  add column products text,              -- produtos e serviços, um por linha
  add column audience_pains text,        -- dúvidas, dores e desejos dos clientes
  add column call_to_action text,        -- chamada para ação preferida
  add column visual_style text,          -- como quer os criativos: cenas, pessoas, clima, referências
  add column visual_avoid text,          -- o que não quer ver nas artes
  add column updated_by uuid references auth.users(id) on delete set null;

alter table brand_profiles
  add constraint brand_profiles_text_size check (
    coalesce(char_length(segment), 0) <= 200
    and coalesce(char_length(business_description), 0) <= 1500
    and coalesce(char_length(products), 0) <= 2000
    and coalesce(char_length(audience), 0) <= 1000
    and coalesce(char_length(audience_pains), 0) <= 1500
    and coalesce(char_length(tone), 0) <= 600
    and coalesce(char_length(call_to_action), 0) <= 200
    and coalesce(char_length(visual_style), 0) <= 1500
    and coalesce(char_length(visual_avoid), 0) <= 1000
    and coalesce(char_length(forbidden_topics), 0) <= 1000
  );

-- O nicho já escrito na cadência vira o ramo do perfil, para a IA não começar do zero.
insert into brand_profiles (ig_account_id, tenant_id, segment)
select c.ig_account_id, c.tenant_id, left(c.niche, 200)
from posting_cadences c
where coalesce(trim(c.niche), '') <> ''
on conflict (ig_account_id) do update
  set segment = excluded.segment
  where brand_profiles.segment is null;
