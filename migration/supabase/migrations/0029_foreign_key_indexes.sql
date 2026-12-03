begin;
create index area_changes_actor_idx on gdap_private.area_changes(actor);
create index login_attempts_subject_idx on gdap_private.login_attempts(subject);
create index web_qr_parent_hash_idx on gdap_private.web_qr(parent_hash) where parent_hash is not null;
create index web_qr_result_hash_idx on gdap_private.web_qr(result_hash) where result_hash is not null;
commit;
