create table if not exists data_sources(id text primary key,name text not null,health jsonb);
create table if not exists regions(id text primary key,name text not null,timezone text not null);
insert into regions values('MISO','Midcontinent ISO','America/Chicago') on conflict do nothing;
create table if not exists observations(id bigint generated always as identity primary key,source_id text not null references data_sources(id),region_id text not null references regions(id),source_timestamp timestamptz not null,ingested_at timestamptz not null,metric text not null,location text not null,value double precision not null,units text not null,quality text not null check(quality in ('LIVE','DELAYED','STALE','ERROR','DEMO')),metadata jsonb not null default '{}',unique(source_id,region_id,source_timestamp,metric,location));
create index if not exists observations_region_metric_time on observations(region_id,metric,source_timestamp desc);
create index if not exists observations_time on observations(source_timestamp);
create table if not exists signals(id bigint generated always as identity primary key,region_id text not null references regions(id),timestamp timestamptz not null,payload jsonb not null,unique(region_id,timestamp));
create table if not exists grid_events(id uuid primary key,region_id text not null references regions(id),start_time timestamptz not null,status text not null check(status in ('WATCHING','ACTIVE','RESOLVED')),payload jsonb not null);
create index if not exists events_region_time on grid_events(region_id,start_time desc);
create table if not exists event_timeline(event_id uuid not null references grid_events(id),timestamp timestamptz not null,text text not null,primary key(event_id,timestamp,text));
create table if not exists event_evidence(event_id uuid not null references grid_events(id),ordinal integer not null,kind text not null,text text not null,primary key(event_id,ordinal));
alter table observations enable row level security;
alter table data_sources enable row level security;
alter table regions enable row level security;
alter table signals enable row level security;
alter table grid_events enable row level security;
alter table event_timeline enable row level security;
alter table event_evidence enable row level security;
-- Server-only access through the local API. No anonymous policies or browser credentials.
-- Specialized observations share one validated metric store; avoid redundant subtype tables.
