begin;

alter table briefs      add column if not exists prompt_version text not null default '';
alter table suggestions add column if not exists prompt_version text not null default '';

-- Both tables are caches, not records. Every stored brief predates the
-- situation/first_moves shape and every stored suggestion predates the new
-- voice, so clearing them is the migration, not data loss. Emptying briefs
-- here is also what lets BriefPanel drop its old-shape compatibility branch:
-- no surviving row can carry what_it_is / first_steps.
delete from briefs;
delete from suggestions;

commit;
