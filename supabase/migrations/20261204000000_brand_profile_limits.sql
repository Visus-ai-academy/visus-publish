-- Limites maiores para os textos do perfil do negócio (o de 1.500 caracteres
-- era curto para dúvidas e dores dos clientes). Mesmos números de PROFILE_LIMITS.
alter table brand_profiles drop constraint brand_profiles_text_size;
alter table brand_profiles
  add constraint brand_profiles_text_size check (
    coalesce(char_length(segment), 0) <= 300
    and coalesce(char_length(business_description), 0) <= 6000
    and coalesce(char_length(products), 0) <= 6000
    and coalesce(char_length(audience), 0) <= 4000
    and coalesce(char_length(audience_pains), 0) <= 6000
    and coalesce(char_length(tone), 0) <= 2000
    and coalesce(char_length(call_to_action), 0) <= 300
    and coalesce(char_length(visual_style), 0) <= 6000
    and coalesce(char_length(visual_avoid), 0) <= 3000
    and coalesce(char_length(forbidden_topics), 0) <= 3000
  );
