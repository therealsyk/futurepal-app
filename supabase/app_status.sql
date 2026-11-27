-- Estado da app (painel de admin > Estado da app): ativa, em manutenção, a encerrar (só leitura + exportar) ou encerrada.
-- Todas as apps (PC e Android) leem isto ao abrir e de 5 em 5 minutos.
create table if not exists public.app_status (
  id int primary key default 1 check (id = 1),           -- uma só linha
  mode text not null default 'active' check (mode in ('active', 'maintenance', 'closing', 'closed')),
  message text not null default '',                       -- texto mostrado às pessoas (opcional)
  until_at timestamptz,                                   -- manutenção: previsão de fim; encerramento: data em que fecha de vez
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.app_status (id) values (1) on conflict (id) do nothing;
alter table public.app_status enable row level security;
drop policy if exists app_status_read on public.app_status;
create policy app_status_read on public.app_status for select to anon, authenticated using (true);

-- Só super/admin mudam o estado; fica no registo de auditoria.
create or replace function public.admin_set_app_status(p_mode text, p_message text, p_until timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare r text; before jsonb;
begin
  select role into r from public.admins where user_id = auth.uid();
  if r is null or r not in ('super', 'admin') then raise exception 'not allowed'; end if;
  if p_mode not in ('active', 'maintenance', 'closing', 'closed') then raise exception 'invalid mode'; end if;
  if p_mode = 'closed' and r <> 'super' then raise exception 'only super can close'; end if;
  select to_jsonb(s) into before from public.app_status s where id = 1;
  update public.app_status set mode = p_mode, message = coalesce(p_message, ''), until_at = p_until, updated_at = now(), updated_by = auth.uid() where id = 1;
  begin perform public._audit('app_status', p_mode, before, jsonb_build_object('mode', p_mode, 'message', p_message, 'until', p_until), null); exception when others then null; end;
end $$;
revoke all on function public.admin_set_app_status(text, text, timestamptz) from public, anon;
grant execute on function public.admin_set_app_status(text, text, timestamptz) to authenticated;

-- Fim do projeto: apaga os dados de todas as pessoas do servidor (não apaga as contas de login da equipa).
-- Só super, só com a app ENCERRADA e depois da data de fecho. Irreversível.
create or replace function public.admin_purge_user_data(p_confirm text)
returns void language plpgsql security definer set search_path = public as $$
declare r text; st public.app_status; t text;
begin
  select role into r from public.admins where user_id = auth.uid();
  if r is distinct from 'super' then raise exception 'not allowed'; end if;
  select * into st from public.app_status where id = 1;
  if st.mode <> 'closed' then raise exception 'app not closed'; end if;
  if p_confirm <> 'APAGAR TUDO' then raise exception 'confirmation text mismatch'; end if;
  foreach t in array array['transactions', 'transfers', 'accounts', 'categories', 'goals', 'recurrings', 'salaries', 'budgets', 'settings'] loop
    if to_regclass('public.' || t) is not null then execute format('delete from public.%I', t); end if;
  end loop;
  begin perform public._audit('purge_user_data', 'all', null, null, null); exception when others then null; end;
end $$;
revoke all on function public.admin_purge_user_data(text) from public, anon;
grant execute on function public.admin_purge_user_data(text) to authenticated;
