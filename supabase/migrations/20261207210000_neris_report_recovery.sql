-- Restore retryability for finished JFDRMS reports that were never accepted by NERIS.
alter table public.neris_submissions
  add column if not exists report_id text;

create unique index if not exists neris_submissions_one_accepted_per_report
  on public.neris_submissions (incident_id, report_id)
  where report_id is not null and status = 'submitted';

create or replace function public.neris_report_already_submitted(
  p_incident_id bigint,
  p_report_id text
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  select u.app_role into v_role
  from public.users u
  where u.user_id = auth.uid() and u.active = true;
  if coalesce(v_role, '') not in ('admin', 'clerk') then
    raise exception 'Administrator or Clerk access required';
  end if;
  if p_incident_id is null or nullif(pg_catalog.btrim(p_report_id), '') is null then
    raise exception 'Incident and report identifiers are required';
  end if;
  return exists (
    select 1
    from public.neris_submissions n
    where n.incident_id = p_incident_id
      and n.report_id = pg_catalog.btrim(p_report_id)
      and n.status in ('submitted', 'accepted', 'success')
  );
end;
$function$;

create or replace function public.record_neris_submission(
  p_incident_id bigint,
  p_cad text,
  p_report_id text,
  p_neris jsonb,
  p_payload jsonb
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text;
  v_reports jsonb;
  v_match_count integer;
  v_status text;
  v_finished_at text;
  v_report_type text;
  v_detail_count integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  select u.app_role into v_role
  from public.users u
  where u.user_id = auth.uid() and u.active = true;
  if coalesce(v_role, '') not in ('admin', 'clerk') then
    raise exception 'Administrator or Clerk access required';
  end if;

  if p_incident_id is null
     or nullif(pg_catalog.btrim(p_cad), '') is null
     or nullif(pg_catalog.btrim(p_report_id), '') is null then
    raise exception 'Incident and report identifiers are required';
  end if;

  perform 1
  from public.incident_details d
  where d.incident_id = p_incident_id
    and d.cad = pg_catalog.btrim(p_cad)
  for update;
  get diagnostics v_detail_count = row_count;
  if v_detail_count <> 1 then
    raise exception 'Incident detail record not found or identifier is ambiguous';
  end if;

  select i.reports into v_reports
  from public.incidents i
  where i.cad = pg_catalog.btrim(p_cad)
  for update;
  if not found then
    raise exception 'Incident not found';
  end if;

  select count(*), max(x.value->>'status'),
         max(x.value->>'finished_at'), max(x.value->>'report_type')
    into v_match_count, v_status, v_finished_at, v_report_type
  from pg_catalog.jsonb_array_elements(coalesce(v_reports, '[]'::jsonb)) as x(value)
  where x.value->>'report_id' = p_report_id;

  if v_match_count <> 1 then
    raise exception 'Saved report not found or report identifier is ambiguous';
  end if;

  if v_report_type = 'cancelled_en_route' then
    raise exception 'Cancelled en-route records are not submitted to NERIS';
  end if;
  if not (
    v_status = 'ready_for_neris'
    or v_status in ('complete', 'completed')
    or (v_status = 'draft' and nullif(v_finished_at, '') is not null)
  ) then
    raise exception 'Only finished, unsubmitted reports can be submitted to NERIS';
  end if;

  if exists (
    select 1 from public.neris_submissions n
    where n.incident_id = p_incident_id
      and n.report_id = p_report_id
      and n.status in ('submitted', 'accepted', 'success')
  ) then
    raise exception 'NERIS already has an accepted submission for this report';
  end if;

  select pg_catalog.jsonb_agg(
    case
      when x.value->>'report_id' = p_report_id then
        x.value || pg_catalog.jsonb_build_object(
          'status', 'submitted_to_neris',
          'neris', coalesce(p_neris, '{}'::jsonb),
          'updated_at', pg_catalog.now()
        )
      else x.value
    end
    order by x.ordinality
  )
  into v_reports
  from pg_catalog.jsonb_array_elements(coalesce(v_reports, '[]'::jsonb))
       with ordinality as x(value, ordinality);

  update public.incidents
  set reports = coalesce(v_reports, '[]'::jsonb),
      updated_at = pg_catalog.now()
  where cad = pg_catalog.btrim(p_cad);

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(coalesce(v_reports, '[]'::jsonb)) x(value)
    where x.value->>'report_type' <> 'cancelled_en_route'
      and (
        x.value->>'status' in ('ready_for_neris', 'complete', 'completed', 'neris_deleted')
        or x.value->>'status' = 'draft'
      )
  ) then
    update public.incident_details
    set status = case
          when exists (
            select 1
            from pg_catalog.jsonb_array_elements(coalesce(v_reports, '[]'::jsonb)) x(value)
            where x.value->>'report_type' <> 'cancelled_en_route'
              and x.value->>'status' = 'draft'
              and nullif(x.value->>'finished_at', '') is null
          ) then 'draft'
          else 'awaiting_neris'
        end
    where incident_id = p_incident_id;
  else
    update public.incident_details
    set status = 'complete',
        completed_at = coalesce(completed_at, pg_catalog.now())
    where incident_id = p_incident_id;
  end if;

  insert into public.neris_submissions (
    incident_id, report_id, status, neris_incident_id, request_metadata,
    response_metadata, submitted_by, submitted_at
  ) values (
    p_incident_id, p_report_id, 'submitted',
    nullif(p_neris->>'neris_incident_id', ''),
    coalesce(p_payload, '{}'::jsonb) || pg_catalog.jsonb_build_object('report_id', p_report_id),
    coalesce(p_neris, '{}'::jsonb),
    auth.uid(), pg_catalog.now()
  );

  return coalesce(p_neris, '{}'::jsonb);
end;
$function$;

grant execute on function public.neris_report_already_submitted(bigint, text) to authenticated;
grant execute on function public.record_neris_submission(bigint, text, text, jsonb, jsonb) to authenticated;

-- Recover finished legacy reports whose local status was incorrectly left as Draft/Completed.
-- Never alter cancelled-en-route records or a report with a recorded accepted submission.
update public.incidents i
set reports = (
  select pg_catalog.jsonb_agg(
    case
      when r.value->>'report_type' <> 'cancelled_en_route'
       and nullif(r.value->>'finished_at', '') is not null
       and r.value->>'status' in ('draft', 'complete', 'completed')
       and not exists (
         select 1 from public.neris_submissions n
         where n.incident_id = d.incident_id
           and n.report_id = r.value->>'report_id'
           and n.status in ('submitted', 'accepted', 'success')
       )
      then r.value || pg_catalog.jsonb_build_object(
        'status', 'ready_for_neris',
        'recovered_for_neris_at', pg_catalog.now()
      )
      else r.value
    end
    order by r.ordinality
  )
  from pg_catalog.jsonb_array_elements(coalesce(i.reports, '[]'::jsonb))
       with ordinality as r(value, ordinality)
  left join public.incident_details d on d.cad = i.cad
)
where exists (
  select 1
  from pg_catalog.jsonb_array_elements(coalesce(i.reports, '[]'::jsonb)) r(value)
  left join public.incident_details d on d.cad = i.cad
  where r.value->>'report_type' <> 'cancelled_en_route'
    and nullif(r.value->>'finished_at', '') is not null
    and r.value->>'status' in ('draft', 'complete', 'completed')
    and not exists (
      select 1 from public.neris_submissions n
      where n.incident_id = d.incident_id
        and n.report_id = r.value->>'report_id'
        and n.status in ('submitted', 'accepted', 'success')
    )
);

-- Backfill response-unit timestamps only when the saved value includes its own
-- calendar date. These values are Central wall-clock times, not UTC timestamps.
-- HH:mm-only values are intentionally left untouched because the saved snapshot
-- does not reliably preserve a separate unit-event date across midnight.
update public.incident_units iu
set apparatus_id = coalesce(iu.apparatus_id, (a.value->>'apparatus_id')::bigint),
    enroute_time = coalesce(iu.enroute_time,
      case when length(a.value->'times'->>'enroute') >= 16
                 and substring(a.value->'times'->>'enroute', 5, 1) = '-'
                 and substring(a.value->'times'->>'enroute', 11, 1) = 'T'
           then (a.value->'times'->>'enroute')::timestamp at time zone 'America/Chicago' end),
    on_scene_time = coalesce(iu.on_scene_time,
      case when length(a.value->'times'->>'on_scene') >= 16
                 and substring(a.value->'times'->>'on_scene', 5, 1) = '-'
                 and substring(a.value->'times'->>'on_scene', 11, 1) = 'T'
           then (a.value->'times'->>'on_scene')::timestamp at time zone 'America/Chicago' end),
    in_service_time = coalesce(iu.in_service_time,
      case when length(a.value->'times'->>'in_service') >= 16
                 and substring(a.value->'times'->>'in_service', 5, 1) = '-'
                 and substring(a.value->'times'->>'in_service', 11, 1) = 'T'
           then (a.value->'times'->>'in_service')::timestamp at time zone 'America/Chicago' end),
    cancelled_time = coalesce(iu.cancelled_time,
      case when length(a.value->'times'->>'cancelled') >= 16
                 and substring(a.value->'times'->>'cancelled', 5, 1) = '-'
                 and substring(a.value->'times'->>'cancelled', 11, 1) = 'T'
           then (a.value->'times'->>'cancelled')::timestamp at time zone 'America/Chicago' end)
from public.incident_details d
join public.incidents i on i.cad = d.cad
cross join lateral pg_catalog.jsonb_array_elements(coalesce(i.reports, '[]'::jsonb)) r(value)
cross join lateral pg_catalog.jsonb_array_elements(
  coalesce(r.value->'data'->'responding_apparatus', '[]'::jsonb)
) a(value)
where iu.incident_id = d.incident_id
  and a.value->>'apparatus_id' is not null
  and (
    iu.apparatus_id = (a.value->>'apparatus_id')::bigint
    or (
      iu.apparatus_id is null
      and (select count(*) from public.incident_units iu2 where iu2.incident_id = d.incident_id) = 1
      and (select count(*) from pg_catalog.jsonb_array_elements(
        coalesce(r.value->'data'->'responding_apparatus', '[]'::jsonb)
      )) = 1
    )
  );

update public.incident_details d
set status = 'awaiting_neris'
where d.status in ('draft', 'complete')
  and exists (
    select 1
    from public.incidents i,
         lateral pg_catalog.jsonb_array_elements(coalesce(i.reports, '[]'::jsonb)) r(value)
    where i.cad = d.cad
      and r.value->>'status' = 'ready_for_neris'
      and r.value->>'report_type' <> 'cancelled_en_route'
  );
