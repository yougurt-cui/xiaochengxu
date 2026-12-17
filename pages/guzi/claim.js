import config from '../../config';
import { api, uploadImage, requireSession } from '../../api/miniprogram';
import { activityAddress, deliveryFields, validatedAddress } from '../../api/guzi';
import { accountKey } from '../../utils/pet-store';

Page({
  data: {
    activityId: 0, address: deliveryFields(), path: '', taskId: '', product: 'badge', remark: '',
    busy: '', error: '', addressError: '', submittedId: '',
  },
  onLoad(options) {
    this._account = accountKey('claim');
    const id = Number(options.activity_id) || config.guziActivityId;
    this.setData({ activityId: Number.isSafeInteger(id) && id > 0 ? id : 0 });
    this.getOpenerEventChannel().on('artwork', ({ taskId, path }) => {
      if (this.active()) this.setData({ taskId, path });
    });
    if (this.data.activityId) this.loadAddress();
  },
  onShow() {
    if (!this.active()) {
      this.setData({ address: deliveryFields(), path: '', taskId: '', busy: '登录已变化' });
      wx.navigateBack();
    }
  },
  onUnload() { this._closed = true; },
  active() { return !this._closed && this._account === accountKey('claim'); },
  async loadAddress() {
    if (this.data.busy || !requireSession()) return;
    this.setData({ busy: '读取地址', addressError: '' });
    try {
      const result = await activityAddress(this.data.activityId);
      if (this.active() && result.exists && result.address) {
        this.setData({ address: deliveryFields(result.address) });
      }
    } catch (error) {
      if (this.active()) this.setData({ addressError: '地址读取失败，可重试或手动填写' });
    } finally {
      if (this.active()) this.setData({ busy: '' });
    }
  },
  openAddress(e) {
    if (this.data.busy || this.data.submittedId || !requireSession()) return;
    const { address, activityId } = this.data;
    const mode = e.currentTarget.dataset.mode;
    wx.navigateTo({
      url: '/pages/guzi/address?activity_id=' + activityId + '&mode=' + mode,
      events: {
        saved: value => {
          if (this.active()) this.setData({ address: deliveryFields(value), error: '', addressError: '' });
        },
      },
      success: res => res.eventChannel.emit('initial', {
        address,
        canSubmit: !!this.data.path,
        submit: async () => {
          const id = await this.createOrder();
          if (!id) throw new Error(this.data.error || '暂时无法提交，请重试');
        },
        showOrder: () => this.showOrder(),
      }),
    });
  },
  chooseImage() {
    if (this.data.busy || this.data.taskId) return;
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], sizeType: ['original'],
      success: ({ tempFiles }) => {
        const file = tempFiles[0];
        if (file.size > 10 * 1024 * 1024) return this.setData({ error: '请选择 10MB 以内的图片' });
        this._uploaded = '';
        this.setData({ path: file.tempFilePath, error: '' });
      },
      fail: err => { if (!/cancel/.test(err.errMsg)) this.setData({ error: '无法选择图片，请检查相册权限' }); },
    });
  },
  selectProduct(e) { this.setData({ product: e.currentTarget.dataset.type }); },
  editRemark(e) { this.setData({ remark: e.detail.value }); },
  async submit() {
    if (this.data.submittedId) return;
    if (await this.createOrder()) this.showOrder();
  },
  async createOrder() {
    if (this.data.busy || !this.active() || !requireSession()) return;
    if (this.data.submittedId) return this.data.submittedId;
    try {
      const { path, taskId, product, activityId, remark } = this.data;
      if (!path) throw new Error('请选择制作图片');
      if (!this.data.address.recipient_name) throw new Error('请先填写收货地址');
      const address = validatedAddress(this.data.address);
      this.setData({ busy: '提交中', error: '' });
      if (!taskId && !this._uploaded) this._uploaded = await uploadImage(path);
      if (!this.active()) return;
      const payload = { product_type: product, activity_id: activityId, address, remark: remark.trim(),
        ...(taskId ? { image_task_id: taskId } : { image_url: this._uploaded }) };
      // Retain the same key after an ambiguous response. Never persist contact details.
      const signature = JSON.stringify(payload);
      if (signature !== this._signature) {
        this._signature = signature;
        this._requestId = 'order_' + Date.now() + '_' + Math.random().toString(36).slice(2);
      }
      const { order } = await api('/guzi/orders', 'POST', { ...payload, request_id: this._requestId });
      if (!order || !order.id) throw new Error('未获取到订单，请重试');
      if (!this.active()) return;
      this.setData({ submittedId: order.id });
      return order.id;
    } catch (error) {
      if (this.active()) this.setData({ error: error.message || '提交失败，请重试' });
    } finally {
      if (this.active()) this.setData({ busy: '' });
    }
  },
  showOrder() {
    if (!this.active() || !this.data.submittedId) return;
    wx.redirectTo({ url: '/pages/guzi/orders?id=' + encodeURIComponent(this.data.submittedId) + '&submitted=1' });
  },
});
