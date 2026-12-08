SELECT json_build_object('n', cardinality(v_accounts), 'bad', (SELECT count(*)
        FROM unnest(v_accounts, v_bindings) AS t(account_id, binding_id)
        WHERE NOT EXISTS (
          SELECT 1
          FROM private.auto_zalo_server_session_handoff AS h
          JOIN public.auto_accounts AS a ON a.id = h.account_id AND a.organization_id = h.organization_id
          JOIN public.org_organization AS o ON o.id = h.organization_id
          JOIN public.chat_zalo_account_organization AS b
            ON b.id = t.binding_id AND b.auto_account_id = t.account_id AND b.organization_id = h.organization_id
          WHERE h.account_id = t.account_id
            AND o.use_new_zalo_runtime
            AND NOT public.aka_agent_app_access_chat_runtime(h.organization_id, true)
            AND NOT public.aka_agent_app_access_separate(h.organization_id)
            AND a.flatform_type = 'zalo' AND a.is_zalo_server AND NOT a.is_zalo_show_web AND a.is_active AND NOT a.is_delete
            AND (h.direction = 'to_vps' OR (h.direction = 'to_fly' AND h.completed_at IS NULL))
            AND NOT b.is_active AND b.session_ciphertext IS NOT NULL AND b.session_format_version IS NOT NULL
            AND NOT EXISTS (
              SELECT 1 FROM public.chat_zalo_account_organization AS x
              WHERE x.auto_account_id = t.account_id AND x.organization_id = h.organization_id AND x.is_active
                AND x.session_ciphertext IS NOT NULL AND x.session_format_version IS NOT NULL)
            AND NOT EXISTS (
              SELECT 1 FROM public.chat_zalo_account_organization AS y
              WHERE y.chat_zalo_account_id = b.chat_zalo_account_id AND y.organization_id = h.organization_id
                AND y.is_active AND y.auto_account_id <> t.account_id))),
  'fp', md5(array_to_string(ARRAY(SELECT a::text || ':' || b::text FROM unnest(v_accounts, v_bindings) AS u(a, b) ORDER BY a), ',')))
FROM (SELECT ARRAY[3697,3801,3828,4011,4083,4142,4191,4288,4293,4427,4430,4538,4539,4540,4705,4706,4733,4852,4882,4923,4944,5069,5075,5132,5671,5777,5802,5842,5846,5950,6009,6017,6632,6680,7626,11742,11748,11800,11826,11931,11947,12109,12195,12197,12215,12272,12279,12332,12461,12471,12486,12549,12556,12572,12576,12577,12578,12579,12621,12634,12646,12673,12690,12706,12710,12723,12759,12784,13026,13065,13066,13067,13068,13107,13179,13196,13245,13280,13294,13302,13319,13332,13333,13334,13373,13378,13381,13432,13487,13552,13741,13884,13885,13886,13900,13901]::bigint[] AS v_accounts, ARRAY[1020,1021,1039,731,1040,1041,1042,1025,1102,1103,1043,1026,1027,1028,1029,1030,1044,1045,1046,1031,1047,1049,1032,1054,1057,1104,1058,1086,1087,1059,1060,1061,1063,1071,1070,1176,1163,1179,1190,1213,1217,1281,1311,1312,1322,1338,1343,1374,1424,1427,1435,1454,1457,1467,1470,1471,1472,1473,1494,1496,1504,1526,1534,1549,1550,1558,1576,1592,1707,1736,1737,1739,1740,1760,1800,1803,1819,1830,1835,1842,1846,1849,1850,1851,1861,1863,1865,1879,1903,1948,2141,2232,2231,2228,2233,2234]::bigint[] AS v_bindings) AS lists;