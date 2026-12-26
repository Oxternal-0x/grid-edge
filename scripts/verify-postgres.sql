-- Deterministic fixture, entirely rolled back. Run against a local test database.
begin;
insert into data_sources(id,name) values('grid-edge-test','TEST FIXTURE') on conflict do nothing;
insert into observations(source_id,region_id,source_timestamp,ingested_at,metric,location,value,units,quality)
values('grid-edge-test','MISO','2026-01-01T00:00:00Z',now(),'load.actual','TEST',100,'MW','DEMO')
on conflict(source_id,region_id,source_timestamp,metric,location) do update set value=excluded.value;
insert into observations(source_id,region_id,source_timestamp,ingested_at,metric,location,value,units,quality)
values('grid-edge-test','MISO','2026-01-01T00:00:00Z',now(),'load.actual','TEST',110,'MW','DEMO')
on conflict(source_id,region_id,source_timestamp,metric,location) do update set value=excluded.value;
do $$ begin
  if (select count(*) from observations where source_id='grid-edge-test')<>1 then raise exception 'Idempotency failed'; end if;
  if (select value from observations where source_id='grid-edge-test')<>110 then raise exception 'Revision failed'; end if;
end $$;
set local role anon;
do $$ begin
  if exists(select 1 from observations) then raise exception 'Anonymous access must be denied by RLS'; end if;
end $$;
reset role;
rollback;
