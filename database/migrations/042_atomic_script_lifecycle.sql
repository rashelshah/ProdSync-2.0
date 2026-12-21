-- 042_atomic_script_lifecycle.sql
-- Smart script deletion and draft merges run as one transaction each, called by the API (service_role only):
--   - strip_scene_refs / unlink_script_scenes: clear scene tags that foreign keys cannot reach (uuid[] and jsonb)
--   - delete_project_script: file_only | reset_scenes
--   - commit_script_revision: applies every reviewed merge decision, or none of them
-- Department records and approved budget items are never deleted here. Safe to run more than once.

-- The shoot-date check fired on every location update, so a location whose dates no longer fit the project
-- schedule blocked "on delete set null" and with it any scene deletion. Only check when the dates change.
drop trigger if exists trg_locations_validate_shoot_dates on public.locations;
create trigger trg_locations_validate_shoot_dates
before insert or update of project_id, shoot_start_date, shoot_end_date on public.locations
for each row execute function public.enforce_location_shoot_dates_within_project();

-- Removes sceneId / sceneIds (and their sceneLabel) that point at the given scenes, at any depth.
create or replace function public.strip_scene_refs(p_doc jsonb, p_scene_ids text[])
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_out jsonb;
  v_key text;
  v_value jsonb;
  v_kept jsonb;
  v_unlinked boolean := false;
begin
  if jsonb_typeof(p_doc) = 'array' then
    select coalesce(jsonb_agg(public.strip_scene_refs(e.value, p_scene_ids) order by e.ordinality), '[]'::jsonb)
      into v_out
    from jsonb_array_elements(p_doc) with ordinality e;
    return v_out;
  end if;

  if jsonb_typeof(p_doc) is distinct from 'object' then
    return p_doc;
  end if;

  v_out := p_doc;
  for v_key, v_value in select * from jsonb_each(p_doc) loop
    if v_key = 'sceneId' and v_value #>> '{}' = any (p_scene_ids) then
      v_out := jsonb_set(v_out, array[v_key], 'null'::jsonb);
      v_unlinked := true;
    elsif v_key = 'sceneIds' and jsonb_typeof(v_value) = 'array' then
      select coalesce(jsonb_agg(e.value order by e.ordinality), '[]'::jsonb)
        into v_kept
      from jsonb_array_elements(v_value) with ordinality e
      where (e.value #>> '{}') is not null and (e.value #>> '{}') <> all (p_scene_ids);
      if v_kept <> v_value then
        v_out := jsonb_set(v_out, array[v_key], v_kept);
        v_unlinked := true;
      end if;
    elsif jsonb_typeof(v_value) in ('object', 'array') then
      v_out := jsonb_set(v_out, array[v_key], public.strip_scene_refs(v_value, p_scene_ids));
    end if;
  end loop;

  if v_unlinked and v_out ? 'sceneLabel' then
    v_out := jsonb_set(v_out, array['sceneLabel'], 'null'::jsonb);
  end if;
  return v_out;
end;
$$;

create or replace function public.unlink_script_scenes(p_project_id uuid, p_scene_ids uuid[])
returns void
language plpgsql
set search_path = public
as $$
declare
  v_ids text[] := p_scene_ids::text[];
  v_target record;
  v_has_scene_id boolean;
  v_has_label boolean;
begin
  if coalesce(cardinality(p_scene_ids), 0) = 0 then
    return;
  end if;

  -- Every project table with a scene_ids array (locations, wardrobe, transport, budget, cast, art, camera...).
  for v_target in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables t
      on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public'
      and c.column_name = 'scene_ids'
      and exists (
        select 1 from information_schema.columns p
        where p.table_schema = 'public' and p.table_name = c.table_name and p.column_name = 'project_id'
      )
  loop
    select
      coalesce(bool_or(column_name = 'scene_id'), false),
      coalesce(bool_or(column_name = 'scene_label'), false)
      into v_has_scene_id, v_has_label
    from information_schema.columns
    where table_schema = 'public' and table_name = v_target.table_name;

    execute format(
      'update public.%I t
          set scene_ids = kept.ids %s %s
         from (
           select s.id as row_id,
                  array(select u.x from unnest(s.scene_ids) with ordinality u(x, o) where u.x <> all ($2) order by u.o) as ids
           from public.%I s
           where s.project_id = $1 and (s.scene_ids && $2 %s)
         ) kept
        where t.id = kept.row_id',
      v_target.table_name,
      case when v_has_scene_id then ', scene_id = case when t.scene_id = any ($2) then kept.ids[1] else t.scene_id end' else '' end,
      case when v_has_label then ', scene_label = null' else '' end,
      v_target.table_name,
      case when v_has_scene_id then 'or s.scene_id = any ($2)' else '' end
    ) using p_project_id, p_scene_ids;
  end loop;

  -- The same tags kept inside JSON documents.
  for v_target in
    select c.table_name, c.column_name
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.data_type = 'jsonb'
      and (c.table_name, c.column_name) in (
        ('locations', 'metadata'),
        ('trips', 'metadata'),
        ('expenses', 'metadata'),
        ('approvals', 'metadata'),
        ('report_snapshots', 'snapshot'),
        ('project_planning_sections', 'payload')
      )
  loop
    execute format(
      'update public.%1$I
          set %2$I = public.strip_scene_refs(%2$I, $2)
        where project_id = $1
          and exists (select 1 from unnest($2) i where strpos(%2$I::text, i) > 0)',
      v_target.table_name, v_target.column_name
    ) using p_project_id, v_ids;
  end loop;
end;
$$;

create or replace function public.delete_project_script(p_project_id uuid, p_script_id uuid, p_mode text)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_script public.scripts%rowtype;
  v_mode text;
  v_scene_ids uuid[] := '{}';
  v_scenes integer := 0;
  v_proposals integer := 0;
  v_promoted uuid := null;
begin
  if p_mode not in ('file_only', 'reset_scenes') then
    raise exception 'Invalid delete mode: %', p_mode using errcode = '22023';
  end if;

  -- One script change per project at a time, also when the project has no rows to lock yet.
  perform pg_advisory_xact_lock(hashtextextended('project_script:' || p_project_id::text, 0));
  perform 1 from public.scripts where project_id = p_project_id order by id for update;
  perform 1 from public.script_scenes where project_id = p_project_id order by id for update;

  select * into v_script from public.scripts where project_id = p_project_id and id = p_script_id;
  if not found then
    raise exception 'Script revision not found.' using errcode = 'P0002';
  end if;
  if v_script.is_locked then
    raise exception 'Script revision is locked.' using errcode = '55006';
  end if;

  v_mode := case when v_script.is_active then p_mode else 'file_only' end;

  if v_mode = 'reset_scenes' then
    delete from public.ai_budget_proposals where project_id = p_project_id and status = 'pending_review';
    get diagnostics v_proposals = row_count;

    -- Scenes extracted from any draft go. Scenes added by hand (script_id is null) stay.
    select coalesce(array_agg(id), '{}') into v_scene_ids
    from public.script_scenes
    where project_id = p_project_id and script_id is not null;

    perform public.unlink_script_scenes(p_project_id, v_scene_ids);
    delete from public.script_scenes where project_id = p_project_id and id = any (v_scene_ids);
    get diagnostics v_scenes = row_count;

    -- Their pending proposals are gone too, so the next AI run has to look at the remaining scenes again.
    update public.script_scenes set last_ai_analyzed_at = null
     where project_id = p_project_id and last_ai_analyzed_at is not null;
  elsif not v_script.is_active then
    -- Keep scenes last touched by an older draft with the active one, so they do not turn into manual scenes.
    update public.script_scenes
       set script_id = (select id from public.scripts where project_id = p_project_id and is_active limit 1)
     where project_id = p_project_id and script_id = p_script_id;
  end if;

  delete from public.scripts where project_id = p_project_id and id = p_script_id;

  if v_script.is_active then
    select id into v_promoted
    from public.scripts
    where project_id = p_project_id
    order by created_at desc
    limit 1;
    update public.scripts set is_active = true where id = v_promoted;
  end if;

  return jsonb_build_object(
    'mode', v_mode,
    'wasActive', v_script.is_active,
    'draftLabel', v_script.draft_label,
    'storagePath', v_script.storage_path,
    'clearedScenesCount', v_scenes,
    'clearedProposalsCount', v_proposals,
    'promotedScriptId', v_promoted
  );
end;
$$;

-- p_plan: { replace, expectEmpty, unchanged[], merged[], inserted[], omitted[], keepActive[] }. Bodies arrive already encrypted.
create or replace function public.commit_script_revision(
  p_project_id uuid,
  p_user_id uuid,
  p_script jsonb,
  p_plan jsonb
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_script public.scripts%rowtype;
  v_draft text := p_script ->> 'draft_label';
  v_expected integer;
  v_unchanged integer;
  v_merged integer;
  v_added integer;
  v_omitted integer;
  v_omit uuid[] := array(select value::uuid from jsonb_array_elements_text(coalesce(p_plan -> 'omitted', '[]')));
  v_keep uuid[] := array(select value::uuid from jsonb_array_elements_text(coalesce(p_plan -> 'keepActive', '[]')));
  v_all uuid[];
begin
  -- One script change per project at a time, also when the project has no rows to lock yet.
  perform pg_advisory_xact_lock(hashtextextended('project_script:' || p_project_id::text, 0));
  perform 1 from public.scripts where project_id = p_project_id order by id for update;
  perform 1 from public.script_scenes where project_id = p_project_id order by id for update;

  -- A first upload skips the review step, which is only right while the project has no scenes.
  if coalesce((p_plan ->> 'expectEmpty')::boolean, false)
     and exists (select 1 from public.script_scenes where project_id = p_project_id) then
    raise exception 'Scenes were added since the upload started.' using errcode = 'PT409';
  end if;

  update public.scripts set is_active = false where project_id = p_project_id and is_active;

  insert into public.scripts (
    project_id, uploaded_by, title, draft_label, revision_color, file_format,
    storage_path, file_size_bytes, total_pages, total_scenes, is_active, is_locked
  )
  select
    p_project_id, p_user_id, s.title, s.draft_label, s.revision_color, s.file_format,
    s.storage_path, s.file_size_bytes, s.total_pages, s.total_scenes, true, false
  from jsonb_to_record(p_script) as s(
    title text, draft_label text, revision_color text, file_format text,
    storage_path text, file_size_bytes bigint, total_pages numeric, total_scenes integer
  )
  returning * into v_script;

  if coalesce((p_plan ->> 'replace')::boolean, false) then
    delete from public.ai_budget_proposals where project_id = p_project_id and status = 'pending_review';
    select coalesce(array_agg(id), '{}') into v_all from public.script_scenes where project_id = p_project_id;
    perform public.unlink_script_scenes(p_project_id, v_all);
    delete from public.script_scenes where project_id = p_project_id;
  end if;

  -- Identical content: progress stays. A scene that was omitted and is back in the draft becomes active again.
  update public.script_scenes t
     set script_id = v_script.id,
         scene_number = u.scene_number,
         sort_order = u.sort_order,
         status = case when t.status <> 'omitted' then t.status when t.wrapped_at is not null then 'wrapped' else 'drafted' end,
         revision_state = 'unchanged'
    from jsonb_to_recordset(coalesce(p_plan -> 'unchanged', '[]')) as u(id uuid, scene_number text, sort_order integer)
   where t.id = u.id and t.project_id = p_project_id;
  get diagnostics v_unchanged = row_count;

  update public.script_scenes s
     set sort_order = r.sort_order
    from jsonb_to_recordset(coalesce(p_plan -> 'reordered', '[]')) as r(id uuid, sort_order integer)
   where s.id = r.id
     and s.project_id = p_project_id;

  -- Status is read here, not from the preview, so a scene wrapped during the review stays wrapped.
  -- last_ai_analyzed_at is cleared so the next AI budget run looks at the new text.
  update public.script_scenes t
     set script_id = v_script.id,
         scene_number = m.scene_number,
         sort_order = m.sort_order,
         slugline = m.slugline,
         int_ext = m.int_ext,
         location_name = m.location_name,
         time_of_day = m.time_of_day,
         characters = array(select jsonb_array_elements_text(coalesce(m.characters, '[]'))),
         page_eighths = m.page_eighths,
         synopsis = m.synopsis,
         encrypted_body = m.encrypted_body,
         content_hash = m.content_hash,
         last_ai_analyzed_at = null,
         status = case when t.status <> 'omitted' then t.status when t.wrapped_at is not null then 'wrapped' else 'drafted' end,
         revision_state = 'revised',
         last_revised_draft = v_draft,
         revised_after_wrap = t.status = 'wrapped' or (t.status = 'omitted' and t.wrapped_at is not null),
         updated_by = p_user_id
    from jsonb_to_recordset(coalesce(p_plan -> 'merged', '[]')) as m(
      id uuid, scene_number text, sort_order integer, slugline text, int_ext text, location_name text,
      time_of_day text, characters jsonb, page_eighths integer, synopsis text, encrypted_body text, content_hash text
    )
   where t.id = m.id and t.project_id = p_project_id;
  get diagnostics v_merged = row_count;

  update public.script_scenes
     set status = 'omitted',
         revision_state = 'omitted',
         last_revised_draft = v_draft,
         updated_by = p_user_id
   where project_id = p_project_id and id = any (v_omit);
  get diagnostics v_omitted = row_count;

  v_expected := jsonb_array_length(coalesce(p_plan -> 'unchanged', '[]'))
    + jsonb_array_length(coalesce(p_plan -> 'merged', '[]'))
    + cardinality(v_omit);
  if v_unchanged + v_merged + v_omitted <> v_expected then
    raise exception 'Scenes changed since the preview.' using errcode = 'PT409';
  end if;

  update public.script_scenes set script_id = null, updated_by = p_user_id
   where project_id = p_project_id and id = any (v_keep);

  insert into public.script_scenes (
    project_id, script_id, scene_number, sort_order, slugline, int_ext, location_name, time_of_day, act_label,
    characters, page_eighths, synopsis, encrypted_body, content_hash, status, revision_state, last_revised_draft, updated_by
  )
  select
    p_project_id, v_script.id, i.scene_number, i.sort_order, i.slugline, i.int_ext, i.location_name, i.time_of_day, i.act_label,
    array(select jsonb_array_elements_text(coalesce(i.characters, '[]'))),
    i.page_eighths, i.synopsis, i.encrypted_body, i.content_hash, 'drafted',
    coalesce(i.revision_state, 'new'), case when i.revision_state = 'unchanged' then null else v_draft end, p_user_id
  from jsonb_to_recordset(coalesce(p_plan -> 'inserted', '[]')) as i(
    scene_number text, sort_order integer, slugline text, int_ext text, location_name text, time_of_day text,
    act_label text, characters jsonb, page_eighths integer, synopsis text, encrypted_body text, content_hash text,
    revision_state text
  );
  get diagnostics v_added = row_count;

  -- Pending AI proposals that only concern omitted scenes have nothing left to review.
  if cardinality(v_omit) > 0 then
    delete from public.ai_budget_proposals
     where project_id = p_project_id
       and status = 'pending_review'
       and cardinality(scene_ids) > 0
       and scene_ids <@ array(select id from public.script_scenes where project_id = p_project_id and status = 'omitted');
  end if;

  return jsonb_build_object(
    'script', to_jsonb(v_script),
    'updatedCount', v_merged,
    'addedCount', v_added,
    'omittedCount', v_omitted
  );
end;
$$;

revoke all on function public.strip_scene_refs(jsonb, text[]) from public, anon, authenticated;
revoke all on function public.unlink_script_scenes(uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.delete_project_script(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.commit_script_revision(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.strip_scene_refs(jsonb, text[]) to service_role;
grant execute on function public.unlink_script_scenes(uuid, uuid[]) to service_role;
grant execute on function public.delete_project_script(uuid, uuid, text) to service_role;
grant execute on function public.commit_script_revision(uuid, uuid, jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';
