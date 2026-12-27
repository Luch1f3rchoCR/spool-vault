-- INV-REC-01a (#101) · Additive hardening for "Actualizar saldo".
--
-- record_roll_weight (v1) is kept unchanged for older clients. v2 adds what v1
-- cannot guarantee inside one transaction:
--   * the balance the user saw (p_expected_available_weight_g) is compared under
--     the roll's row lock, so a measurement taken before a consumption or a
--     production close can never overwrite it;
--   * a retry of a confirmed request returns its original result even if the
--     balance changed later, and a retry with a different payload is refused;
--   * archived rolls are refused.
-- New columns are nullable: existing events and v1 writes keep NULL, nothing
-- historical is inferred or rewritten.

alter table public.weighing_events
  add column if not exists previous_available_weight_g numeric(8, 2)
    check (previous_available_weight_g is null or previous_available_weight_g >= 0),
  add column if not exists request_payload jsonb;

comment on column public.weighing_events.previous_available_weight_g is
  'Registered balance read under the roll lock just before this event (v2 only; NULL for v1 and older events).';
comment on column public.weighing_events.request_payload is
  'Exact client arguments of a v2 request, used only to compare retries (NULL for v1 and older events).';

create or replace function public.record_roll_weight_v2(
  p_request_id uuid,
  p_roll_id uuid,
  p_expected_available_weight_g numeric,
  p_measurement_kind text,
  p_gross_weight_g numeric,
  p_tare_weight_g numeric,
  p_available_weight_g numeric,
  p_spool_type_id uuid,
  p_tare_confidence text,
  p_weight_source text,
  p_notes text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_roll public.filament_rolls;
  v_spool public.spools;
  v_type public.spool_types;
  v_event public.weighing_events;
  v_tare numeric := p_tare_weight_g;
  v_available numeric := p_available_weight_g;
  v_type_id uuid := p_spool_type_id;
  v_confidence text := coalesce(nullif(p_tare_confidence, ''), 'unknown');
  v_source text := nullif(btrim(p_weight_source), '');
  v_status text;
  v_payload jsonb;
begin
  if v_user_id is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  if p_request_id is null then raise exception 'Identificador de operación requerido' using errcode = '22023'; end if;

  v_payload := jsonb_build_object(
    'roll_id', p_roll_id,
    'expected_available_weight_g', p_expected_available_weight_g,
    'measurement_kind', p_measurement_kind,
    'gross_weight_g', p_gross_weight_g,
    'tare_weight_g', p_tare_weight_g,
    'available_weight_g', p_available_weight_g,
    'spool_type_id', p_spool_type_id,
    'tare_confidence', p_tare_confidence,
    'weight_source', p_weight_source,
    'notes', p_notes
  );

  -- Same key as v1: a request id is one logical operation whichever version
  -- receives it, and concurrent retries of it are serialized.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || ':weight:' || p_request_id::text, 0)
  );

  select * into v_event
  from public.weighing_events
  where user_id = v_user_id and request_id = p_request_id;

  if found then
    if v_event.request_payload is not null then
      if v_event.request_payload <> v_payload then
        raise exception 'Esta operación ya existe con datos diferentes' using errcode = '22023';
      end if;
    elsif v_event.roll_id <> p_roll_id
      or v_event.measurement_kind <> p_measurement_kind
      or v_event.gross_weight_g is distinct from p_gross_weight_g
      or (p_measurement_kind = 'manual' and v_event.available_weight_g <> p_available_weight_g)
      or v_event.notes is distinct from nullif(btrim(p_notes), '') then
      -- Written by v1: compare what it stored verbatim.
      raise exception 'Esta operación ya existe con datos diferentes' using errcode = '22023';
    end if;
    select * into v_roll
    from public.filament_rolls
    where id = v_event.roll_id and user_id = v_user_id;
    return jsonb_build_object('roll', to_jsonb(v_roll), 'event', to_jsonb(v_event), 'replayed', true);
  end if;

  if p_expected_available_weight_g is null or p_expected_available_weight_g < 0 then
    raise exception 'Saldo esperado requerido' using errcode = '22023';
  end if;

  select * into v_roll
  from public.filament_rolls
  where id = p_roll_id and user_id = v_user_id
  for update;
  if not found then raise exception 'Filamento no encontrado' using errcode = 'P0001'; end if;
  if v_roll.status = 'archived' then
    raise exception 'El rollo está archivado' using errcode = 'P0001';
  end if;

  -- The check that closes the race: under the row lock, after any concurrent
  -- consumption or production close has committed.
  if round(v_roll.available_weight_g, 2) <> round(p_expected_available_weight_g, 2) then
    raise exception 'El saldo del rollo cambió mientras lo ajustabas'
      using errcode = 'P0001',
            hint = 'expected_balance_conflict',
            detail = jsonb_build_object('available_weight_g', v_roll.available_weight_g, 'status', v_roll.status)::text;
  end if;

  if v_roll.spool_id is not null then
    select * into v_spool
    from public.spools
    where id = v_roll.spool_id and user_id = v_user_id;
    if v_type_id is null then v_type_id := v_spool.spool_type_id; end if;
  end if;

  if v_type_id is not null then
    select * into v_type
    from public.spool_types
    where id = v_type_id
      and is_active
      and (user_id is null or user_id = v_user_id);
    if not found then raise exception 'Tipo de spool no disponible' using errcode = 'P0001'; end if;
    if v_tare is null then v_tare := v_type.total_tare_g; end if;
    if v_confidence = 'unknown' then v_confidence := v_type.tare_confidence; end if;
    if v_source is null then v_source := v_type.weight_source; end if;
  end if;

  if p_measurement_kind is null or p_measurement_kind not in ('scale', 'manual') then
    raise exception 'Tipo de medición inválido' using errcode = '22023';
  end if;
  if v_confidence not in ('verified', 'estimated', 'unknown') then
    raise exception 'Confianza de tara inválida' using errcode = '22023';
  end if;
  if v_available is null or v_available < 0 or v_available > v_roll.initial_weight_g then
    raise exception 'El peso disponible debe estar entre cero y el peso inicial' using errcode = '22023';
  end if;

  if p_measurement_kind = 'scale' then
    if p_gross_weight_g is null or p_gross_weight_g < 0 or v_tare is null or v_tare < 0 then
      raise exception 'Peso bruto y tara son requeridos' using errcode = '22023';
    end if;
    v_available := round(p_gross_weight_g - v_tare, 2);
    if v_available < 0 or v_available > v_roll.initial_weight_g then
      raise exception 'El resultado del pesaje está fuera del rango del rollo' using errcode = '22023';
    end if;
  end if;

  v_status := case
    when v_available <= 0 then 'empty'
    when v_available <= v_roll.low_threshold_g then 'low'
    when v_available < v_roll.initial_weight_g then 'open'
    else 'new'
  end;

  insert into public.weighing_events (
    user_id, request_id, roll_id, spool_id, spool_type_id, measurement_kind,
    gross_weight_g, tare_weight_g, available_weight_g, tare_confidence,
    weight_source, notes, previous_available_weight_g, request_payload
  ) values (
    v_user_id, p_request_id, v_roll.id, v_roll.spool_id, v_type_id, p_measurement_kind,
    p_gross_weight_g, v_tare, v_available, v_confidence,
    v_source, nullif(btrim(p_notes), ''), v_roll.available_weight_g, v_payload
  )
  returning * into v_event;

  update public.filament_rolls
  set available_weight_g = v_available, status = v_status
  where id = v_roll.id
  returning * into v_roll;

  return jsonb_build_object('roll', to_jsonb(v_roll), 'event', to_jsonb(v_event), 'replayed', false);
end;
$$;

revoke execute on function public.record_roll_weight_v2(
  uuid, uuid, numeric, text, numeric, numeric, numeric, uuid, text, text, text
) from public, anon;
grant execute on function public.record_roll_weight_v2(
  uuid, uuid, numeric, text, numeric, numeric, numeric, uuid, text, text, text
) to authenticated;
