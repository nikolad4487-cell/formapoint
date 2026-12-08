-- Batch review, rights attestation, and publication as one transaction.
create function public.publish_portfolio_batch(p_ids uuid[], p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  item_count integer;
begin
  if auth.uid() is null then
    raise exception 'Potrebna je prijava administratora';
  end if;
  perform public.assert_admin();

  if p_ids is null
     or cardinality(p_ids) < 1
     or cardinality(p_ids) > 50
     or array_position(p_ids, null) is not null
     or cardinality(p_ids) <> (select count(distinct value) from unnest(p_ids) as items(value))
     or length(trim(coalesce(p_reason, ''))) < 10
     or length(p_reason) > 500 then
    raise exception 'Potrebna je jedinstvena lista do 50 datoteka i obrazloženje od 10 do 500 znakova';
  end if;

  -- Lock and validate every row before changing any of them.
  perform id
  from public.portfolio_items
  where id = any(p_ids)
    and file_path is not null
    and scan_status in ('quarantined', 'clean')
  order by id
  for update;

  get diagnostics item_count = row_count;
  if item_count <> cardinality(p_ids) then
    raise exception 'Neke datoteke nedostaju, nisu privatni prijenosi ili su odbijene';
  end if;

  update public.portfolio_items
  set scan_status = 'clean', publication_rights = true, published = true
  where id = any(p_ids);

  insert into public.audit_logs(actor_id, action, entity_id, details)
  select auth.uid(), 'portfolio.security_review_and_publish', id::text,
         jsonb_build_object('result', 'clean', 'published', true, 'reason', left(trim(p_reason), 500))
  from public.portfolio_items
  where id = any(p_ids);

  return jsonb_build_object('ok', true, 'published', item_count);
end;
$$;

revoke all on function public.publish_portfolio_batch(uuid[], text) from public, anon, authenticated;
grant execute on function public.publish_portfolio_batch(uuid[], text) to authenticated;

