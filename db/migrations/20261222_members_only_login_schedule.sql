-- Run after the membership function is deployed. Rechecks people in the background, so leaving the
-- server is noticed even if their browser never asks. A failed run changes nothing.
select cron.schedule('gymcord-membership', '*/5 * * * *',
    $$select status from extensions.http_post('https://djxglasmtxzwvvalfzto.supabase.co/functions/v1/membership', '{"action":"sweep"}', 'application/json')$$);
