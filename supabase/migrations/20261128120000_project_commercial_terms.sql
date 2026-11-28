-- Ficha comercial por proyecto: precio comercial definitivo y margen objetivo.
-- Aditiva y opcional: columnas nullable en print_projects. No cambia grants ni políticas:
-- la política RLS existente "Users can update their print projects" sigue limitando cada fila a su dueño.

alter table public.print_projects
  add column if not exists commercial_price_amount numeric(14,2),
  add column if not exists commercial_price_currency text,
  add column if not exists commercial_target_margin_pct numeric(5,2),
  add column if not exists commercial_terms_updated_at timestamptz;

alter table public.print_projects drop constraint if exists print_projects_commercial_price_check;
alter table public.print_projects add constraint print_projects_commercial_price_check check (
  (commercial_price_amount is null and commercial_price_currency is null)
  or (commercial_price_amount is not null and commercial_price_amount > 0
      and commercial_price_currency is not null and commercial_price_currency in ('CRC', 'USD', 'EUR'))
);
-- Note: explicit IS NOT NULL is required; a CHECK that evaluates to NULL is accepted by PostgreSQL.

alter table public.print_projects drop constraint if exists print_projects_commercial_margin_check;
alter table public.print_projects add constraint print_projects_commercial_margin_check check (
  commercial_target_margin_pct is null
  or (commercial_target_margin_pct >= 0 and commercial_target_margin_pct < 100)
);

comment on column public.print_projects.commercial_price_amount is
  'Precio comercial definitivo por unidad, fijado por el usuario. No se recalcula automáticamente.';
comment on column public.print_projects.commercial_target_margin_pct is
  'Margen bruto objetivo (% sobre precio) usado para sugerir precio en la ficha comercial.';
