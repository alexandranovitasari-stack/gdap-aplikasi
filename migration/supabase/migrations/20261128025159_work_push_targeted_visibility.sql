begin;
-- Reuse the inbox's access predicate, adding the primary-key restriction
-- inside the function so each push checks one event, not all inbox history.
do $migration$ declare definition text; original text;
begin
 original:=pg_get_functiondef('gdap_private.inbox_visible(uuid)'::regprocedure);
 if position('inbox_visible(subject_input uuid)' in original)=0 or position('where e.happened_at >=' in original)=0 then raise exception 'Inspect inbox access predicate before adapting push visibility';end if;
 definition:=replace(replace(original,'inbox_visible(subject_input uuid)','push_event_visible(subject_input uuid, event_input uuid)'),'where e.happened_at >=','where e.id=event_input and e.happened_at >=');
 execute definition;
 definition:=pg_get_functiondef('gdap_private.enqueue_work_push()'::regprocedure);
 if position('gdap_private.inbox_visible(d.subject) e where e.id=new.id' in definition)=0 then raise exception 'Inspect enqueue predicate';end if;
 execute replace(definition,'gdap_private.inbox_visible(d.subject) e where e.id=new.id','gdap_private.push_event_visible(d.subject,new.id)');
 definition:=pg_get_functiondef('public.gdap_push_claim()'::regprocedure);
 if position('gdap_private.inbox_visible(q.subject) e where e.id=q.event_id' in definition)=0 then raise exception 'Inspect claim predicate';end if;
 execute replace(definition,'gdap_private.inbox_visible(q.subject) e where e.id=q.event_id','gdap_private.push_event_visible(q.subject,q.event_id)');
end $migration$;
revoke all on function gdap_private.push_event_visible(uuid,uuid) from public,anon,authenticated;
commit;
