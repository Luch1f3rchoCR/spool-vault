-- CONS-CTX-01 (#103) · Real project link for a consumption, additive.
--
-- record_consumption (v1) is kept unchanged: it still stores a free-text label.
-- v2 adds an optional, owner-checked project_id for a consumption linked to a
-- project without a production run (complementary consumption), and compares
-- the payload on retries. Production keeps using complete_production_run_v4,
-- whose lines are not touched, so nothing is counted twice.
--
-- History: existing logs keep project_id NULL; no relation is inferred from
-- their names. Archiving a project keeps the link; deleting it sets only
-- project_id to NULL and the stored project_name snapshot remains (same rule as
-- production_runs). No cascade deletes a consumption.
-- Requires PostgreSQL 15+ (ON DELETE SET NULL with a column list).

create unique index if not exists print_projects_id_user_idx
  on public.print_projects (id, user_id);

alter table public.consumption_logs
  add column if not exists project_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'consumption_logs_project_same_owner_fkey') then
    alter table public.consumption_logs
      add constraint consumption_logs_project_same_owner_fkey
      foreign key (project_id, user_id)
      references public.print_projects (id, user_id)
      on delete set null (project_id);
  end if;
end $$;

create index if not exists consumption_logs_user_project_idx
  on public.consumption_logs (user_id, project_id)
  where project_id is not null;

comment on column public.consumption_logs.project_id is
  'Project linked by ID through record_consumption_v2 (consumption without a production run). NULL for v1, production lines and older logs.';

create or replace function public.record_consumption_v2(p_request_id uuid, p_values jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_roll public.filament_rolls;
  v_project public.print_projects;
  v_log public.consumption_logs;
  v_cost_per_gram numeric;
  v_roll_id uuid;
  v_project_id uuid;
  v_label text;
  v_grams numeric;
  v_date date;
  v_notes text;
begin
  if v_user_id is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  if p_request_id is null then raise exception 'Identificador de operación requerido' using errcode = '22023'; end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' then
    raise exception 'Datos del consumo requeridos' using errcode = '22023';
  end if;

  begin
    v_roll_id := nullif(p_values ->> 'roll_id', '')::uuid;
    v_project_id := nullif(p_values ->> 'project_id', '')::uuid;
    v_grams := nullif(p_values ->> 'grams_used', '')::numeric;
    v_date := coalesce(nullif(p_values ->> 'consumed_at', '')::date, current_date);
  exception when others then
    raise exception 'Datos del consumo inválidos' using errcode = '22023';
  end;
  v_label := nullif(btrim(p_values ->> 'project_name'), '');
  v_notes := nullif(btrim(p_values ->> 'notes'), '');

  -- Same key as v1: one request id is one consumption whichever version gets it.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || ':' || p_request_id::text, 0)
  );

  select * into v_log
  from public.consumption_logs
  where user_id = v_user_id and request_id = p_request_id;

  if found then
    -- Compare what was stored. With a project the label is the server's
    -- snapshot of its name, so only the project id is compared.
    if v_log.roll_id is distinct from v_roll_id
      or v_log.project_id is distinct from v_project_id
      or v_log.grams_used <> v_grams
      or v_log.consumed_at <> v_date
      or v_log.notes is distinct from v_notes
      or (v_project_id is null and v_log.project_name is distinct from v_label) then
      raise exception 'Esta operación ya existe con datos diferentes' using errcode = '22023';
    end if;
    select * into v_roll from public.filament_rolls where id = v_log.roll_id and user_id = v_user_id;
    return jsonb_build_object('log', to_jsonb(v_log), 'roll', to_jsonb(v_roll), 'replayed', true);
  end if;

  if v_roll_id is null then raise exception 'Filamento requerido' using errcode = '22023'; end if;
  if v_grams is null or v_grams <= 0 or v_grams <> round(v_grams, 2) then
    raise exception 'El consumo debe ser mayor que cero, con hasta dos decimales' using errcode = '22023';
  end if;
  if v_date > current_date + 1 then
    raise exception 'La fecha del consumo no puede ser futura' using errcode = '22023';
  end if;
  if v_notes is not null and (char_length(v_notes) > 300 or v_notes like 'production-run:%') then
    raise exception 'Notas inválidas' using errcode = '22023';
  end if;

  if v_project_id is not null then
    select * into v_project
    from public.print_projects
    where id = v_project_id and user_id = v_user_id
    for share;
    if not found then raise exception 'Proyecto no encontrado' using errcode = 'P0001'; end if;
    if v_project.is_archived then raise exception 'El proyecto está archivado' using errcode = 'P0001'; end if;
    v_label := v_project.name;
  elsif v_label is null or char_length(v_label) > 160 then
    raise exception 'La descripción del consumo es requerida' using errcode = '22023';
  end if;

  select * into v_roll
  from public.filament_rolls
  where id = v_roll_id and user_id = v_user_id
  for update;
  if not found then raise exception 'Filamento no encontrado' using errcode = 'P0001'; end if;
  if v_roll.status = 'archived' then raise exception 'El rollo está archivado' using errcode = 'P0001'; end if;
  if v_grams > v_roll.available_weight_g then
    raise exception 'El consumo supera los gramos disponibles' using errcode = 'P0001';
  end if;

  -- Same cost rule as v1: frozen at the roll's historical cost and currency.
  v_cost_per_gram := case
    when v_roll.filament_cost_amount is null or v_roll.initial_weight_g <= 0 then null
    else v_roll.filament_cost_amount / v_roll.initial_weight_g
  end;

  insert into public.consumption_logs (
    user_id, roll_id, project_id, project_name, grams_used, consumed_at,
    notes, cost_amount, currency, request_id
  ) values (
    v_user_id, v_roll.id, v_project_id, v_label, v_grams, v_date,
    v_notes,
    case when v_cost_per_gram is null then null else v_grams * v_cost_per_gram end,
    case when v_cost_per_gram is null then null else v_roll.currency end,
    p_request_id
  )
  returning * into v_log;

  -- The INSERT trigger already subtracted the grams.
  select * into v_roll from public.filament_rolls where id = v_roll.id and user_id = v_user_id;
  return jsonb_build_object('log', to_jsonb(v_log), 'roll', to_jsonb(v_roll), 'replayed', false);
end;
$$;

revoke execute on function public.record_consumption_v2(uuid, jsonb) from public, anon;
grant execute on function public.record_consumption_v2(uuid, jsonb) to authenticated;
