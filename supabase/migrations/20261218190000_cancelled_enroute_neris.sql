-- Permit completed Cancelled En Route records to be submitted to NERIS.
-- Keep the existing authorization, duplicate-submission guard, report status
-- transition, and incident_details completion behavior.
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

  if not (
    (v_report_type = 'cancelled_en_route' and v_status in ('complete', 'completed'))
    or (v_report_type <> 'cancelled_en_route' and (
      v_status = 'ready_for_neris'
      or v_status in ('complete', 'completed')
      or (v_status = 'draft' and nullif(v_finished_at, '') is not null)
    ))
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
        ) || case
          when v_report_type = 'cancelled_en_route'
            then pg_catalog.jsonb_build_object('moved_to_incident_reports', true)
          else '{}'::jsonb
        end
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

grant execute on function public.record_neris_submission(bigint, text, text, jsonb, jsonb) to authenticated;

-- A completed cancellation with no separate incident/PCR report is a completed
-- incident, not a draft. Do not change incidents that still have another report.
update public.incident_details d
set status = 'complete',
    completed_at = coalesce(d.completed_at, pg_catalog.now())
where d.status = 'draft'
  and exists (
    select 1
    from public.incidents i
    cross join lateral pg_catalog.jsonb_array_elements(coalesce(i.reports, '[]'::jsonb)) r(value)
    where i.cad = d.cad
      and r.value->>'report_type' = 'cancelled_en_route'
      and r.value->>'status' in ('complete', 'completed')
  )
  and not exists (
    select 1
    from public.incidents i
    cross join lateral pg_catalog.jsonb_array_elements(coalesce(i.reports, '[]'::jsonb)) r(value)
    where i.cad = d.cad
      and r.value->>'report_type' <> 'cancelled_en_route'
  );
