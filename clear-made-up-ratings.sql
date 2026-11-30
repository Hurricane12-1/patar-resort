-- Clears the made-up 4.90 rating on rooms that have no reviews.
-- Run it once in the Supabase SQL editor. It changes only rating_avg, and only where rating_count is 0.
update public.rooms set rating_avg = null where rating_count = 0;
