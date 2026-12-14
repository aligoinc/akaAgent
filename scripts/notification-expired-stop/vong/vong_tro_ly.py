#!/usr/bin/env python3
"""Vòng kiểm thử lớp 2: ba hàm tự tạo lượt gửi không qua fanout (V794 bản 14/12/2026) — chỉ cụm Postgres tạm nền V739.

  python3 vong_tro_ly.py gen <seed> <thư mục>   sinh world.sql + expected.json
  python3 vong_tro_ly.py cmp <thư mục>          so actual.json với expected.json

Hàm: private.aka_agent_proactive_emit (Trợ lý aka chủ động), private.aka_agent_ai_assistant_notify (kết quả Trợ lý aka / Hẹn
lịch aka), private.ai_core_emit (phiếu Trung tâm AI, chỉ đẩy). Đáp án viết theo đặc tả: nhân viên được phép (đang hoạt động,
chưa xoá) VÀ tổ chức của nhân viên còn gói (V794) VÀ có cài đặt chưa xoá thì: đẩy khi hàm được yêu cầu đẩy + cài đặt bật đẩy
(tới mọi máy hợp lệ, trần mỗi giờ); email khi hàm được yêu cầu email + cài đặt bật email (địa chỉ đã xác nhận nằm trong danh
sách nhận, tối đa 5, trần mỗi giờ). Không được phép thì tin vẫn nằm trong app, không lượt gửi.
"""
import json
import random
import re
import sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, __import__('os').path.dirname(__file__))
from vong import VN, q, arr, setting_text, org_active, staff_allowed  # noqa: E402


def gen(seed, out):
    rnd = random.Random(seed * 7919 + 13)
    now = datetime.now(timezone.utc)
    today = now.astimezone(VN).date()
    w = {'settings': {}, 'products': [], 'staff': [], 'es': {}, 'devices': [], 'calls': []}
    cases = {}

    def case(k):
        cases[k] = cases.get(k, 0) + 1

    stop = rnd.choice(['on'] * 7 + ['off', 'TRUE', 'bật', None, '__missing__'])
    grace = rnd.choice(['3'] * 4 + ['0', '7', 'x', None, '__missing__'])
    for key, val in (('notifications.expired_stop', stop), ('notifications.expired_grace_days', grace)):
        if val != '__missing__':
            w['settings'][key] = {'value': val, 'active': True}
    w['settings']['notifications.delivery_mode'] = {'value': rnd.choice(['live'] * 5 + ['dry_run']), 'active': True}
    w['settings']['notifications.email.hourly_cap'] = {'value': str(rnd.choice([1, 2, 3, 20])), 'active': True}
    w['settings']['notifications.push.hourly_cap'] = {'value': str(rnd.choice([1, 2, 60])), 'active': True}
    case('cong_tac=%r' % stop); case('an_han=%r' % grace)

    n_staff = rnd.randint(120, 200)
    for i in range(n_staff):
        sid, org = 300000 + i, 400000 + i
        for _ in range(rnd.choice([0, 1, 1, 2, 3])):
            off = rnd.choice([rnd.randint(-200, 200), rnd.randint(-9, 2), -3, -4, 0, -1])
            day = today + timedelta(days=off)
            hh = rnd.choice([(0, 0, 0), (23, 59, 59), (12, 0, 0)])
            w['products'].append({'org': org, 'exp_day': day, 'is_deleted': rnd.choice([False] * 6 + [True, None]),
                                  'exp_utc': datetime(day.year, day.month, day.day, *hh, tzinfo=VN).astimezone(timezone.utc).isoformat()})
        st = {'id': sid, 'org': org, 'is_active': rnd.choice([True] * 9 + [False, None]), 'deleted': rnd.random() < 0.05}
        w['staff'].append(st)
        if rnd.random() < 0.9:
            rec = ['tl%d.%d@x.vn' % (sid, k) for k in range(rnd.choice([1, 1, 2, 6]))]
            ver = [e for e in rec if rnd.random() < 0.85]
            w['es'][sid] = {'is_enabled': rnd.random() < 0.8, 'is_delete': rnd.random() < 0.05, 'push_enabled': rnd.random() < 0.7,
                            'push_cap': rnd.choice([None, None, 1, 2]), 'recipients': rec, 'verified': ver}
        for d in range(rnd.choice([0, 1, 1, 2])):
            kind = rnd.choice(['ok'] * 5 + ['het_han', 'thu_hoi', 'tat'])
            w['devices'].append({'id': len(w['devices']) + 1, 'staff': sid, 'org': org, 'kind': kind, 'ok': kind == 'ok'})
            case('may=' + kind)
    staff_ids = [s['id'] for s in w['staff']]
    for c in range(rnd.randint(350, 600)):
        sid = rnd.choice(staff_ids)
        kind = rnd.choice(['emit', 'emit', 'notify', 'notify', 'core'])
        call = {'seq': c + 1, 'kind': kind, 'staff': sid}
        if kind == 'emit':
            call.update(sub=rnd.choice(['new', 'remind']), push=rnd.random() < 0.7, email=rnd.random() < 0.7,
                        org_lech=rnd.random() < 0.05)
        elif kind == 'notify':
            call.update(sched=rnd.random() < 0.6, bell=rnd.random() < 0.9, s_push=rnd.choice([True, False, None]),
                        s_email=rnd.random() < 0.5)
        else:
            call.update(push=rnd.random() < 0.8)
        case('goi_%s' % kind)
        w['calls'].append(call)

    with open(out + '/world.sql', 'w') as f:
        write_sql(f, w)
    o = oracle(w, today)
    json.dump({'calls': o}, open(out + '/expected.json', 'w'), ensure_ascii=False, indent=0)
    json.dump({'seed': seed, 'today': today.isoformat(), 'cases': cases}, open(out + '/meta.json', 'w'), ensure_ascii=False, indent=1)
    print('lớp 2 seed %d: %d nhân viên, %d gói, %d máy, %d lần gọi' % (seed, n_staff, len(w['products']), len(w['devices']), len(w['calls'])))


def oracle(w, today):
    staff = {s['id']: s for s in w['staff']}
    deliv = []   # (call seq, staff, channel, dest, status, code)
    live = setting_text(w['settings'], 'notifications.delivery_mode', 'dry_run') == 'live'

    def int_setting(key, default):
        v = setting_text(w['settings'], key, str(default)).strip(' ')
        return int(v) if re.fullmatch(r'[0-9]{1,6}', v) else default

    res = []
    for c in w['calls']:
        st = staff[c['staff']]
        out = {'nid': True, 'rows': []}
        if c['kind'] == 'notify' and c['sched'] and not c['bell']:
            res.append({'nid': False, 'rows': []}); continue
        if c['kind'] == 'emit':
            want_push, want_email = c['push'], c['email']
        elif c['kind'] == 'notify':
            if c['sched']:
                want_push, want_email = c['s_push'] is not False, c['s_email']
            else:
                want_push, want_email = True, False
        else:
            want_push, want_email = c['push'], False
        es = w['es'].get(c['staff'])
        if es is not None and es['is_delete']:
            es = None
        ok = staff_allowed(st) and org_active(w, st['org'], today)
        if ok and es is not None:
            if want_push and es['push_enabled']:
                cap = es['push_cap'] if es['push_cap'] is not None else int_setting('notifications.push.hourly_cap', 60)
                recent = sum(1 for d in deliv if d[1] == c['staff'] and d[2] == 'push' and d[4] in ('pending', 'sending', 'retrying', 'sent'))
                for dv in sorted([d for d in w['devices'] if d['staff'] == c['staff'] and d['ok']], key=lambda d: d['id'])[:10]:
                    status = 'skipped' if (not live or recent >= cap) else 'pending'
                    code = 'dry_run' if not live else ('hourly_cap' if recent >= cap else None)
                    deliv.append((c['seq'], c['staff'], 'push', 'device:%d' % dv['id'], status, code))
            # ai_core_emit không bao giờ gửi email.
            if c['kind'] != 'core' and want_email and es['is_enabled']:
                emails = [e for e in es['recipients'] if e in es['verified']][:5]
                if emails:
                    cap = int_setting('notifications.email.hourly_cap', 20)
                    recent = len({d[0] for d in deliv if d[1] == c['staff'] and d[2] == 'email' and d[4] in ('pending', 'sending', 'retrying', 'sent')})
                    for e in dict.fromkeys(emails):
                        status = 'pending' if live and recent < cap else 'skipped'
                        code = 'dry_run' if not live else ('hourly_cap' if recent >= cap else None)
                        deliv.append((c['seq'], c['staff'], 'email', e, status, code))
        out['rows'] = sorted('%s|%s|%s|%s' % (d[2], d[3], d[4], d[5]) for d in deliv if d[0] == c['seq'])
        res.append(out)
    return res


def write_sql(f, w):
    p = f.write
    p('\\set ON_ERROR_STOP 1\nSET client_min_messages = error;\nBEGIN;\nSET LOCAL aka.notification_center_write = \'on\';\n')
    w['settings']['notifications.enabled'] = {'value': 'true', 'active': True}
    for key in ('notifications.expired_stop', 'notifications.expired_grace_days', 'notifications.delivery_mode',
                'notifications.email.hourly_cap', 'notifications.push.hourly_cap', 'notifications.enabled'):
        p('DELETE FROM public.auto_system_settings WHERE key = %s;\n' % q(key))
        row = w['settings'].get(key)
        if row is not None:
            p('INSERT INTO public.auto_system_settings (key, value, is_active) VALUES (%s, %s, true);\n' % (q(key), q(row['value'])))
    p('INSERT INTO public.org_organization (id, name) OVERRIDING SYSTEM VALUE VALUES %s;\n' % ','.join(
        '(%d, %s)' % (s['org'], q('TC')) for s in w['staff']))
    # Tổ chức dự phòng cho ca "tổ chức của lời gọi khác tổ chức của nhân viên".
    p("INSERT INTO public.org_organization (id, name) OVERRIDING SYSTEM VALUE VALUES (499999, 'khac');\n")
    p("INSERT INTO public.org_organization_product (organization_id, product_name, expiration_date, is_deleted) VALUES (499999, 'con han', now() + interval '1 year', false);\n")
    if w['products']:
        p('INSERT INTO public.org_organization_product (organization_id, product_name, expiration_date, is_deleted) VALUES %s;\n' % ','.join(
            '(%d, %s, %s, %s)' % (x['org'], q('goi'), q(x['exp_utc']), q(x['is_deleted'])) for x in w['products']))
    p('INSERT INTO public.org_staff (id, organization_id, name, username, is_active, deleted_at) OVERRIDING SYSTEM VALUE VALUES %s;\n' % ','.join(
        '(%d, %d, %s, %s, %s, %s)' % (s['id'], s['org'], q('NV'), q('tl%d' % s['id']), q(s['is_active']), 'now()' if s['deleted'] else 'NULL')
        for s in w['staff']))
    for sid, e in w['es'].items():
        org = sid + 100000
        p('INSERT INTO public.auto_email_notification_settings (staff_id, organization_id, is_enabled, is_delete, push_enabled, hourly_push_cap, '
          'recipient_emails, verified_emails) VALUES (%d, %d, %s, %s, %s, %s, %s, %s);\n' % (
              sid, org, q(e['is_enabled']), q(e['is_delete']), q(e['push_enabled']), q(e['push_cap']), arr(e['recipients']), arr(e['verified'])))
    for d in w['devices']:
        sess = '00000000-0000-4000-8000-%012d' % d['id']
        p("INSERT INTO public.auto_control_sessions (id, staff_id, organization_id, client_type, expires_at, revoked_at) VALUES "
          "(%s, %d, %d, 'native', %s, %s);\n" % (q(sess), d['staff'], d['org'], "now() - interval '1 hour'" if d['kind'] == 'het_han' else "now() + interval '30 days'",
                                                'now()' if d['kind'] == 'thu_hoi' else 'NULL'))
        p("INSERT INTO public.auto_notification_devices (id, staff_id, organization_id, control_session_id, installation_id, platform, bundle_id, provider, "
          "push_token, apns_environment, permission_status, is_enabled, is_active, app_version) OVERRIDING SYSTEM VALUE VALUES (%d, %d, %d, %s, gen_random_uuid(), "
          "'ios', 'net.akabiz.agent', 'apns', %s, 'production', 'granted', %s, true, '1.2.0');\n" % (
              d['id'], d['staff'], d['org'], q(sess), q('%064x' % (d['id'] * 7919 + 1)), q(d['kind'] != 'tat')))
    p('COMMIT;\n')
    p('''CREATE TABLE vong_call (seq int PRIMARY KEY, nid bigint);
CREATE FUNCTION vong_sig(p_staff bigint, p_org bigint) RETURNS bigint LANGUAGE sql AS $$
  INSERT INTO private.auto_assistant_signals (staff_id, organization_id, code, subject_key, status, data)
  VALUES (p_staff, p_org, 'A4', 'vong:' || clock_timestamp(), 'pending', '{}') RETURNING id $$;
CREATE FUNCTION vong_msg(p_staff bigint, p_org bigint, p_sched boolean, p_notify jsonb) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_t bigint; v_s bigint; v_m bigint;
BEGIN
  SELECT id INTO v_t FROM public.ai_message_thread WHERE org_staff_id = p_staff AND name = 'vong' LIMIT 1;
  IF v_t IS NULL THEN
    INSERT INTO public.ai_message_thread (project_id, project_version, name, first_question, organization_id, org_staff_id, intake_data, source, request_id)
    VALUES (10, 1, 'vong', 'Hỏi', p_org, p_staff, '{"kind":"conversation"}', 'web', gen_random_uuid()) RETURNING id INTO v_t;
  END IF;
  IF p_sched THEN
    INSERT INTO public.ai_schedule (organization_id, org_staff_id, name, prompt, repeat_kind, once_at, notify, source, created_by, request_id)
    VALUES (p_org, p_staff, 'Lịch', 'Báo cáo', 'once', now(), p_notify, 'web', 'user', gen_random_uuid()) RETURNING id INTO v_s;
  END IF;
  INSERT INTO public.ai_message (thread_id, seq, request_id, question, answer, status, thread_rev, deadline_at, assistant_staff_id, schedule_id, brief, review)
  VALUES (v_t, (SELECT coalesce(max(seq), 0) + 1 FROM public.ai_message WHERE thread_id = v_t), gen_random_uuid(), 'Câu hỏi', 'Xong rồi.', 'hoàn thành', 1, now(),
          p_staff, v_s, '{"title":"Việc"}', '{}') RETURNING id INTO v_m;
  RETURN v_m;
END $$;
CREATE FUNCTION vong_notice(p_staff bigint, p_org bigint) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_j bigint; v_n bigint;
BEGIN
  INSERT INTO private.ai_core_jobs (role, kind, staff_id, organization_id, status) VALUES ('xu_ly', 'xem_ngay', p_staff, p_org, 'xong') RETURNING id INTO v_j;
  INSERT INTO private.ai_core_notices (job_id, staff_id, organization_id, code, subject_key, title, body, urgency, status, send_after)
  VALUES (v_j, p_staff, p_org, 'K3', 'vong:' || clock_timestamp(), 'Gợi ý', 'Thân', 'trong_ngay', 'cho_gui', now()) RETURNING id INTO v_n;
  RETURN v_n;
END $$;
''')
    staff = {s['id']: s for s in w['staff']}
    p('DO $c$ BEGIN\n')
    for c in w['calls']:
        sid = c['staff']
        org = staff[sid]['org']
        if c['kind'] == 'emit':
            porg = 499999 if c['org_lech'] else org
            expr = 'private.aka_agent_proactive_emit(%d, %d, ARRAY[vong_sig(%d, %d)], %s, %s, %s)' % (sid, porg, sid, porg, q(c['sub']), q(c['push']), q(c['email']))
        elif c['kind'] == 'notify':
            notify = {'bell': c['bell'], 'email': c['s_email']}
            if c['s_push'] is not None:
                notify['push'] = c['s_push']
            expr = 'private.aka_agent_ai_assistant_notify(vong_msg(%d, %d, %s, %s::jsonb))' % (sid, org, q(c['sched']), q(json.dumps(notify)))
        else:
            expr = 'private.ai_core_emit(vong_notice(%d, %d), %s, now())' % (sid, org, q(c['push']))
        p('  INSERT INTO vong_call VALUES (%d, %s);\n' % (c['seq'], expr))
    p('END $c$;\n')


DUMP = """SELECT json_build_object('today', to_char(now() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'), 'calls',
  (SELECT json_agg(json_build_object('nid', c.nid IS NOT NULL, 'rows', coalesce((SELECT json_agg(d.channel || '|' || d.destination || '|' || d.status || '|'
     || coalesce(d.last_error_code, 'None') ORDER BY d.channel, d.destination) FROM public.auto_notification_deliveries d WHERE d.notification_id = c.nid), '[]'::json))
   ORDER BY c.seq) FROM vong_call c))"""


def cmp_(out):
    exp = json.load(open(out + '/expected.json'))['calls']
    act = json.load(open(out + '/actual.json'))
    meta = json.load(open(out + '/meta.json'))
    if act['today'] != meta['today']:
        print('SANG NGÀY MỚI giữa lúc chạy, chạy lại'); sys.exit(3)
    a = act['calls'] or []
    errs = []
    if len(a) != len(exp):
        errs.append('so_lan_goi mong %d có %d' % (len(exp), len(a)))
    for i, (e, x) in enumerate(zip(exp, a)):
        x['rows'] = sorted(x['rows'])
        if e != x:
            errs.append('goi #%d: mong %r, có %r' % (i + 1, e, x))
    rows = sum(len(e['rows']) for e in exp)
    print('lớp 2 so khớp %d lần gọi (%d lượt gửi mong đợi): %d lệch' % (len(exp), rows, len(errs)))
    for x in errs[:30]:
        print('  LỆCH', x)
    json.dump(errs, open(out + '/lech.json', 'w'), ensure_ascii=False, indent=0)
    sys.exit(1 if errs else 0)


if __name__ == '__main__':
    if sys.argv[1] == 'gen':
        gen(int(sys.argv[2]), sys.argv[3])
    elif sys.argv[1] == 'dump':
        print(DUMP)
    else:
        cmp_(sys.argv[2])
