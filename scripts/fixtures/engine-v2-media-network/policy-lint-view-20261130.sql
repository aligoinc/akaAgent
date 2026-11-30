CREATE VIEW public.aka_agent_engine_policy_lint AS
 SELECT 'missing_catch_all'::text AS issue,
    ((p.platform || ' / '::text) || ph.phase) AS subject
   FROM (( VALUES ('zalo'::text), ('facebook'::text), ('email'::text)) p(platform)
     CROSS JOIN ( VALUES ('before_send'::text), ('in_flight'::text), ('after_send'::text)) ph(phase))
  WHERE (NOT (EXISTS ( SELECT 1
           FROM auto_outcome_signal_rules r
          WHERE (r.is_active AND (r.signal_kind = 'engine'::text) AND (r.pattern = '*'::text) AND (r.platform = ANY (ARRAY[p.platform, 'system'::text])) AND ((r.phase IS NULL) OR (r.phase = ph.phase)) AND (r.action_code IS NULL)))))
UNION ALL
 SELECT 'error_without_class'::text AS issue,
    e.error_code AS subject
   FROM auto_error e
  WHERE (e.is_active AND (NOT e.is_delete) AND (e.error_class IS NULL))
UNION ALL
 SELECT 'policy_on_inactive_error'::text AS issue,
    (p.id)::text AS subject
   FROM (auto_outcome_policies p
     JOIN auto_error e ON ((e.error_code = p.error_code)))
  WHERE (p.is_active AND (NOT p.is_delete) AND ((NOT e.is_active) OR e.is_delete))
UNION ALL
 SELECT 'rule_on_inactive_error'::text AS issue,
    (r.id)::text AS subject
   FROM (auto_outcome_signal_rules r
     JOIN auto_error e ON ((e.error_code = r.error_code)))
  WHERE (r.is_active AND ((NOT e.is_active) OR e.is_delete))
UNION ALL
 SELECT 'status_group_mismatch'::text AS issue,
    (((s.id)::text || ':'::text) || s.code) AS subject
   FROM ((((auto_status s
     LEFT JOIN auto_system_statuses ss ON ((ss.code = s.system_status_code)))
     LEFT JOIN LATERAL aka_agent_status_semantics(s.id) sem(status_id, root_status_id, status_code, status_value, report_group, counts_as_delivered, progress_rank) ON (true))
     LEFT JOIN auto_status p ON ((p.id = s.parent_status_id)))
     LEFT JOIN auto_system_statuses ps ON ((ps.code = p.system_status_code)))
  WHERE ((s.component_type = 'campaign_detail'::text) AND (NOT s.is_delete) AND ((sem.report_group IS NULL) OR (sem.report_group IS DISTINCT FROM ss.report_group) OR ((s.parent_status_id IS NOT NULL) AND (ps.report_group IS DISTINCT FROM ss.report_group))))
UNION ALL
 SELECT 'detail_status_differs_from_auto_error'::text AS issue,
    ((((((x.error_code || ' × '::text) || COALESCE(x.action_code, '*'::text)) || ': auto_error='::text) || x.legacy_value) || ' / engine='::text) || x.engine_value) AS subject
   FROM ( SELECT e.error_code,
            a.action_code,
            ls.id AS legacy_id,
            ls.status_value AS legacy_value,
            es.id AS engine_id,
            es.status_value AS engine_value
           FROM (((auto_error e
             CROSS JOIN LATERAL unnest(COALESCE(e.zalo_action_codes, ARRAY[NULL::text])) a(action_code))
             CROSS JOIN LATERAL ( SELECT st.id,
                    st.status_value
                   FROM auto_status st
                  WHERE ((st.component_type = 'campaign_detail'::text) AND (NOT st.is_delete) AND
                        CASE
                            WHEN ((e.detail_mode = 'override'::text) AND (e.detail_status_id IS NOT NULL)) THEN (st.id = e.detail_status_id)
                            ELSE (lower(btrim(st.status_value)) = lower(btrim(e.detail_status)))
                        END)
                  ORDER BY st.id
                 LIMIT 1) ls)
             CROSS JOIN LATERAL ( SELECT st.id,
                    st.status_value
                   FROM (auto_outcome_policies op
                     JOIN auto_status st ON ((st.id = op.detail_status_id)))
                  WHERE (op.is_active AND (NOT op.is_delete) AND (op.error_code = e.error_code) AND (op.detail_status_id IS NOT NULL) AND (op.status_id IS NULL) AND (op.campaign_action_id IS NULL) AND (op.runtime_target IS NULL) AND ((op.action_code = a.action_code) OR (op.action_code IS NULL)))
                  ORDER BY (op.action_code IS NULL), op.id
                 LIMIT 1) es)
          WHERE (e.is_active AND (NOT e.is_delete) AND ((e.detail_status IS NOT NULL) OR ((e.detail_mode = 'override'::text) AND (e.detail_status_id IS NOT NULL))))) x
  WHERE (x.legacy_id IS DISTINCT FROM x.engine_id);
