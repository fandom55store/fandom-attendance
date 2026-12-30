create table public.shifts (
  id bigint generated always as identity primary key,
  name text not null unique,
  start_time time not null,
  end_time time not null,
  grace_minutes int not null default 0 check (grace_minutes between 0 and 240),
  work_days smallint[] not null check (work_days <@ array[0,1,2,3,4,5,6]::smallint[] and cardinality(work_days) > 0),
  created_at timestamptz not null default now(),
  check (start_time <> end_time)
);
comment on table public.shifts is 'الشيفتات. work_days: 0 = الأحد ... 6 = السبت. لو end_time أقل من start_time يبقى الشيفت بيعدي نص الليل';

create table public.employees (
  id bigint generated always as identity primary key,
  user_id uuid unique references auth.users(id) on delete set null,
  name text not null check (length(trim(name)) > 0),
  role text not null default 'employee' check (role in ('employee','manager')),
  shift_id bigint references public.shifts(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
comment on table public.employees is 'الموظفين. اللي يسيب الشغل بيتوقف (active = false) وما بيتمسحش عشان سجله يفضل موجود';
create index employees_shift_id_idx on public.employees (shift_id);

create table public.attendance (
  id bigint generated always as identity primary key,
  employee_id bigint not null references public.employees(id) on delete restrict,
  work_date date not null,
  check_in timestamptz,
  check_out timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, work_date),
  check (check_in is not null or check_out is not null),
  check (check_out > check_in)
);
comment on table public.attendance is 'الحضور والانصراف، سطر واحد لكل موظف في اليوم. work_date بتوقيت القاهرة وبتاريخ بداية الشيفت';
create index attendance_work_date_idx on public.attendance (work_date);

create table public.correction_requests (
  id bigint generated always as identity primary key,
  employee_id bigint not null references public.employees(id) on delete restrict,
  work_date date not null,
  kind text not null check (kind in ('check_in','check_out')),
  requested_time timestamptz not null,
  reason text not null check (length(trim(reason)) between 1 and 300),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  old_time timestamptz,
  decided_by bigint references public.employees(id) on delete restrict,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'pending') = (decided_at is null)),
  check ((decided_by is null) = (decided_at is null))
);
comment on table public.correction_requests is 'طلبات تعديل بصمة منسية. old_time بيحفظ الوقت القديم قبل التعديل';
create index correction_requests_decided_by_idx on public.correction_requests (decided_by);
create index correction_requests_employee_idx on public.correction_requests (employee_id, work_date);
create unique index correction_requests_one_pending on public.correction_requests (employee_id, work_date, kind) where status = 'pending';

create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create function private.my_employee_id() returns bigint
language sql stable security definer set search_path = ''
as $$ select id from public.employees where user_id = (select auth.uid()) and active $$;

create function private.is_manager() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.employees where user_id = (select auth.uid()) and active and role = 'manager') $$;

revoke all on function private.my_employee_id(), private.is_manager() from public;
grant execute on function private.my_employee_id(), private.is_manager() to authenticated;

alter table public.shifts enable row level security;
alter table public.employees enable row level security;
alter table public.attendance enable row level security;
alter table public.correction_requests enable row level security;

revoke all on public.shifts, public.employees, public.attendance, public.correction_requests from anon, authenticated;
grant select on public.shifts, public.employees, public.attendance, public.correction_requests to authenticated;
grant insert (employee_id, work_date, kind, requested_time, reason) on public.correction_requests to authenticated;
grant select, insert, update, delete on public.shifts, public.employees, public.attendance, public.correction_requests to service_role;

create policy "active staff read shifts" on public.shifts for select to authenticated
  using ((select private.my_employee_id()) is not null);
create policy "read self or manager" on public.employees for select to authenticated
  using (id = (select private.my_employee_id()) or (select private.is_manager()));
create policy "read own or manager" on public.attendance for select to authenticated
  using (employee_id = (select private.my_employee_id()) or (select private.is_manager()));
create policy "read own or manager" on public.correction_requests for select to authenticated
  using (employee_id = (select private.my_employee_id()) or (select private.is_manager()));
create policy "request for self" on public.correction_requests for insert to authenticated
  with check (employee_id = (select private.my_employee_id()));
