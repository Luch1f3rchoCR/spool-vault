-- REL-INT-01 (#109) · read-only schema fingerprint of the public schema (metadata only, no rows).
-- Run in the Supabase SQL editor before and after applying the two migrations.
-- Extension-owned functions and the platform's rls_auto_enable are excluded.
--
-- Expected BEFORE (main 43fb96d; matched production on 2026-12-27):
--   col 523 c8af99ff4a0bc821c0aa626b163ea904 · con 315 8d37629a0855eb3b0daa4759b9b2f56a
--   fn   54 563c25444e71e3083525b630a927a56c · grant 80 24e8d3c20fe5f15b1edc1415c9a859dd
--   idx 122 d7987a3c310953616bed6286cfad7389 · pol  80 9b5e03d19cdc3899c34f871a0f6a7bc7
--   rls  34 9432b8223e43691f2d9f2aff686a9b94 · trg  22 486d6bc55669a701ec4375f1516db3bb
-- Expected AFTER (both migrations; isolated PostgreSQL 17):
--   col 526 6f7e9bf67ff7d86c80c47f4c1a294a81
--   con 317 ea793dad51d3a7380aac9b3a4812f259
--   fn 56 e05b4ff6fa87efabf672a342ea6c606a
--   grant 80 24e8d3c20fe5f15b1edc1415c9a859dd
--   idx 124 6e5b66382065b7087c4b5aa334252c53
--   pol 80 9b5e03d19cdc3899c34f871a0f6a7bc7
--   rls 34 9432b8223e43691f2d9f2aff686a9b94
--   trg 22 486d6bc55669a701ec4375f1516db3bb
-- Any other value: stop and do not deploy the application.
with f as (
 select 'fn' k, p.proname||'('||pg_get_function_identity_arguments(p.oid)||')' n,
  md5(regexp_replace(p.prosrc,'\s+',' ','g'))||' def='||p.prosecdef::text||' vol='||p.provolatile::text||' cfg='||coalesce(array_to_string(p.proconfig,','),'')
  ||' anon='||has_function_privilege('anon',p.oid,'execute')::text||' auth='||has_function_privilege('authenticated',p.oid,'execute')::text v
 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname<>'rls_auto_enable' and not exists (select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
), c as (
 select 'col', table_name||'.'||column_name, data_type||' null='||is_nullable||' def='||coalesce(column_default,'') from information_schema.columns where table_schema='public'
), k as (
 select 'con', conrelid::regclass::text||'.'||conname, md5(pg_get_constraintdef(oid)) from pg_constraint where connamespace='public'::regnamespace
), i as (
 select 'idx', indexname, md5(indexdef) from pg_indexes where schemaname='public'
), pol as (
 select 'pol', tablename||'.'||policyname, cmd||' roles='||array_to_string(roles,',')||' q='||md5(coalesce(qual,''))||' w='||md5(coalesce(with_check,'')) from pg_policies where schemaname='public'
), t as (
 select 'trg', tgrelid::regclass::text||'.'||tgname, md5(pg_get_triggerdef(oid)) from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace='public'::regnamespace)
), g as (
 select 'grant', c.relname||':'||r, (select string_agg(pv,',' order by pv) from unnest(array['SELECT','INSERT','UPDATE','DELETE']) pv where has_table_privilege(r,c.oid,pv))
 from pg_class c cross join unnest(array['anon','authenticated']) r where c.relnamespace='public'::regnamespace and c.relkind in ('r','v')
), rls as (
 select 'rls', relname, relrowsecurity::text||'/'||relforcerowsecurity::text from pg_class where relnamespace='public'::regnamespace and relkind='r'
)
select k, count(*) n, md5(string_agg(n||'|'||coalesce(v,''),E'\n' order by (n||'|'||coalesce(v,'')) collate "C")) h from (select * from f union all select * from c union all select * from k union all select * from i union all select * from pol union all select * from t union all select * from g union all select * from rls) x group by k order by k;
