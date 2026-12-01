-- 017: better job search (plan Stage 4, built early, ahead of the plan's gate). PROPOSED: applied nowhere real.
--
-- WHAT: adds ONE function, public.search_jobs(...). It changes no table, no policy and no existing function.
--   * Exact pass: every word of the query must appear somewhere in the listing's title, summary, company name or skills (same full-text
--     rules as today: stemming, "quotes", -minus and "or" work). Title matches rank above summary matches; company and skill matches count less.
--   * Typo pass: only when NOTHING matches exactly. A word of the query within 1 or 2 letters of a word in a title, a company name or
--     a skill ("pyhton" finds "Python") finds those listings; any one such word is enough. They come back flagged is_fuzzy, so the page
--     can say "close matches". Rules that keep wrong guesses rare: the word needs 4+ letters, must start with the same letter, and may differ
--     by 1 letter (up to 5 letters long) or 2 letters (6 or more letters; a swapped pair such as "pyhton" counts as 2).
-- WHO SEES WHAT: it runs as the caller (security invoker), so row-level security decides which listings and companies are visible,
--   exactly as for a plain query. It returns only listing ids, a score and counts.
-- NEEDS: the fuzzystrmatch extension (levenshtein). Supabase keeps extensions in the "extensions" schema.
-- ADD BEFORE REMOVE: the app uses its old search when this function is missing, so the code can ship before or after this migration.
-- LIMIT: it reads every published listing that passes the filters; fine for thousands, not for hundreds of thousands (plan: Stage 4/5, then a search service).
-- ROLLBACK: supabase/proposed/ROLLBACK_20261124000017_better_job_search.sql

create schema if not exists extensions;
create extension if not exists fuzzystrmatch with schema extensions;
grant usage on schema extensions to anon, authenticated;

create or replace function public.search_jobs(
  p_query    text,
  p_type     text    default null,
  p_mode     text    default null,
  p_level    text    default null,
  p_paid     boolean default null,
  p_location text    default null,
  p_category integer default null,
  p_limit    integer default 12,
  p_offset   integer default 0
)
returns table (job_id uuid, score real, total bigint, is_fuzzy boolean)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  q         text := btrim(left(coalesce(p_query, ''), 100));
  tsq       tsquery;
  place_p   text;     -- LIKE pattern for the location filter (the person's own % and _ are escaped, so they are not wildcards)
  fuzz      text[];   -- words long enough to be worth correcting
  page_len  integer := least(greatest(coalesce(p_limit, 12), 1), 50);
  skip_rows integer := greatest(coalesce(p_offset, 0), 0);
begin
  if q = '' then
    return;
  end if;
  tsq       := websearch_to_tsquery('english', q);
  place_p   := case when nullif(btrim(p_location), '') is null then null
                    else '%' || replace(replace(replace(btrim(left(p_location, 100)), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  fuzz := array(select t from regexp_split_to_table(lower(q), '[^a-z0-9+#]+') as t where char_length(t) between 4 and 40);

  return query
  with base as materialized (
    select j.id, j.title, j.summary, j.published_at, j.search, c.name as company
    from public.jobs j
    join public.companies c on c.id = j.company_id
    where j.status = 'published'
      and (p_type is null or j.type::text = p_type)
      and (p_mode is null or j.work_mode::text = p_mode)
      and (p_level is null or j.level::text = p_level)
      and (p_paid is not true or j.is_paid)
      and (place_p is null or j.location ilike place_p)
      and (p_category is null or j.category_id = p_category)
  ),
  scored as (
    select b.*,
           coalesce((select string_agg(k.name, ' ' order by k.name)
                     from public.job_skills js
                     join public.skills k on k.id = js.skill_id
                     where js.job_id = b.id), '') as skills_text
    from base b
  ),
  matched as (
    -- The stored title+summary index, plus the (tiny) company name and skill list: one searchable document per listing.
    select s.*, (s.search || to_tsvector('english', s.company) || to_tsvector('english', s.skills_text)) @@ tsq as hit
    from scored s
  ),
  verdict as (
    select coalesce(bool_or(m.hit), false) as any_exact from matched m
  )
  select s.id,
         (case when v.any_exact then
                 ts_rank_cd(setweight(to_tsvector('english', s.title), 'A') || setweight(to_tsvector('english', s.summary), 'B')
                            || setweight(to_tsvector('english', s.skills_text), 'B') || setweight(to_tsvector('english', s.company), 'C'),
                            tsq, 32)
               else 0.5 / (1 + fz.d)
          end)::real,
         count(*) over (),
         not v.any_exact
  from matched s
  cross join verdict v
  cross join lateral (
    -- The closest spelling among the words of the title, the company name and the skills. Only computed when nothing matched exactly.
    select case when v.any_exact then null else (
      select min(x.d)
      from (
        select extensions.levenshtein(w.word, t.term) as d, t.term
        from unnest(fuzz) as t(term)
        cross join lateral (
          select regexp_split_to_table(lower(s.title || ' ' || s.company), '[^a-z0-9+#]+') as word
          union all
          select regexp_split_to_table(lower(k.name), '[^a-z0-9+#]+')
          from public.job_skills js
          join public.skills k on k.id = js.skill_id
          where js.job_id = s.id
        ) as w
        where char_length(w.word) between 4 and 40
          and left(w.word, 1) = left(t.term, 1)
      ) x
      where x.d <= case when char_length(x.term) >= 6 then 2 else 1 end
    ) end as d
  ) fz
  where case when v.any_exact then s.hit else fz.d is not null end
  order by 2 desc, s.published_at desc nulls last, s.id
  limit page_len offset skip_rows;
end;
$$;

revoke all on function public.search_jobs(text, text, text, text, boolean, text, integer, integer, integer) from public;
grant execute on function public.search_jobs(text, text, text, text, boolean, text, integer, integer, integer) to anon, authenticated;
