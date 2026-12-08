// Tỉnh → quận → phường → đường → dự án theo danh sách của trang. __args[0] = values. Tỉnh mới gộp nhiều tỉnh cũ ("Hồ Chí Minh" có "- Bình
// Dương"): quận không có ở tỉnh khớp thì thử các tỉnh cũ đi kèm. Đường không có trong danh sách thì chọn "Không có tên trong đây" và block
// ghi tên đường vào ô địa chỉ. Trả { ok, address, streetInAddress } | { addressNotFound, options } | { layoutChanged, field }.
const values = __args[0] || {};
const text = key => values[key] && values[key].value != null ? norm(values[key].value) : '';
const tinh = aloField('tinh'), huyen = aloField('huyen'), phuong = aloField('phuong'), duong = aloField('duong'), project = aloField('project');
if (!tinh || !huyen || !phuong || !duong) return { layoutChanged: true, field: 'address' };
const provinces = aloOptions(tinh);
const province = aloPick(provinces, text('province'));
if (!province) return { addressNotFound: text('province'), options: provinces.slice(1, 70).map(o => o.text) };
// Ứng viên: tỉnh khớp, rồi các tỉnh cũ ("- X") ngay sau nó; tỉnh khớp là tỉnh cũ thì thêm tỉnh mới đứng trước.
const at = provinces.findIndex(o => o.value === province.value);
const candidates = [province];
if (!/^-/.test(province.text)) {
  for (let i = at + 1; i < provinces.length && /^-/.test(provinces[i].text); i++) candidates.push(provinces[i]);
} else {
  for (let i = at - 1; i >= 0; i--) if (!/^-/.test(provinces[i].text)) { candidates.push(provinces[i]); break; }
}
let chosen = null, district = null;
for (const candidate of candidates) {
  const list = aloOptions(await aloPost('/handler/Handler.ashx?command=2&matinh=' + encodeURIComponent(candidate.value)));
  district = aloPick(list, text('district'));
  if (district) { chosen = candidate; break; }
}
if (!district) return { addressNotFound: text('district') };
const wards = aloOptions(await aloPost('/handler/Handler.ashx?command=3&mahuyen=' + encodeURIComponent(district.value)));
const ward = aloPick(wards, text('oldWard')) || aloPick(wards, text('newWard'));
if (!ward) return { addressNotFound: text('oldWard') || text('newWard'), options: wards.slice(1, 60).map(o => o.text) };
const streets = aloOptions(await aloPost('/handler/Handler.ashx?command=4&mahuyen=' + encodeURIComponent(district.value)));
const street = aloPick(streets.filter(o => o.value !== '0'), text('street'));
const noName = streets.find(o => o.value === '0');
if (!street && !noName) return { addressNotFound: text('street') };
const projectName = text('project') || text('projectOther');
let projectItem = null;
if (projectName) {
  const projects = aloOptions(await aloPost('/handler/Handler.ashx?command=16&mahuyen=' + encodeURIComponent(district.value)));
  const bare = value => fold(value).replace(/^(can ho chung cu|chung cu|can ho|du an|khu do thi|kdt)\s+/, '');
  projectItem = projects.find(o => o.value && bare(o.text) === bare(projectName))
    || (projects.filter(o => o.value && (bare(o.text).includes(bare(projectName)) || bare(projectName).includes(bare(o.text)))).length === 1
      ? projects.find(o => o.value && (bare(o.text).includes(bare(projectName)) || bare(projectName).includes(bare(o.text)))) : null);
  if (!projectItem && values.project) return { addressNotFound: 'dự án ' + projectName };
}
// Đặt giá trị theo thứ tự trang: đổi tỉnh thì trang nạp lại quận, đổi quận thì trang nạp lại phường / đường / dự án. Xoá danh sách cũ trước khi
// đổi để chỉ nhận danh sách trang vừa nạp (danh sách cũ có thể còn đúng mã quận, trang trả lời chậm thì ghi đè lựa chọn của mình).
const has = (select, value) => Array.from(select.options).some(o => o.value === value);
if (tinh.value !== chosen.value || !has(huyen, district.value)) {
  huyen.innerHTML = '';
  aloSet(tinh, chosen.value);
  if (!await waitFor(() => has(huyen, district.value), 10000, 200)) return { layoutChanged: true, field: 'district_list' };
}
if (huyen.value !== district.value || !has(phuong, ward.value)) {
  phuong.innerHTML = '';
  duong.innerHTML = '';
  if (project) project.innerHTML = '';
  aloSet(huyen, district.value);
  if (!await waitFor(() => has(phuong, ward.value) && duong.options.length > 1, 10000, 200)) return { layoutChanged: true, field: 'ward_list' };
}
aloSet(phuong, ward.value);
const streetValue = street ? street.value : noName.value;
if (!await waitFor(() => has(duong, streetValue), 8000, 200)) return { layoutChanged: true, field: 'street_list' };
aloSet(duong, streetValue);
const streetBox = aloField('street_acp_text');
if (streetBox) streetBox.value = street ? street.text : noName.text;
if (projectItem && project) {
  if (await waitFor(() => has(project, projectItem.value), 10000, 200)) {
    aloSet(project, projectItem.value);
    const projectBox = aloField('project_acp_text');
    if (projectBox) projectBox.value = projectItem.text;
  } else if (values.project) return { layoutChanged: true, field: 'project_list' };
}
if (tinh.value !== chosen.value || huyen.value !== district.value || phuong.value !== ward.value || duong.value !== streetValue) {
  return { layoutChanged: true, field: 'address_set' };
}
return {
  ok: true,
  streetInAddress: !street,
  address: [street ? street.text : text('street'), ward.text, district.text, chosen.text.replace(/^-\s*/, '')].join(', '),
  project: projectItem ? projectItem.text : ''
};
