create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as 'select null::uuid';
create schema extensions; create extension pgcrypto schema extensions;
