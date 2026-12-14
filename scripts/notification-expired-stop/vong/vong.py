#!/usr/bin/env python3
"""Vòng kiểm thử V794 + từ chối nhận email + cài đặt tắt email (chỉ cụm Postgres tạm, không chạm DB thật).

  python3 vong.py gen  <seed> <thư mục ra>     sinh world.sql (dữ liệu + kịch bản) và expected.json (đáp án độc lập)
  python3 vong.py cmp  <thư mục ra>            so actual.json (do vong.sh xuất) với expected.json

Đáp án viết lại từ ĐẶC TẢ (luật đã chốt + hành vi của từng hàm đọc trên production 14/12/2026), không dùng lại biểu thức SQL:
  - V794: tổ chức không còn dòng gói chưa xoá có ngày hết hạn (giờ VN) >= hôm nay - ân hạn thì: không lập Chào ngày mới /
    báo cáo định kỳ; fanout không tạo lượt gửi (last_error = package_expired), trừ system.verify_email / system.test.
  - Từ chối nhận email (aka_agent_notification_email_opt_out): bỏ địa chỉ khỏi danh sách nhận + đã xác nhận, hết địa chỉ thì
    tắt kênh, lượt chờ gửi tới địa chỉ đó thành skipped / email_opt_out.
  - Cài đặt tắt email: settings.is_enabled = false hoặc subscription.email_enabled = false thì không gửi email.
Dữ liệu cố tình sai lệch: email viết hoa / có khoảng trắng / NBSP / trùng, đã xác nhận nằm ngoài danh sách nhận, hơn 5 địa chỉ,
is_deleted NULL, nhân viên NULL is_active, tổ chức của tin khác tổ chức của nhân viên, công tắc / ân hạn giá trị lạ, gói không
có ngày hết hạn, từ chối sai tổ chức / địa chỉ hỏng, ranh giới nửa đêm giờ VN.
"""
import json
import random
import re
import sys
from datetime import datetime, timedelta, timezone

VN = timezone(timedelta(hours=7))
STATUS_TYPES = ('campaign.status_changed', 'account.status_changed', 'data_group.membership_changed')
EVENT_TYPES = ['campaign.status_changed', 'account.status_changed', 'report.scheduled', 'report.morning',
               'data_group.membership_changed', 'package.expiring', 'system.test', 'system.verify_email']
NBSP, ZWSP = ' ', '​'


def q(v):
    if v is None:
        return 'NULL'
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def arr(values):
    return 'ARRAY[' + ','.join(q(v) for v in values) + ']::text[]' if values else "'{}'::text[]"


# ---------------------------------------------------------------- đáp án (đặc tả)

def clean_email(v):
    """private.aka_agent_notification_clean_email: bỏ khoảng trắng / tab / xuống dòng / NBSP / ZWSP hai đầu, chữ thường."""
    if v is None:
        return None
    s = v.strip(' \t\n\r' + NBSP + ZWSP).lower()
    return s or None


def setting_text(settings, key, default):
    row = settings.get(key)
    if row is None or not row['active'] or row['value'] is None:
        return default
    return row['value']


def switch_on(settings):
    return setting_text(settings, 'notifications.expired_stop', 'off').strip(' ').lower() in ('on', 'true', '1', 'yes')


def grace_days(settings):
    v = setting_text(settings, 'notifications.expired_grace_days', '3').strip(' ')
    g = int(v) if re.fullmatch(r'[0-9]{1,6}', v) else 3
    return min(g, 365)


def org_active(world, org, today):
    if org is None or not switch_on(world['settings']):
        return True
    limit = today - timedelta(days=grace_days(world['settings']))
    return any(p['org'] == org and p['is_deleted'] is not True and p['exp_day'] is not None and p['exp_day'] >= limit
               for p in world['products'])


def staff_allowed(st):
    # org_staff.is_active IS TRUE AND deleted_at IS NULL AND (bản giả cục bộ) aka_agent_app_access_staff_allowed = is_active
    return st is not None and st['is_active'] is True and not st['deleted']


class Oracle:
    def __init__(self, world, today):
        self.w = world
        self.today = today
        self.staff = {s['id']: s for s in world['staff']}
        self.es = {e['staff']: dict(e, recipients=list(e['recipients']), verified=list(e['verified'])) for e in world['email_settings']}
        self.subs = {(s['staff'], s['type']): s for s in world['subs']}
        self.deliv = []          # {nid, staff, channel, dest, status, code}
        self.notes = {}          # nid -> {email_state, push_state, last_error}
        self.morning = set()
        self.optout_results = []

    def live(self):
        return setting_text(self.w['settings'], 'notifications.delivery_mode', 'dry_run') == 'live'

    def int_setting(self, key, default):
        v = setting_text(self.w['settings'], key, str(default)).strip(' ')
        return int(v) if re.fullmatch(r'[0-9]{1,6}', v) else default

    def refresh(self, nid, channel):
        rows = [d for d in self.deliv if d['nid'] == nid and d['channel'] == channel]
        total = len(rows)
        open_ = sum(d['status'] in ('pending', 'sending', 'retrying') for d in rows)
        sent = sum(d['status'] == 'sent' for d in rows)
        skipped = sum(d['status'] == 'skipped' for d in rows)
        if total == 0:
            st = 'none'
        elif open_ > 0:
            st = 'pending'
        elif skipped == total:
            st = 'skipped'
        elif sent > 0 and sent == total - skipped:
            st = 'sent'
        elif sent > 0:
            st = 'partial'
        else:
            st = 'failed'
        self.notes[nid]['email_state' if channel == 'email' else 'push_state'] = st

    def schedule(self):
        for sub in sorted(self.w['subs'], key=lambda s: s['id']):
            if sub['type'] not in ('report.morning', 'report.scheduled') or not sub['enabled'] or not sub['due']:
                continue
            st = self.staff[sub['staff']]
            if staff_allowed(st) and org_active(self.w, st['org'], self.today):
                self.morning.add((sub['staff'], sub['type']))

    def fanout(self, n):
        nid = n['id']
        self.notes[nid] = {'email_state': 'none', 'push_state': 'none', 'last_error': None}
        st = self.staff.get(n['staff'])
        if not staff_allowed(st):
            self.notes[nid] = {'email_state': 'skipped', 'push_state': 'skipped', 'last_error': 'staff_not_allowed'}
            return
        if n['type'] not in ('system.verify_email', 'system.test') and not org_active(self.w, n['org'], self.today):
            self.notes[nid] = {'email_state': 'skipped', 'push_state': 'skipped', 'last_error': 'package_expired'}
            return
        s = self.es.get(n['staff'])
        if s is not None and s['is_delete']:
            s = None
        email_on = push_on = False
        emails = []
        if n['type'] == 'system.verify_email':
            email_on, emails = True, [n['payload']['email'].lower()]
        elif s is None:
            pass
        elif n['type'] == 'system.test':
            email_on = n['payload'].get('channel') == 'email'
            push_on = n['payload'].get('channel') == 'push'
        else:
            sub = self.subs.get((n['staff'], n['type']))
            if sub is not None:
                email_on = s['is_enabled'] and sub['email']
                push_on = s['push_enabled'] and sub['push']
        if email_on and n['type'] != 'system.verify_email':
            emails = [e for e in s['recipients'] if e in s['verified']][:5]
        if email_on and emails:
            capped = False
            if n['type'] in STATUS_TYPES:
                cap = self.int_setting('notifications.email.hourly_cap', 20)
                recent = {d['nid'] for d in self.deliv if d['staff'] == n['staff'] and d['channel'] == 'email'
                          and d['status'] in ('pending', 'sending', 'retrying', 'sent') and d['nid'] != nid}
                capped = len(recent) >= cap
            live = self.live()
            seen = set()
            for e in emails:
                if e in seen:
                    continue
                seen.add(e)
                self.deliv.append({'nid': nid, 'staff': n['staff'], 'channel': 'email', 'dest': e,
                                   'status': 'pending' if live and not capped else 'skipped',
                                   'code': 'dry_run' if not live else ('hourly_cap' if capped else None)})
        if push_on:
            cap = s['push_cap'] if s['push_cap'] is not None else self.int_setting('notifications.push.hourly_cap', 60)
            recent = sum(1 for d in self.deliv if d['staff'] == n['staff'] and d['channel'] == 'push'
                         and d['status'] in ('pending', 'sending', 'retrying', 'sent'))
            live = self.live()
            devs = [d for d in self.w['devices'] if d['staff'] == n['staff'] and d['ok']]
            for dv in sorted(devs, key=lambda d: d['id'])[:10]:
                self.deliv.append({'nid': nid, 'staff': n['staff'], 'channel': 'push', 'dest': 'device:%d' % dv['id'],
                                   'status': 'skipped' if (not live or recent >= cap) else 'pending',
                                   'code': 'dry_run' if not live else ('hourly_cap' if recent >= cap else None)})
        self.refresh(nid, 'email')
        self.refresh(nid, 'push')

    def opt_out(self, o):
        v = clean_email(o['email'])
        st = self.staff.get(o['staff'])
        if o['staff'] <= 0 or o['org'] <= 0:
            return {'error': '42501'}
        if v is None or len(v) > 254 or v.find('@') < 1:
            return {'error': '22023'}
        if st is None or st['org'] != o['org']:
            return {'error': '42501'}
        s = self.es.get(o['staff'])
        removed = False
        enabled = False
        if s is not None and not s['is_delete']:
            enabled = s['is_enabled']
            if any(e.strip(' ').lower() == v for e in s['recipients'] + s['verified']):
                rec = [e for e in s['recipients'] if e.strip(' ').lower() != v]
                ver = [e for e in s['verified'] if e.strip(' ').lower() != v and e in rec]
                enabled = s['is_enabled'] and len(rec) > 0
                s['recipients'], s['verified'], s['is_enabled'] = rec, ver, enabled
                removed = True
        skipped = 0
        touched = set()
        for d in self.deliv:
            if d['staff'] == o['staff'] and d['channel'] == 'email' and d['dest'].strip(' ').lower() == v \
                    and d['status'] in ('pending', 'retrying'):
                d['status'], d['code'] = 'skipped', 'email_opt_out'
                skipped += 1
                touched.add(d['nid'])
        for nid in touched:
            self.refresh(nid, 'email')
        return {'ok': True, 'removed': removed, 'emailEnabled': enabled, 'skippedDeliveries': skipped}


# ---------------------------------------------------------------- sinh thế giới

def gen(seed, out):
    rnd = random.Random(seed)
    now = datetime.now(timezone.utc)
    today = now.astimezone(VN).date()
    w = {'seed': seed, 'today': today.isoformat(), 'settings': {}, 'orgs': [], 'products': [], 'staff': [],
         'email_settings': [], 'subs': [], 'devices': [], 'sessions': [], 'notes': [], 'optouts_before': [], 'optouts_after': []}
    cases = {}

    def case(k):
        cases[k] = cases.get(k, 0) + 1

    # Cài đặt (có vòng cố tình để giá trị lạ).
    stop = rnd.choice(['on'] * 6 + ['off', ' ON ', 'true', 'Yes', '1', 'bật', None, '__missing__', '__inactive__'])
    grace = rnd.choice(['3'] * 4 + ['0', '1', '7', '30', 'ba', '-2', '400', '', None, '__missing__'])
    for key, val in (('notifications.expired_stop', stop), ('notifications.expired_grace_days', grace)):
        if val == '__missing__':
            continue
        w['settings'][key] = {'value': 'on' if val == '__inactive__' else val, 'active': val != '__inactive__'}
    w['settings']['notifications.delivery_mode'] = {'value': rnd.choice(['live'] * 5 + ['dry_run']), 'active': True}
    w['settings']['notifications.email.hourly_cap'] = {'value': str(rnd.choice([1, 2, 3, 20])), 'active': True}
    w['settings']['notifications.push.hourly_cap'] = {'value': str(rnd.choice([1, 2, 60])), 'active': True}
    case('cong_tac=' + repr(stop))
    case('an_han=' + repr(grace))

    n_org = rnd.randint(250, 400)
    oid0, sid0 = 100000, 200000
    domains = ['gmail.com', 'akabiz.vn', 'yahoo.com', 'cty.vn']
    shared_pool = []
    pid = dev_id = sess_id = 0
    for i in range(n_org):
        org = oid0 + i
        w['orgs'].append(org)
        k = rnd.choice([0, 1, 1, 1, 2, 2, 3, 4])
        for _ in range(k):
            pid += 1
            g = rnd.choice([0, 1, 3, 7, 30])
            off = rnd.choice([rnd.randint(-500, 500), rnd.randint(-g - 2, 2), -g, -g - 1, 0, -1, 1])
            exp_day = today + timedelta(days=off)
            hh = rnd.choice([(0, 0, 0), (0, 0, 1), (23, 59, 59), (6, 59, 59), (7, 0, 0), (12, 0, 0), (rnd.randint(0, 23), rnd.randint(0, 59), 0)])
            exp_vn = datetime(exp_day.year, exp_day.month, exp_day.day, *hh, tzinfo=VN)
            null_exp = rnd.random() < 0.02
            is_del = rnd.choice([False] * 8 + [True, None])
            w['products'].append({'id': pid, 'org': org, 'exp_utc': None if null_exp else exp_vn.astimezone(timezone.utc).isoformat(),
                                  'exp_day': None if null_exp else exp_day, 'is_deleted': is_del})
            case('goi_lech_ngay=%s' % ('null' if null_exp else ('<=-%d' % 31 if off < -30 else ('>=31' if off > 30 else off))))
            case('goi_is_deleted=%r' % is_del)
        for j in range(rnd.choice([1, 1, 1, 2, 3])):
            sid = sid0 + len(w['staff'])
            is_active = rnd.choice([True] * 10 + [False, None])
            deleted = rnd.random() < 0.05
            st_org = None if rnd.random() < 0.01 else org
            w['staff'].append({'id': sid, 'org': st_org, 'org_fk': org, 'is_active': is_active, 'deleted': deleted})
            case('nv_active=%r_deleted=%r' % (is_active, deleted))
            if st_org is None:
                case('nv_khong_to_chuc')
            # Cài đặt email.
            if rnd.random() < 0.85:
                base = ['nv%d.%d@%s' % (sid, m, rnd.choice(domains)) for m in range(rnd.choice([1, 1, 2, 3, 6, 7]))]
                if shared_pool and rnd.random() < 0.08:
                    base.append(rnd.choice(shared_pool)); case('dia_chi_dung_chung_2_nv')
                shared_pool.extend(base[:1])
                rec = []
                for e in base:
                    r = rnd.random()
                    if r < 0.08:
                        e = e.upper(); case('dia_chi_viet_hoa')
                    elif r < 0.12:
                        e = ' ' + e + ' '; case('dia_chi_khoang_trang')
                    elif r < 0.14:
                        e = e + NBSP; case('dia_chi_nbsp')
                    rec.append(e)
                if rec and rnd.random() < 0.05:
                    rec.append(rec[0]); case('dia_chi_trung_trong_danh_sach')
                ver = [e for e in rec if rnd.random() < 0.8]
                if rnd.random() < 0.05:
                    ver.append('ngoai.danh.sach.%d@x.vn' % sid); case('da_xac_nhan_ngoai_danh_sach')
                if len([e for e in rec if e in ver]) > 5:
                    case('hon_5_dia_chi_da_xac_nhan')
                es = {'staff': sid, 'org': org, 'is_enabled': rnd.random() < 0.8, 'is_delete': rnd.random() < 0.04,
                      'push_enabled': rnd.random() < 0.5, 'push_cap': rnd.choice([None, None, None, 1, 2]),
                      'recipients': rec, 'verified': ver}
                w['email_settings'].append(es)
                case('caidat_email_bat=%r_xoa=%r' % (es['is_enabled'], es['is_delete']))
            else:
                case('khong_co_caidat_email')
            # Đăng ký từng loại tin.
            sub_id = len(w['subs'])
            for t in ('report.morning', 'report.scheduled', 'campaign.status_changed', 'account.status_changed', 'data_group.membership_changed'):
                if rnd.random() < 0.75:
                    sub_id += 1
                    sb = {'id': sub_id, 'staff': sid, 'org': org, 'type': t, 'enabled': rnd.random() < 0.85,
                          'email': rnd.random() < 0.75, 'push': rnd.random() < 0.5,
                          'due': t in ('report.morning', 'report.scheduled') and rnd.random() < 0.9}
                    w['subs'].append(sb)
                    case('dangky_%s_bat=%r_email=%r' % (t, sb['enabled'], sb['email']))
            # Máy iPhone.
            for _ in range(rnd.choice([0, 0, 0, 1, 2])):
                dev_id += 1; sess_id += 1
                kind = rnd.choice(['ok'] * 4 + ['het_han', 'thu_hoi', 'tat', 'khong_token', 'khac_nv'])
                w['sessions'].append({'id': sess_id, 'staff': sid if kind != 'khac_nv' else sid + 1,
                                      'expired': kind == 'het_han', 'revoked': kind == 'thu_hoi'})
                w['devices'].append({'id': dev_id, 'staff': sid, 'org': org, 'session': sess_id, 'enabled': kind != 'tat',
                                     'token': None if kind == 'khong_token' else ('%064x' % rnd.getrandbits(256)), 'ok': kind == 'ok'})
                case('may_iphone=' + kind)
    staff_ids = [s['id'] for s in w['staff']]
    staff_map = {s['id']: s for s in w['staff']}
    es_map = {e['staff']: e for e in w['email_settings']}

    def addr_variant(e):
        r = rnd.random()
        if r < 0.3:
            return e.upper()
        if r < 0.45:
            return '  ' + e + '\t'
        if r < 0.55:
            return NBSP + e + ZWSP
        return e

    def make_optout(phase):
        sid = rnd.choice(staff_ids)
        st = staff_map[sid]
        es = es_map.get(sid)
        kind = rnd.choice(['dung'] * 6 + ['dia_chi_khac', 'sai_to_chuc', 'email_hong', 'khong_ton_tai_nv'])
        email = addr_variant(rnd.choice(es['recipients'])) if es and es['recipients'] else 'khong.co.%d@x.vn' % sid
        org = st['org_fk']
        if kind == 'dia_chi_khac':
            email = 'la.%d@x.vn' % rnd.randint(1, 10 ** 6)
        elif kind == 'sai_to_chuc':
            org = org + 1
        elif kind == 'email_hong':
            email = rnd.choice(['', '   ', '@x.vn', 'khong-co-a-cong', NBSP])
        elif kind == 'khong_ton_tai_nv':
            sid = 999999
        case('tu_choi_%s_%s' % (phase, kind))
        return {'staff': sid, 'org': org, 'email': email}

    w['optouts_before'] = [make_optout('truoc') for _ in range(rnd.randint(20, 50))]
    # Tin thêm (ngoài Chào ngày mới / báo cáo): đủ loại, có tin mang tổ chức khác tổ chức của nhân viên.
    nid = 0
    for _ in range(rnd.randint(900, 1500)):
        nid += 1
        sid = rnd.choice(staff_ids)
        t = rnd.choice(EVENT_TYPES)
        org = staff_map[sid]['org_fk']
        if rnd.random() < 0.03:
            org = rnd.choice(w['orgs']); case('tin_khac_to_chuc_nv')
        payload = {}
        if t == 'system.test':
            payload = {'channel': rnd.choice(['email', 'push'])}
        elif t == 'system.verify_email':
            payload = {'email': rnd.choice(['Moi.%d@X.vn' % nid, 'moi.%d@x.vn' % nid])}
        w['notes'].append({'key': 'vong:%d' % nid, 'staff': sid, 'org': org, 'type': t, 'payload': payload})
        case('tin_' + t)
    w['optouts_after'] = [make_optout('sau') for _ in range(rnd.randint(20, 50))]

    with open(out + '/world.sql', 'w') as f:
        write_sql(f, w)
    meta = {'seed': seed, 'today': today.isoformat(), 'cases': cases}
    # Đáp án: chạy theo đúng thứ tự kịch bản của world.sql.
    o = Oracle(w, today)
    for x in w['optouts_before']:
        o.optout_results.append(o.opt_out(x))
    o.schedule()
    created = []
    # Tin Chào ngày mới / báo cáo do lập lịch tạo nhận id trước (thứ tự theo id đăng ký), rồi tới tin thêm.
    for sub in sorted(w['subs'], key=lambda s: s['id']):
        if (sub['staff'], sub['type']) in o.morning:
            created.append({'key': 'sched:%d:%s' % (sub['staff'], sub['type']), 'staff': sub['staff'],
                            'org': sub['org'], 'type': sub['type'], 'payload': {}})
    expected_notes = {}
    for i, n in enumerate(created + w['notes']):
        n = dict(n, id=i + 1)
        o.fanout(n)
        expected_notes[n['key']] = n['id']
    for x in w['optouts_after']:
        o.optout_results.append(o.opt_out(x))
    exp = {
        'morning': sorted('%d:%s' % k for k in o.morning),
        'notes': {k: dict(o.notes[i], deliveries=sorted('%s|%s|%s|%s' % (d['channel'], d['dest'], d['status'], d['code'])
                                                       for d in o.deliv if d['nid'] == i))
                  for k, i in expected_notes.items()},
        'optouts': o.optout_results,
        'settings': {str(sid): {'recipients': e['recipients'], 'verified': e['verified'], 'is_enabled': e['is_enabled']}
                     for sid, e in o.es.items()},
    }
    json.dump(exp, open(out + '/expected.json', 'w'), ensure_ascii=False, indent=0, sort_keys=True)
    json.dump(meta, open(out + '/meta.json', 'w'), ensure_ascii=False, indent=1)
    print('seed %d: %d tổ chức, %d nhân viên, %d gói, %d tin thêm, %d tin lập lịch, %d từ chối, %d loại ca' % (
        seed, len(w['orgs']), len(w['staff']), len(w['products']), len(w['notes']), len(created),
        len(w['optouts_before']) + len(w['optouts_after']), len(cases)))


def write_sql(f, w):
    p = f.write
    p('\\set ON_ERROR_STOP 1\nSET client_min_messages = warning;\nBEGIN;\n')
    p("SET LOCAL aka.notification_center_write = 'on';\n")  # không để trigger cài đặt tự sinh đăng ký / thư xác nhận
    # Nền có sẵn vài nhân viên / đăng ký / tin mẫu: xoá tin và đăng ký để chỉ còn thế giới của vòng.
    p('DELETE FROM public.auto_notification_deliveries; DELETE FROM public.auto_notifications; DELETE FROM public.auto_notification_subscriptions;\n')
    for key in ('notifications.expired_stop', 'notifications.expired_grace_days', 'notifications.delivery_mode',
                'notifications.email.hourly_cap', 'notifications.push.hourly_cap'):
        p('DELETE FROM public.auto_system_settings WHERE key = %s;\n' % q(key))
        row = w['settings'].get(key)
        if row is not None:
            p('INSERT INTO public.auto_system_settings (key, value, is_active) VALUES (%s, %s, %s);\n' % (q(key), q(row['value']), q(row['active'])))
    p('INSERT INTO public.org_organization (id, name) OVERRIDING SYSTEM VALUE VALUES %s;\n' % ','.join('(%d, %s)' % (o, q('TC %d' % o)) for o in w['orgs']))
    if w['products']:
        p('INSERT INTO public.org_organization_product (organization_id, product_name, expiration_date, is_deleted) VALUES %s;\n' % ','.join(
            '(%d, %s, %s, %s)' % (x['org'], q('goi %d' % x['id']), q(x['exp_utc']), q(x['is_deleted'])) for x in w['products']))
    p('INSERT INTO public.org_staff (id, organization_id, name, username, is_active, deleted_at) OVERRIDING SYSTEM VALUE VALUES %s;\n' % ','.join(
        '(%d, %s, %s, %s, %s, %s)' % (s['id'], q(s['org']), q('NV %d' % s['id']), q('nv%d' % s['id']), q(s['is_active']),
                                      'now()' if s['deleted'] else 'NULL') for s in w['staff']))
    for e in w['email_settings']:
        p('INSERT INTO public.auto_email_notification_settings (staff_id, organization_id, is_enabled, is_delete, push_enabled, '
          'hourly_push_cap, recipient_emails, verified_emails) VALUES (%d, %d, %s, %s, %s, %s, %s, %s);\n' % (
              e['staff'], e['org'], q(e['is_enabled']), q(e['is_delete']), q(e['push_enabled']), q(e['push_cap']), arr(e['recipients']), arr(e['verified'])))
    for s in w['subs']:
        p("INSERT INTO public.auto_notification_subscriptions (id, staff_id, organization_id, event_type, scope, is_enabled, email_enabled, "
          "push_enabled, schedule_times, next_run_at) OVERRIDING SYSTEM VALUE VALUES (%d, %d, %d, %s, 'own', %s, %s, %s, %s, %s);\n" % (
              s['id'] + 5_000_000, s['staff'], s['org'], q(s['type']), q(s['enabled']), q(s['email']), q(s['push']),
              "ARRAY['07:00'::time]" if s['type'].startswith('report.') else 'NULL',
              "now() - interval '1 hour' + %d * interval '1 millisecond'" % s['id'] if s['due'] else ("now() + interval '1 day'" if s['type'].startswith('report.') else 'NULL')))
    for c in w['sessions']:
        p('INSERT INTO public.auto_control_sessions (id, staff_id, expires_at, revoked_at) OVERRIDING SYSTEM VALUE VALUES (%s, %d, %s, %s);\n' % (
            q('00000000-0000-4000-8000-%012d' % c['id']), c['staff'], "now() - interval '1 hour'" if c['expired'] else "now() + interval '30 days'",
            'now()' if c['revoked'] else 'NULL'))
    for d in w['devices']:
        p("INSERT INTO public.auto_notification_devices (id, staff_id, organization_id, control_session_id, installation_id, bundle_id, "
          "push_token, is_enabled, is_active) OVERRIDING SYSTEM VALUE VALUES (%d, %d, %d, %s, gen_random_uuid(), 'net.akabiz.agent', %s, %s, true);\n" % (
              d['id'], d['staff'], d['org'], q('00000000-0000-4000-8000-%012d' % d['session']), q(d['token']), q(d['enabled'])))
    p('COMMIT;\n')
    p('CREATE TABLE vong_optout (seq int, phase text, result jsonb);\n')

    def optouts(phase, items):
        p('DO $o$ DECLARE r jsonb; BEGIN\n')
        for i, x in enumerate(items):
            p('  BEGIN r := public.aka_agent_notification_email_opt_out(%d, %d, %s, NULL, NULL); '
              'EXCEPTION WHEN OTHERS THEN r := jsonb_build_object(\'error\', SQLSTATE); END;\n'
              '  INSERT INTO vong_optout VALUES (%d, %s, r);\n' % (x['staff'], x['org'], q(x['email']), i, q(phase)))
        p('END $o$;\n')

    optouts('truoc', w['optouts_before'])
    # Lập lịch: gọi tới khi không còn đăng ký nào tới hạn (hàm xử lý tối đa 500 dòng một lần).
    p("DO $s$ BEGIN WHILE EXISTS (SELECT 1 FROM public.auto_notification_subscriptions WHERE event_type IN ('report.morning','report.scheduled') "
      "AND is_enabled AND next_run_at <= now()) LOOP PERFORM private.aka_agent_notification_schedule_reports(now()); END LOOP; END $s$;\n")
    p("UPDATE public.auto_notifications n SET dedupe_key = 'sched:' || n.staff_id || ':' || n.event_type WHERE n.event_type IN ('report.morning','report.scheduled');\n")
    if w['notes']:
        p("INSERT INTO public.auto_notifications (organization_id, staff_id, event_type, entity_key, dedupe_key, content_status, app_title, "
          "app_body, email_subject, payload) VALUES %s;\n" % ','.join(
              "(%d, %d, %s, %s, %s, 'ready', 'Tiêu đề', 'Nội dung', '[akaBiz] Thử', %s::jsonb)" % (
                  n['org'], n['staff'], q(n['type']), q(n['key']), q(n['key']), q(json.dumps(n['payload']))) for n in w['notes']))
    p('DO $f$ DECLARE r record; BEGIN FOR r IN SELECT id FROM public.auto_notifications ORDER BY id LOOP '
      'PERFORM private.aka_agent_notification_fanout(r.id); END LOOP; END $f$;\n')
    optouts('sau', w['optouts_after'])


# ---------------------------------------------------------------- so sánh

def cmp_(out):
    exp = json.load(open(out + '/expected.json'))
    act = json.load(open(out + '/actual.json'))
    meta = json.load(open(out + '/meta.json'))
    errs = []
    if act['today'] != meta['today']:
        print('SANG NGÀY MỚI giữa lúc chạy, chạy lại'); sys.exit(3)
    em, am = set(exp['morning']), set(act['morning'] or [])
    for k in sorted(em - am):
        errs.append('lap_lich_thieu %s' % k)
    for k in sorted(am - em):
        errs.append('lap_lich_thua %s' % k)
    an = act['notes'] or {}
    for k, e in exp['notes'].items():
        a = an.get(k)
        if a is None:
            errs.append('thieu_tin %s' % k); continue
        a['deliveries'] = sorted(a['deliveries'] or [])
        for f in ('email_state', 'push_state', 'last_error', 'deliveries'):
            if e[f] != a[f]:
                errs.append('tin %s %s: mong %r, có %r' % (k, f, e[f], a[f]))
    for k in sorted(set(an) - set(exp['notes'])):
        errs.append('tin_thua %s' % k)
    ao = act['optouts'] or []
    if len(ao) != len(exp['optouts']):
        errs.append('so_lan_tu_choi mong %d có %d' % (len(exp['optouts']), len(ao)))
    for i, (e, a) in enumerate(zip(exp['optouts'], ao)):
        if e != a:
            errs.append('tu_choi #%d: mong %r, có %r' % (i, e, a))
    asx = act['settings'] or {}
    for k, e in exp['settings'].items():
        if asx.get(k) != e:
            errs.append('caidat nv %s: mong %r, có %r' % (k, e, asx.get(k)))
    total = len(exp['notes']) + len(exp['optouts']) + len(exp['settings']) + len(em)
    print('so khớp %d mục (%d tin, %d lần từ chối, %d cài đặt, %d Chào ngày mới/báo cáo): %d lệch' % (
        total, len(exp['notes']), len(exp['optouts']), len(exp['settings']), len(em), len(errs)))
    for x in errs[:40]:
        print('  LỆCH', x)
    json.dump(errs, open(out + '/lech.json', 'w'), ensure_ascii=False, indent=0)
    sys.exit(1 if errs else 0)


if __name__ == '__main__' and sys.argv[1] != 'that':
    if sys.argv[1] == 'gen':
        gen(int(sys.argv[2]), sys.argv[3])
    else:
        cmp_(sys.argv[2])


# ---------------------------------------------------------------- mẫu thật (đã ẩn danh)

def gen_that(path, seed, out):
    """Thế giới từ mẫu production đã ẩn danh (mỗi dòng: [nhân viên, tổ chức, nhóm, is_active, đã xoá,
    [[ngày hết hạn lệch so với hôm nay (giờ VN), is_deleted, sản phẩm]], [cài đặt email: bật, xoá, đẩy, trần đẩy, [mã địa chỉ],
    [mã đã xác nhận]], [[loại tin, bật, email, đẩy]], số máy iPhone hợp lệ]). Cài đặt hệ thống như khi bật thật."""
    rnd = random.Random(seed)
    rows = json.load(open(path))
    today = datetime.now(timezone.utc).astimezone(VN).date()
    w = {'seed': seed, 'today': today.isoformat(), 'orgs': [], 'products': [], 'staff': [], 'email_settings': [], 'subs': [],
         'devices': [], 'sessions': [], 'notes': [], 'optouts_before': [], 'optouts_after': [],
         'settings': {'notifications.expired_stop': {'value': 'on', 'active': True},
                      'notifications.expired_grace_days': {'value': '3', 'active': True},
                      'notifications.delivery_mode': {'value': 'live', 'active': True},
                      'notifications.email.hourly_cap': {'value': '20', 'active': True},
                      'notifications.push.hourly_cap': {'value': '60', 'active': True}}}
    cases = {}
    org_map = {}
    pid = 0
    for i, r in enumerate(rows):
        sid0, org0, nhom, is_active, deleted, prods, es, subs, ndev = r
        cases['nhom=' + nhom] = cases.get('nhom=' + nhom, 0) + 1
        if org0 not in org_map:
            org_map[org0] = 700000 + len(org_map)
            org = org_map[org0]
            w['orgs'].append(org)
            for off, is_del, _prod in (prods or []):
                pid += 1
                day = today + timedelta(days=off)
                hh = rnd.choice([(0, 0, 0), (12, 0, 0), (23, 59, 59)])
                w['products'].append({'id': pid, 'org': org, 'exp_day': day, 'is_deleted': is_del,
                                      'exp_utc': datetime(day.year, day.month, day.day, *hh, tzinfo=VN).astimezone(timezone.utc).isoformat()})
        org = org_map[org0]
        sid = 600000 + i
        w['staff'].append({'id': sid, 'org': org, 'org_fk': org, 'is_active': is_active, 'deleted': deleted})
        if es:
            en, dele, push, cap, rec, ver = es
            w['email_settings'].append({'staff': sid, 'org': org, 'is_enabled': en, 'is_delete': dele, 'push_enabled': push, 'push_cap': cap,
                                        'recipients': ['h%s@p.vn' % h for h in (rec or [])], 'verified': ['h%s@p.vn' % h for h in (ver or [])]})
        for t, en, em, pu in (subs or []):
            if t not in ('report.morning', 'report.scheduled', 'campaign.status_changed', 'account.status_changed', 'data_group.membership_changed'):
                continue
            w['subs'].append({'id': len(w['subs']) + 1, 'staff': sid, 'org': org, 'type': t, 'enabled': en, 'email': em, 'push': pu,
                              'due': t in ('report.morning', 'report.scheduled')})
        for _ in range(ndev or 0):
            w['sessions'].append({'id': len(w['sessions']) + 1, 'staff': sid, 'expired': False, 'revoked': False})
            w['devices'].append({'id': len(w['devices']) + 1, 'staff': sid, 'org': org, 'session': len(w['sessions']), 'enabled': True,
                                 'token': '%064x' % rnd.getrandbits(256), 'ok': True})
    staff_ids = [s['id'] for s in w['staff']]
    for k in range(rnd.randint(600, 900)):
        sid = rnd.choice(staff_ids)
        t = rnd.choice(['campaign.status_changed', 'account.status_changed', 'report.scheduled', 'data_group.membership_changed', 'system.test'])
        w['notes'].append({'key': 'vong:%d' % k, 'staff': sid, 'org': next(s['org'] for s in w['staff'] if s['id'] == sid), 'type': t,
                           'payload': {'channel': 'email'} if t == 'system.test' else {}})
    es_map = {e['staff']: e for e in w['email_settings']}
    for phase in ('optouts_before', 'optouts_after'):
        for _ in range(30):
            sid = rnd.choice([s for s in staff_ids if es_map.get(s) and es_map[s]['recipients']] or staff_ids)
            e = es_map.get(sid)
            w[phase].append({'staff': sid, 'org': next(s['org_fk'] for s in w['staff'] if s['id'] == sid),
                             'email': rnd.choice(e['recipients']).upper() if e and e['recipients'] else 'x@p.vn'})
    finish(w, today, out, cases)


def finish(w, today, out, cases):
    with open(out + '/world.sql', 'w') as f:
        write_sql(f, w)
    staff_map = {s['id']: s for s in w['staff']}
    o = Oracle(w, today)
    for x in w['optouts_before']:
        o.optout_results.append(o.opt_out(x))
    o.schedule()
    created = [{'key': 'sched:%d:%s' % (sub['staff'], sub['type']), 'staff': sub['staff'], 'org': sub['org'], 'type': sub['type'], 'payload': {}}
               for sub in sorted(w['subs'], key=lambda s: s['id']) if (sub['staff'], sub['type']) in o.morning]
    ids = {}
    for i, n in enumerate(created + w['notes']):
        n = dict(n, id=i + 1)
        o.fanout(n)
        ids[n['key']] = n['id']
    for x in w['optouts_after']:
        o.optout_results.append(o.opt_out(x))
    exp = {'morning': sorted('%d:%s' % k for k in o.morning),
           'notes': {k: dict(o.notes[i], deliveries=sorted('%s|%s|%s|%s' % (d['channel'], d['dest'], d['status'], d['code'])
                                                          for d in o.deliv if d['nid'] == i)) for k, i in ids.items()},
           'optouts': o.optout_results,
           'settings': {str(sid): {'recipients': e['recipients'], 'verified': e['verified'], 'is_enabled': e['is_enabled']} for sid, e in o.es.items()}}
    json.dump(exp, open(out + '/expected.json', 'w'), ensure_ascii=False, indent=0, sort_keys=True)
    json.dump({'today': today.isoformat(), 'cases': cases}, open(out + '/meta.json', 'w'), ensure_ascii=False, indent=1)
    blocked = sum(1 for s in w['subs'] if s['type'] == 'report.morning' and s['enabled'] and (s['staff'], s['type']) not in o.morning)
    print('mẫu thật: %d nhân viên, %d gói, %d tin thêm, %d Chào ngày mới / báo cáo được lập, %d Chào ngày mới bị chặn' % (
        len(w['staff']), len(w['products']), len(w['notes']), len(o.morning), blocked))


if __name__ == '__main__' and sys.argv[1] == 'that':
    gen_that(sys.argv[2], int(sys.argv[3]), sys.argv[4])
