import { api, errorText, hasSession, mapPet, mediaUrl, requireSession } from '../../api/miniprogram';
import { accountKey, cachePetList, currentPet, dayKey } from '../../utils/pet-store';

const endpoint = '/pet-certificates';
const range = (length, start = 1) => Array.from({ length }, (_, i) => i + start);
const firstYear = 1990;
function dateText(date) {
  if (!date) return '';
  const [year, month, day] = date.split('-').map(Number);
  return `${year} 年 ${month} 月 ${day} 日`;
}

Page({
  data: {
    loading: true,
    error: '',
    pets: [],
    types: [],
    pet: null,
    type: null,
    date: '',
    dateLabel: '',
    sheet: '',
    busy: false,
    image: '',
    saved: false,
  },
  onShow() {
    const owner = accountKey('certificate');
    if (this._owner !== owner || this._adding || this._returningFromLogin) {
      this._owner = owner;
      this._adding = this._returningFromLogin = false;
      this.load();
    }
  },
  onUnload() {
    this._disposed = true;
    clearTimeout(this._toast);
  },
  current(version = this._version) {
    return version === this._version && !this._disposed && this._owner === accountKey('certificate');
  },
  async load() {
    this._version = (this._version || 0) + 1;
    const version = this._version;
    this.setData({
      loading: true,
      error: '',
      image: '',
      pet: null,
      pets: [],
      sheet: '',
      busy: false,
      saved: false,
      history: null,
    });
    try {
      if (!hasSession()) throw new Error('请先登录后查看宠物档案');
      const [profiles, types, records] = await Promise.all([
        api('/cat-profiles?limit=100'),
        api(endpoint + '/types'),
        api(endpoint + '?limit=100'),
      ]);
      if (!this.current(version)) return;
      const pets = profiles.items.map(mapPet);
      const type = types.items.find((item) => item.id === 'neuter');
      if (!type) throw new Error('绝育证书暂未开放');
      this._records = records.items;
      this.setData({ pets, types: [type], type });
      const selected = currentPet();
      if (pets.length)
        this.selectPet(pets.find((p) => selected && p.id === selected.id) || pets.find((p) => p.is_default) || pets[0]);
    } catch (e) {
      if (this.current(version)) this.setData({ error: errorText(e) });
    } finally {
      if (this.current(version)) this.setData({ loading: false });
    }
  },
  retry() {
    if (requireSession()) this.load();
  },
  addPet() {
    this._adding = true;
    wx.navigateTo({ url: '/pages/pet-space/pet-edit?mode=create' });
  },
  selectPet(pet) {
    const history =
      this._records.find((r) => r.profile_id === pet.id && r.certificate_type === this.data.type.id) || null;
    const date = pet.neutered_date || (history && history.event_date) || '';
    this.setData({ pet, history, date, dateLabel: dateText(date), sheet: '' });
  },
  openSheet(e) {
    this.showSheet(e.currentTarget.dataset.sheet);
  },
  showSheet(sheet) {
    if (this.data.busy) return;
    if (sheet === 'date') {
      const [year, month, day] = (this.data.date || dayKey()).split('-').map(Number);
      this.setData({ years: range(new Date().getFullYear() - firstYear + 1, firstYear), months: range(12) });
      this.updateWheel([Math.max(0, Math.min(year, new Date().getFullYear()) - firstYear), month - 1, day - 1]);
    }
    this.setData({ sheet });
  },
  updateWheel([y, m, d]) {
    const days = range(new Date(firstYear + y, m + 1, 0).getDate());
    this.setData({ days, indices: [y, m, Math.min(d, days.length - 1)] });
  },
  changeDate(e) {
    this.updateWheel(e.detail.value);
  },
  confirmDate() {
    const [y, m, d] = this.data.indices;
    const date = dayKey(new Date(firstYear + y, m, d + 1));
    if (date > dayKey()) return wx.showToast({ title: '绝育日期不能晚于今天', icon: 'none' });
    this.setData({ date, dateLabel: dateText(date), sheet: '' });
  },
  choose(e) {
    const pet = this.data.pets[e.currentTarget.dataset.index];
    if (this.data.sheet === 'pet' && pet.id !== this.data.pet.id) this.selectPet(pet);
    else this.closeSheet();
  },
  closeSheet() {
    this.setData({ sheet: '' });
  },
  back() {
    if (this.data.sheet) return this.closeSheet();
    if (this.data.image) return this.edit();
    wx.navigateBack();
  },
  edit() {
    if (!this.data.busy) this.setData({ image: '', saved: false });
  },
  generate() {
    if (!this.data.date) return this.showSheet('date');
    if (this.data.date > dayKey() || Number(this.data.date.slice(0, 4)) < firstYear) return this.showSheet('date');
    return this.preview(false);
  },
  viewHistory() {
    return this.preview(true);
  },
  imageFailed() {
    if (!this.data.image) return;
    this.setData({ image: '' });
    wx.showToast({ title: '图片加载失败，可从历史证书重试', icon: 'none' });
  },
  async preview(existing) {
    const { busy, pet, type, date, history } = this.data;
    if (busy || !this.current() || !requireSession()) return;
    const version = this._version;
    this.setData({ busy: true });
    try {
      const result = existing
        ? await api(endpoint + '/' + encodeURIComponent(history.id))
        : await api(endpoint, 'POST', { profile_id: pet.id, event_date: date, certificate_type: type.id });
      if (!this.current(version)) return;
      const record = result.certificate;
      if (!record || !record.image_url || record.profile_id !== pet.id) throw new Error('证书数据异常，请重试');
      if (!existing) {
        const pets = this.data.pets.map((p) =>
          p.id === pet.id ? { ...p, neutered: true, neutered_date: record.event_date } : p,
        );
        this._records = [record, ...this._records.filter((r) => r.id !== record.id)];
        this.setData({ pets });
        try {
          cachePetList(pets);
        } catch (_) {
          /* 我的宠物 will refresh from the server. */
        }
      }
      this.setData({
        history: record,
        image: mediaUrl(record.image_url),
        date: record.event_date,
        dateLabel: dateText(record.event_date),
      });
    } catch (e) {
      if (this.current(version)) wx.showToast({ title: errorText(e), icon: 'none' });
    } finally {
      if (this.current(version)) this.setData({ busy: false });
    }
  },
  async save() {
    if (this.data.busy || !this.data.image || !this.current() || !requireSession()) return;
    const version = this._version;
    this.setData({ busy: true });
    try {
      const file = await new Promise((resolve, reject) =>
        wx.downloadFile({
          url: this.data.image,
          timeout: 30000,
          success: resolve,
          fail: reject,
        }),
      );
      if (!this.current(version)) return;
      if (file.statusCode !== 200 || !file.tempFilePath) throw new Error('证书下载失败，请重试');
      await new Promise((resolve, reject) =>
        wx.saveImageToPhotosAlbum({ filePath: file.tempFilePath, success: resolve, fail: reject }),
      );
      if (!this.current(version)) return;
      this.setData({ saved: true });
      clearTimeout(this._toast);
      this._toast = setTimeout(() => this.setData({ saved: false }), 1600);
    } catch (e) {
      if (!this.current(version)) return;
      if (/auth deny|auth denied|authorize|permission/i.test(e.errMsg || '')) {
        wx.showModal({
          title: '允许保存到相册',
          content: '开启相册权限后，请返回重试。',
          confirmText: '去设置',
          success: (res) => {
            if (res.confirm) wx.openSetting({});
          },
        });
      } else if (!/cancel/.test(e.errMsg || '')) wx.showToast({ title: e.message || '保存失败，请重试', icon: 'none' });
    } finally {
      if (this.current(version)) this.setData({ busy: false });
    }
  },
});
