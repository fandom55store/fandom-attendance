-- المرتبات والسلف وتقفيل الشهر. كل المبالغ بالجنيه الصحيح.
alter table public.employees add column leave_days int check (leave_days between 0 and 90);
comment on column public.employees.leave_days is 'رصيد الإجازات بمرتب في السنة. فاضي = مش متحدد';

alter table public.days_off drop constraint days_off_kind_check,
  add constraint days_off_kind_check check (kind in ('leave','unpaid','holiday'));
comment on table public.days_off is 'الإجازات. employee_id فاضي = إجازة للكل. leave بمرتب، unpaid من غير مرتب، holiday رسمية';

create table public.salaries (
  employee_id bigint not null references public.employees(id) on delete restrict,
  from_month date not null check (extract(day from from_month) = 1),
  amount int not null check (amount between 0 and 1000000),
  set_by bigint references public.employees(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (employee_id, from_month)
);
comment on table public.salaries is 'المرتب الأساسي. كل تغيير سطر جديد بيمشي من أول from_month';

create table public.pay_items (
  id bigint generated always as identity primary key,
  employee_id bigint not null references public.employees(id) on delete restrict,
  month date not null check (extract(day from month) = 1),
  kind text not null check (kind in ('bonus','penalty','deduction')),
  amount int not null check (amount between 1 and 1000000),
  reason text not null check (length(trim(reason)) between 1 and 200),
  created_by bigint references public.employees(id) on delete restrict,
  created_at timestamptz not null default now()
);
comment on table public.pay_items is 'مكافأة أو جزاء أو خصم تاني، بسبب، على شهر معين';

create table public.advances (
  id bigint generated always as identity primary key,
  employee_id bigint not null references public.employees(id) on delete restrict,
  day date not null,
  amount int not null check (amount between 1 and 1000000),
  installment int not null,
  start_month date not null check (extract(day from start_month) = 1),
  method text not null check (method in ('cash','instapay','vodafone','bank')),
  note text not null default '' check (length(note) <= 200),
  created_by bigint references public.employees(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (installment between 1 and amount)
);
comment on table public.advances is 'السلف. الباقي = amount ناقص مجموع advance_payments';

create table public.payroll_months (
  month date primary key check (extract(day from month) = 1),
  closed_at timestamptz not null default now(),
  closed_by bigint references public.employees(id) on delete restrict
);
comment on table public.payroll_months is 'الشهور المقفولة. الشهر المقفول ما بيتعدلش';

create table public.advance_payments (
  id bigint generated always as identity primary key,
  advance_id bigint not null references public.advances(id) on delete restrict,
  amount int not null check (amount > 0),
  day date not null,
  month date references public.payroll_months(month) on delete cascade,
  created_by bigint references public.employees(id) on delete restrict,
  created_at timestamptz not null default now()
);
comment on table public.advance_payments is 'سداد السلف. month مكتوب = اتخصم من مرتب الشهر ده، فاضي = الموظف دفعه بإيده';

create table public.pay_reviews (
  employee_id bigint not null references public.employees(id) on delete restrict,
  month date not null check (extract(day from month) = 1),
  paid_days int check (paid_days between 0 and 30),
  minutes int check (minutes >= 0),
  absent_days numeric(3,1) check (absent_days between 0 and 31),
  ot_minutes int check (ot_minutes >= 0),
  ot_percent int check (ot_percent between 0 and 200),
  advance int check (advance >= 0),
  note text not null default '' check (length(note) <= 200),
  updated_by bigint references public.employees(id) on delete restrict,
  updated_at timestamptz not null default now(),
  primary key (employee_id, month)
);
comment on table public.pay_reviews is 'اللي المدير غيّره في مراجعة الشهر. الخانة الفاضية = زي ما السيستم حسب';

create table public.payslips (
  month date not null references public.payroll_months(month) on delete cascade,
  employee_id bigint not null references public.employees(id) on delete restrict,
  net int not null check (net >= 0),
  data jsonb not null,
  paid_at timestamptz,
  paid_method text check (paid_method in ('cash','instapay','vodafone','bank')),
  paid_by bigint references public.employees(id) on delete restrict,
  primary key (month, employee_id),
  check ((paid_at is null) = (paid_method is null))
);
comment on table public.payslips is 'كشف المرتب زي ما اتقفل. data فيها كل السطور';

create index on public.salaries (set_by);
create index on public.pay_items (month, employee_id);
create index on public.pay_items (employee_id);
create index on public.pay_items (created_by);
create index on public.advances (employee_id);
create index on public.advances (created_by);
create index on public.advance_payments (advance_id);
create index on public.advance_payments (month);
create index on public.advance_payments (created_by);
create index on public.pay_reviews (updated_by);
create index on public.payroll_months (closed_by);
create index on public.payslips (employee_id);
create index on public.payslips (paid_by);

alter table public.salaries enable row level security;
alter table public.pay_items enable row level security;
alter table public.advances enable row level security;
alter table public.advance_payments enable row level security;
alter table public.pay_reviews enable row level security;
alter table public.payroll_months enable row level security;
alter table public.payslips enable row level security;
revoke all on public.salaries, public.pay_items, public.advances, public.advance_payments, public.pay_reviews, public.payroll_months, public.payslips from anon, authenticated;
