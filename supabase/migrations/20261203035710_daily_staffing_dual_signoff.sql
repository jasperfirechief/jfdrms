-- Track the two independent completion acknowledgements for each shift.
-- Daily Staffing uses the existing completed_at/completed_by fields.
alter table public.daily_staffing
  add column if not exists leave_swap_completed_at timestamptz,
  add column if not exists leave_swap_completed_by_user_id uuid references auth.users(id),
  add column if not exists leave_swap_completed_by_name text;

comment on column public.daily_staffing.leave_swap_completed_at is
  'Timestamp when the Leave and Swap portion of this shift was signed off complete.';
comment on column public.daily_staffing.leave_swap_completed_by_user_id is
  'Authenticated user who signed off the Leave and Swap portion of this shift.';
comment on column public.daily_staffing.leave_swap_completed_by_name is
  'Name snapshot of the user who signed off the Leave and Swap portion of this shift.';
