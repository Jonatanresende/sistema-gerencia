-- =============================================================================
-- 0044 — Mais de uma faixa de atendimento no mesmo dia
--
-- A empresa e cada profissional podem ter uma pausa no meio do dia. Uma linha
-- por faixa representa, por exemplo, 10:00–12:00 e 14:00–16:00 sem oferecer
-- horários durante o intervalo.
-- =============================================================================

begin;

alter table public.horario_comercial
  drop constraint if exists horario_comercial_dia_semana_key;

alter table public.profissional_horarios
  drop constraint if exists profissional_horarios_profissional_id_dia_semana_key;

create or replace function public.jornada_texto(p_profissional uuid default null)
returns text
language sql
stable
set search_path = public
as $$
  with faixas_por_dia as (
    select
      h.dia_semana,
      case when h.dia_semana = 0 then 7 else h.dia_semana end as ordem,
      string_agg(
        substring(h.hora_inicio::text from 1 for 5) || ' às ' ||
        substring(h.hora_fim::text from 1 for 5),
        ' e ' order by h.hora_inicio
      ) as horarios
    from public.horario_comercial h
    where p_profissional is null and h.ativo
    group by h.dia_semana

    union all

    select
      j.dia_semana,
      case when j.dia_semana = 0 then 7 else j.dia_semana end as ordem,
      string_agg(
        substring(j.hora_inicio::text from 1 for 5) || ' às ' ||
        substring(j.hora_fim::text from 1 for 5),
        ' e ' order by j.hora_inicio
      ) as horarios
    from public.profissional_horarios j
    where p_profissional is not null
      and j.profissional_id = p_profissional
      and j.ativo
    group by j.dia_semana
  ),
  ilhas as (
    select f.*,
      f.ordem - row_number() over (
        partition by f.horarios order by f.ordem
      )::int as grupo
    from faixas_por_dia f
  ),
  periodos as (
    select
      min(i.ordem) as ini_ordem,
      (array_agg(i.dia_semana order by i.ordem))[1] as dia_ini,
      (array_agg(i.dia_semana order by i.ordem desc))[1] as dia_fim,
      i.horarios
    from ilhas i
    group by i.grupo, i.horarios
  )
  select string_agg(
    case
      when p.dia_ini = p.dia_fim
        then (array['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[p.dia_ini + 1]
      else (array['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[p.dia_ini + 1]
           || ' a ' ||
           (array['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[p.dia_fim + 1]
    end || ' das ' || p.horarios,
    ', ' order by p.ini_ordem
  )
  from periodos p;
$$;

create or replace function public.horario_comercial_salvar(
  p_dia_semana smallint,
  p_ativo boolean,
  p_faixas jsonb
)
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_dia_semana not between 0 and 6 then
    raise exception 'dia_semana_invalido';
  end if;
  if jsonb_typeof(p_faixas) is distinct from 'array' then
    raise exception 'faixas_invalidas';
  end if;
  if p_ativo and jsonb_array_length(p_faixas) = 0 then
    raise exception 'dia_ativo_sem_faixa';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_faixas) with ordinality a(item, n)
    cross join jsonb_array_elements(p_faixas) with ordinality b(item, n)
    where a.n < b.n
      and (a.item->>'hora_inicio')::time < (b.item->>'hora_fim')::time
      and (b.item->>'hora_inicio')::time < (a.item->>'hora_fim')::time
  ) or exists (
    select 1 from jsonb_array_elements(p_faixas) f(item)
    where (f.item->>'hora_fim')::time <= (f.item->>'hora_inicio')::time
  ) then
    raise exception 'faixas_sobrepostas_ou_invalidas';
  end if;

  delete from public.horario_comercial where dia_semana = p_dia_semana;

  insert into public.horario_comercial (dia_semana, hora_inicio, hora_fim, ativo)
  select p_dia_semana,
         (f.item->>'hora_inicio')::time,
         (f.item->>'hora_fim')::time,
         p_ativo
    from jsonb_array_elements(p_faixas) f(item);
end;
$$;

create or replace function public.profissional_jornada_salvar(
  p_profissional_id uuid,
  p_jornada jsonb
)
returns void
language plpgsql
set search_path = public
as $$
begin
  if jsonb_typeof(p_jornada) is distinct from 'array' then
    raise exception 'jornada_invalida';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_jornada) with ordinality a(item, n)
    cross join jsonb_array_elements(p_jornada) with ordinality b(item, n)
    where a.n < b.n
      and (a.item->>'dia_semana')::smallint = (b.item->>'dia_semana')::smallint
      and coalesce((a.item->>'ativo')::boolean, true)
      and coalesce((b.item->>'ativo')::boolean, true)
      and (a.item->>'hora_inicio')::time < (b.item->>'hora_fim')::time
      and (b.item->>'hora_inicio')::time < (a.item->>'hora_fim')::time
  ) or exists (
    select 1 from jsonb_array_elements(p_jornada) f(item)
    where (f.item->>'hora_fim')::time <= (f.item->>'hora_inicio')::time
  ) then
    raise exception 'faixas_sobrepostas_ou_invalidas';
  end if;

  delete from public.profissional_horarios
   where profissional_id = p_profissional_id;

  insert into public.profissional_horarios (
    profissional_id, dia_semana, hora_inicio, hora_fim, ativo
  )
  select p_profissional_id,
         (f.item->>'dia_semana')::smallint,
         (f.item->>'hora_inicio')::time,
         (f.item->>'hora_fim')::time,
         coalesce((f.item->>'ativo')::boolean, true)
    from jsonb_array_elements(p_jornada) f(item);
end;
$$;

revoke all on function public.horario_comercial_salvar(smallint, boolean, jsonb)
  from public, anon;
grant execute on function public.horario_comercial_salvar(smallint, boolean, jsonb)
  to authenticated;

revoke all on function public.profissional_jornada_salvar(uuid, jsonb)
  from public, anon;
grant execute on function public.profissional_jornada_salvar(uuid, jsonb)
  to authenticated;

commit;
