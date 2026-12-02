-- Prevent more than one scheduled daily training record for a given shift date.
CREATE UNIQUE INDEX IF NOT EXISTS training_records_daily_date_shift_uidx
ON public.training_records (training_date, shift)
WHERE record_type = 'daily';
