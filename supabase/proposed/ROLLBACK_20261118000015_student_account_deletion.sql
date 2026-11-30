-- Rollback for PROPOSED migration 015 (student account deletion).
-- Removes the function and the counter table. Accounts that were already deleted stay deleted: that cannot be undone.
drop function if exists public.delete_my_account();
drop table if exists private.account_deletions;
