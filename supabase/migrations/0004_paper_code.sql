-- ورقة الكود الثابت: سطر في kiosks ليه مكان على الخريطة.
-- الكود المطبوع ما بيتغيرش، فالتسجيل بيه محتاج موبايل الموظف يكون قريب من المكان.
alter table private.kiosks
  add column lat double precision check (lat between -90 and 90),
  add column lng double precision check (lng between -180 and 180),
  add column radius integer not null default 150 check (radius between 50 and 1000),
  add constraint kiosks_place check ((lat is null) = (lng is null));
