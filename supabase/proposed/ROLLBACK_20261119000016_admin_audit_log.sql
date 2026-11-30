-- Rollback for PROPOSED migration 016 (admin audit log). Safe to run twice.
-- WARNING: this deletes the recorded history. To keep it first, run (as the database owner):
--     copy (select * from private.admin_audit_log order by id) to stdout with csv header;
-- To purge old rows WITHOUT removing the feature (deliberately; the log is append-only otherwise), for one session only:
--     set session_replication_role = replica;
--     delete from private.admin_audit_log where at < now() - interval '2 years';

do $$
declare t text;
begin
  foreach t in array array['jobs', 'companies', 'company_verifications', 'reports', 'profiles', 'student_profiles',
                           'applications', 'interviews', 'resumes', 'community_posts', 'community_comments']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_admin_write on public.%I', t);
    end if;
  end loop;
end;
$$;

drop function if exists public.admin_audit_events(integer, bigint);
drop table if exists private.admin_audit_log;            -- takes its two append-only triggers with it
drop function if exists private.audit_admin_write();
drop function if exists private.audit_log_is_append_only();
