begin;

create table public.vacation_planner_days (
  owner_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('weekday', 'leave', 'weekend', 'holiday')),
  occasion text,
  flight_time time(0),
  plan jsonb not null default '{}'::jsonb
    check (jsonb_typeof(plan) = 'object' and octet_length(plan::text) <= 65536),
  revision bigint not null default 0,
  primary key (owner_id, day),
  check (flight_time is null or nullif(btrim(occasion), '') is not null)
);

create function public.vacation_planner_set_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  return new;
end;
$$;

revoke all on function public.vacation_planner_set_revision() from public, anon, authenticated;

create trigger vacation_planner_set_revision
before update on public.vacation_planner_days
for each row execute function public.vacation_planner_set_revision();

alter table public.vacation_planner_days enable row level security;
revoke all on table public.vacation_planner_days from public, anon, authenticated;
grant select on table public.vacation_planner_days to authenticated;
grant update (plan) on table public.vacation_planner_days to authenticated;

create policy "Owners can read their calendar"
on public.vacation_planner_days for select to authenticated
using (owner_id = (select auth.uid()));

create policy "Owners can edit their plans"
on public.vacation_planner_days for update to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

commit;
