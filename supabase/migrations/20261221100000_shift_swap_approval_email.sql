alter table public.shift_swap_requests
  add column if not exists approval_email_status text not null default 'not_sent'
    check (approval_email_status in ('not_sent','sending','sent','failed')),
  add column if not exists approval_email_started_at timestamptz,
  add column if not exists approval_email_sent_at timestamptz,
  add column if not exists approval_email_error text;

comment on column public.shift_swap_requests.approval_email_status is
  'One-time Clerk approval notification state; sending/failed states are not automatically retried to prevent duplicate email.';
