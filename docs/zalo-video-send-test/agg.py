import json,glob,collections
rows=collections.OrderedDict()
for p in sorted(glob.glob('out/*-1[123].json')):
    d=json.load(open(p))
    lab=p.split('/')[-1].rsplit('-',3)[0]
    key=(d['config'],d['faults'],lab)
    a=rows.setdefault(key,collections.Counter())
    a['runs']+=1; a['nguoi']+=d['targets']; a['trung']+=d['duplicates']; a['dong_oan_khong_co_gi']+=d['lostUnknownNothingDelivered']
    a['thanh_cong_ma_thieu']+=d['successButIncomplete']; a['tam_dung']+=d['pauses']; a['thu_lai_tai_cho']+=d.get('retriesInPlace',0)
    for r in d['rows']:
        if r['truth']=='đủ' and r['app']=='thành công': a['du_va_thanh_cong']+=1
        elif r['truth']=='một phần' and 'unknown_delivery' in r['app']: a['mot_phan_UNK01']+=1
        elif r['truth']=='không có gì' and 'unknown_delivery' in r['app']: pass
        elif 'chưa xong' in r['app']: a['chua_xong']+=1
    a['khong_ro_tong']+=sum(1 for r in d['rows'] if 'unknown_delivery' in r['app'])
print(f"{'cấu hình':16} {'lỗi':6} {'bản':14} runs người  đủ+tc  1phần-UNK  khôngcógì-UNK  UNK tổng  trùng  tc-thiếu  dừng  thửlại")
for (cfg,f,lab),a in rows.items():
    print(f"{cfg:16} {f:6} {lab:14} {a['runs']:4} {a['nguoi']:5} {a['du_va_thanh_cong']:6} {a['mot_phan_UNK01']:9} {a['dong_oan_khong_co_gi']:14} {a['khong_ro_tong']:9} {a['trung']:6} {a['thanh_cong_ma_thieu']:8} {a['tam_dung']:5} {a['thu_lai_tai_cho']:6}")
