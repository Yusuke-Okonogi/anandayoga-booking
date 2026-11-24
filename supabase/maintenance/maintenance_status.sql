-- READ-ONLY: is the database maintenance layer on? (one SELECT; SQL Editor or psql)
select case
         when to_regprocedure('public.reserve_lesson(uuid)') is null then 'PRE-RELEASE (no browser write privileges exist)'
         when has_function_privilege('authenticated', 'public.reserve_lesson(uuid)', 'EXECUTE') then 'OFF (normal)'
         else 'ON (browser writes revoked)'
       end as db_maintenance,
       (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
          and has_function_privilege('authenticated', p.oid, 'EXECUTE')) as authenticated_executable_functions,
       (select count(*) from pg_class c cross join unnest(array['INSERT', 'UPDATE', 'DELETE']) pr
          where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
            and has_table_privilege('authenticated', c.oid, pr)) as authenticated_table_write_privileges;
