import { requireSession } from '../../api/miniprogram';
import { activityAddress, deliveryFields, validatedAddress } from '../../api/guzi';
import { accountKey } from '../../utils/pet-store';

Page({
  data: {
    activityId: 0, pickup: true, address: deliveryFields({ store_type: 'pet_shop' }),
    saving: false, saved: false, canSubmit: false, submitting: false, submitted: false, field: '', error: '', maskedPhone: '',
    activityName: '宠物谷子活动', hint: '信息仅用于本次活动配送与取货',
  },
  onLoad(options) {
    this._account = accountKey('address');
    const id = Number(options.activity_id);
    const pickup = options.mode !== 'delivery';
    this.setData({ pickup, activityId: Number.isSafeInteger(id) && id > 0 ? id : 0 });
    this._channel = this.getOpenerEventChannel();
    this._channel.on('initial', ({ address: source, canSubmit, submit, showOrder }) => {
      if (!this.active()) return;
      const address = deliveryFields(source);
      if (pickup !== (address.store_type !== 'delivery')) {
        Object.assign(address, { store_name: '', detail_address: '', store_type: pickup ? 'pet_shop' : 'delivery' });
      }
      if (pickup && address.store_type !== 'pet_hospital') address.store_type = 'pet_shop';
      if (pickup) address.phone = address.phone.replace(/\s/g, '').replace(/^\+?86(?=\d{11}$)/, '');
      this._submit = submit;
      this._showOrder = showOrder;
      this.setData({ address, canSubmit });
    });
  },
  onShow() {
    if (!this.active()) {
      this.setData({ address: deliveryFields(), saved: false, maskedPhone: '' });
      this.back();
    }
  },
  active() { return !this._closed && this._account === accountKey('address'); },
  onUnload() { this._closed = true; },
  edit(e) {
    if (this.data.saving) return;
    const patch = e.detail;
    const clear = !this.data.field || this.data.field in patch || (this.data.field === 'region' && 'city' in patch);
    this.setData({ address: { ...this.data.address, ...patch }, ...(clear ? { field: '', error: '' } : {}) });
  },
  async save() {
    if (this.data.saving || this.data.saved || !this.active() || !requireSession()) return;
    try {
      const address = validatedAddress(this.data.address);
      this.setData({ saving: true, field: '', error: '' });
      if (this.data.activityId) await activityAddress(this.data.activityId, address);
      if (!this.active()) return;
      this._channel.emit('saved', address);
      this.setData({ saved: true, address, maskedPhone: address.phone.replace(/^(.*?)(\d{4})(\d{4})$/, '$1 **** $3') });
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    } catch (error) {
      if (!this.active()) return;
      this.setData({ field: error.field || '', error: error.message || '保存失败，请重试' }, () => {
        if (error.field) this.selectComponent('#form').reveal(error.field);
      });
    } finally {
      if (this.active()) this.setData({ saving: false });
    }
  },
  async confirmClaim() {
    if (!this.active() || !this.data.saved || this.data.submitting || !this.data.canSubmit) return;
    this.setData({ submitting: true, error: '' });
    try {
      if (!this.data.submitted) await this._submit();
      if (!this.active()) return;
      this.setData({ submitted: true });
      // Remove the editor before replacing the claim form with the order detail.
      wx.navigateBack({
        success: this._showOrder,
        fail: () => {
          if (this.active()) this.setData({ submitting: false, error: '申请已提交，请点击查看详情' });
        },
      });
    } catch (error) {
      if (this.active()) this.setData({ submitting: false, error: error.message || '提交失败，请重试' });
    }
  },
  modify() {
    if (!this.data.submitting && !this.data.submitted) this.setData({ saved: false, error: '' });
  },
  back() {
    if (this.data.saving || this.data.submitting) return;
    if (getCurrentPages().length > 1) wx.navigateBack();
    else wx.redirectTo({ url: '/pages/guzi/index' });
  },
});
