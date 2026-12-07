-- Use the active 0700-0700 Central staffing day across A/B/C and other
-- shifts. Permanent personnel.shift does not determine on-duty status.
create or replace function private.is_on_duty()
returns boolean language sql stable security definer set search_path to ''
as $function$
  select coalesce((select private.current_role()) <> 'clerk', false)
    and exists (
      select 1 from public.personnel p
      join public.daily_personnel_assignments dpa on dpa.personnel_id=p.id
      join public.daily_app_assignments daa on daa.assignment_id=dpa.apparatus_assignment_id
      join public.daily_staffing ds on ds.staffing_id=daa.staffing_id
      where p.auth_user_id=(select auth.uid()) and p.active=true
        and ds.staffing_date=((now() at time zone 'America/Chicago')-interval '7 hours')::date
    )
$function$;

-- Incident creation and completion are available to assigned personnel and
-- administrators; an officer role alone does not count as on duty.
drop policy if exists incidents_insert on public.incidents;
create policy incidents_insert on public.incidents for insert to authenticated
with check ((select private.is_admin()) or (select private.is_on_duty()));
drop policy if exists incidents_select on public.incidents;
create policy incidents_select on public.incidents for select to authenticated
using ((select private.is_admin()) or (select private.is_on_duty()));
drop policy if exists incidents_update on public.incidents;
create policy incidents_update on public.incidents for update to authenticated
using ((select private.is_admin()) or (select private.is_on_duty()))
with check ((select private.is_admin()) or (select private.is_on_duty()));

drop policy if exists incident_details_access on public.incident_details;
create policy incident_details_access on public.incident_details for all to authenticated
using ((select private.is_admin()) or (select private.is_on_duty()))
with check ((select private.is_admin()) or (select private.is_on_duty()));

drop policy if exists incident_units_access on public.incident_units;
create policy incident_units_access on public.incident_units for all to authenticated
using ((select private.is_admin()) or (select private.is_on_duty()))
with check ((select private.is_admin()) or (select private.is_on_duty()));

-- Officer preplan entry is an on-duty action; the existing active-user read
-- policy remains in place for firefighters.
drop policy if exists "officers manage preincident plans" on public.preincident_plans;
create policy officers_manage_preincident_plans on public.preincident_plans for all to authenticated
using ((select private.is_admin()) or ((select private.is_officer()) and (select private.is_on_duty())))
with check ((select private.is_admin()) or ((select private.is_officer()) and (select private.is_on_duty())));

-- Apparatus check history is available to an assigned driver for that unit,
-- or an assigned officer for all units. Assignments from every shift count.
drop policy if exists checks_select_admin_or_current_day_assigned on public.apparatus_checks;
create policy checks_select_admin_or_current_day_assigned on public.apparatus_checks for select to authenticated
using ((select private.is_admin()) or exists (
  select 1 from public.personnel p
  join public.daily_personnel_assignments dpa on dpa.personnel_id=p.id
  join public.daily_app_assignments daa on daa.assignment_id=dpa.apparatus_assignment_id
  join public.daily_staffing ds on ds.staffing_id=daa.staffing_id
  where p.auth_user_id=(select auth.uid()) and p.active=true
    and ds.staffing_date=((now() at time zone 'America/Chicago')-interval '7 hours')::date
    and (((select private.is_officer()))
      or (daa.apparatus_id=apparatus_checks.apparatus_id and lower(trim(coalesce(dpa.assignment_role,'')))='driver'))
));

drop policy if exists checks_insert_admin_or_current_day_driver_officer on public.apparatus_checks;
create policy checks_insert_admin_or_current_day_driver_officer on public.apparatus_checks for insert to authenticated
with check ((select private.is_admin()) or (
  check_date=(now() at time zone 'America/Chicago')::date and exists (
    select 1 from public.personnel p
    join public.daily_personnel_assignments dpa on dpa.personnel_id=p.id
    join public.daily_app_assignments daa on daa.assignment_id=dpa.apparatus_assignment_id
    join public.daily_staffing ds on ds.staffing_id=daa.staffing_id
    where p.auth_user_id=(select auth.uid()) and p.active=true
      and ds.staffing_date=((now() at time zone 'America/Chicago')-interval '7 hours')::date
      and (((select private.is_officer()))
        or (daa.apparatus_id=apparatus_checks.apparatus_id and lower(trim(coalesce(dpa.assignment_role,'')))='driver'))
  )
));

drop policy if exists checks_update_admin_or_current_day_driver_officer on public.apparatus_checks;
create policy checks_update_admin_or_current_day_driver_officer on public.apparatus_checks for update to authenticated
using ((select private.is_admin()) or (
  check_date=(now() at time zone 'America/Chicago')::date and exists (
    select 1 from public.personnel p
    join public.daily_personnel_assignments dpa on dpa.personnel_id=p.id
    join public.daily_app_assignments daa on daa.assignment_id=dpa.apparatus_assignment_id
    join public.daily_staffing ds on ds.staffing_id=daa.staffing_id
    where p.auth_user_id=(select auth.uid()) and p.active=true
      and ds.staffing_date=((now() at time zone 'America/Chicago')-interval '7 hours')::date
      and (((select private.is_officer()))
        or (daa.apparatus_id=apparatus_checks.apparatus_id and lower(trim(coalesce(dpa.assignment_role,'')))='driver'))
  )
))
with check ((select private.is_admin()) or (
  check_date=(now() at time zone 'America/Chicago')::date and exists (
    select 1 from public.personnel p
    join public.daily_personnel_assignments dpa on dpa.personnel_id=p.id
    join public.daily_app_assignments daa on daa.assignment_id=dpa.apparatus_assignment_id
    join public.daily_staffing ds on ds.staffing_id=daa.staffing_id
    where p.auth_user_id=(select auth.uid()) and p.active=true
      and ds.staffing_date=((now() at time zone 'America/Chicago')-interval '7 hours')::date
      and (((select private.is_officer()))
        or (daa.apparatus_id=apparatus_checks.apparatus_id and lower(trim(coalesce(dpa.assignment_role,'')))='driver'))
  )
));
