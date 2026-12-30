-- الدخول بقى عن طريق سيرفر الأبلكيشن بس، فبنقفل الوصول المباشر للجداول بالكامل
drop policy "active staff read shifts" on public.shifts;
drop policy "read self or manager" on public.employees;
drop policy "read own or manager" on public.attendance;
drop policy "read own or manager" on public.correction_requests;
drop policy "request for self" on public.correction_requests;
drop function private.my_employee_id();
drop function private.is_manager();
revoke all on schema private from authenticated;
revoke all on public.shifts, public.employees, public.attendance, public.correction_requests from anon, authenticated;
revoke insert (employee_id, work_date, kind, requested_time, reason) on public.correction_requests from authenticated;

-- تعديل الشيفت بيعمل نسخة جديدة، عشان حساب الأيام القديمة ما يتغيرش
alter table public.shifts drop constraint shifts_name_key;
alter table public.shifts add column break_minutes int not null default 60 check (break_minutes between 0 and 240),
  add column active boolean not null default true;

alter table public.employees drop column user_id,
  add column can_remote boolean not null default false,
  add column tracked boolean not null default true,
  add column started_on date;
comment on column public.employees.started_on is 'يوم تسجيل الموبايل. الغياب بيتحسب من بعده';

-- اليوم ممكن يبقى فيه أكتر من فترة: دخول، خروج، رجوع، انصراف
alter table public.attendance drop constraint attendance_employee_id_work_date_key;
alter table public.attendance
  add column out_kind text check (out_kind in ('end','break','errand')),
  add column in_remote boolean not null default false,
  add column out_remote boolean not null default false,
  add column edited boolean not null default false,
  add column shift_id bigint references public.shifts(id) on delete restrict,
  add constraint attendance_out_kind_set check ((check_out is null) = (out_kind is null));
create index attendance_employee_day_idx on public.attendance (employee_id, work_date);
create index attendance_shift_idx on public.attendance (shift_id);
create unique index attendance_one_open on public.attendance (employee_id, work_date) where check_out is null;
comment on table public.attendance is 'فترات الحضور. اليوم فيه سطر أو أكتر لكل موظف. out_kind: end انصراف، break خروج شخصي، errand مأمورية شغل';

create table public.days_off (
  id bigint generated always as identity primary key,
  employee_id bigint references public.employees(id) on delete restrict,
  day date not null,
  kind text not null check (kind in ('leave','holiday')),
  note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now(),
  unique nulls not distinct (employee_id, day)
);
comment on table public.days_off is 'الإجازات. employee_id فاضي = إجازة للكل';
alter table public.days_off enable row level security;
revoke all on public.days_off from anon, authenticated;

-- جداول السيرفر بس
create table private.config (key text primary key, value text not null);
create table private.kiosks (
  id bigint generated always as identity primary key, name text not null, token_hash text unique,
  active boolean not null default true, last_seen timestamptz, created_at timestamptz not null default now());
create table private.invites (
  code_hash text primary key, employee_id bigint references public.employees(id) on delete cascade,
  kiosk_id bigint references private.kiosks(id) on delete cascade, expires_at timestamptz not null, used_at timestamptz,
  check ((employee_id is null) <> (kiosk_id is null)));
create table private.passkeys (
  id text primary key, employee_id bigint not null references public.employees(id) on delete cascade,
  public_key bytea not null, counter bigint not null default 0, transports text[] not null default '{}',
  device_id text, created_at timestamptz not null default now(), last_used_at timestamptz);
create table private.sessions (
  token_hash text primary key, employee_id bigint not null references public.employees(id) on delete cascade, expires_at timestamptz not null);
create table private.challenges (
  id uuid primary key default gen_random_uuid(), purpose text not null, challenge text not null default '',
  employee_id bigint references public.employees(id) on delete cascade, code_hash text,
  kiosk_id bigint references private.kiosks(id) on delete cascade, expires_at timestamptz not null);
create index on private.invites (employee_id);
create index on private.invites (kiosk_id);
create index on private.passkeys (employee_id);
create index on private.sessions (employee_id);
create index on private.challenges (employee_id);
create index on private.challenges (kiosk_id);
insert into private.config values ('qr_secret', encode(extensions.gen_random_bytes(32), 'hex'));
revoke all on all tables in schema private from public, anon, authenticated;
