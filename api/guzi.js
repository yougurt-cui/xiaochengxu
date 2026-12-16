import { api, mediaUrl } from './miniprogram';

const labels = { submitted: '待制作', producing: '制作中', shipped: '已发货', completed: '已完成', cancelled: '已取消' };

export function deliveryFields(source = {}) {
  const address = { store_type: source.store_type || 'delivery', store_name: String(source.store_name || '').trim() };
  for (const key of ['recipient_name', 'phone', 'province', 'city', 'district', 'detail_address']) {
    address[key] = String(source[key] || '').trim();
  }
  return address;
}

export function validatedAddress(source) {
  const address = deliveryFields(source);
  const pickup = address.store_type !== 'delivery';
  const fail = (field, message) => { throw Object.assign(new Error(message), { field }); };
  if (pickup && !address.store_name) fail('store_name', '请填写门店名称');
  if (!address.province || !address.city || (pickup && !address.district)) fail('region', '请选择所在地区');
  if (!address.detail_address) fail('detail_address', '请填写详细地址');
  if (!address.recipient_name) fail('recipient_name', '请填写姓名');
  const phone = address.phone.replace(/\s/g, '').replace(/^\+86|^86(?=\d{11}$)/, '');
  if (pickup && !/^1[3-9]\d{9}$/.test(phone)) fail('phone', '请输入正确的 11 位手机号');
  if (!/^1[3-9]\d{9}$/.test(phone.replace(/-/g, '')) && !/^0\d{2,3}-?\d{7,8}$/.test(phone)) {
    fail('phone', '请填写有效的手机号或带区号的座机');
  }
  if (pickup) address.phone = phone;
  return address;
}

export const activityAddress = (id, address) => address
  ? api(`/activity/${id}/address`, 'PUT', address)
  : api(`/activity/${id}/address`);

export function orderView(item) {
  return { ...item, picture: mediaUrl(item.image_url), statusLabel: labels[item.status] || item.status,
    date: String(item.created_at || '').slice(0, 10) };
}
