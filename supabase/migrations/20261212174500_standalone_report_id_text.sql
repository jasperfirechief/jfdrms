-- Standalone report IDs are also the user-visible YYYYMMDD-HHmm report numbers.
-- Preserve any existing UUID identifiers as their text representation.
alter table public.standalone_reports
  alter column report_id type text
  using report_id::text;
