import { api, requireSession, hasSession } from '../../api/miniprogram';
import { orderView } from '../../api/guzi';
import { accountKey } from '../../utils/pet-store';

Page({
  data: { id: '', submitted: false, items: [], detail: null, loading: false, error: '', limit: 20 },
  onLoad(options) {
    this.setData({ id: options.id || '', submitted: options.submitted === '1' });
  },
  onShow() {
    if (!hasSession()) {
      this.setData({ items: [], detail: null, error: '登录后查看申领记录' });
      return;
    }
    this.refresh();
  },
  onUnload() { this._closed = true; },
  onPullDownRefresh() { this.refresh().finally(() => wx.stopPullDownRefresh()); },
  async refresh() {
    const account = accountKey('orders');
    if (this._account !== account) {
      this._account = account;
      this.setData({ items: [], detail: null, loading: false });
    }
    if (this.data.loading) return;
    if (!requireSession()) return this.setData({ error: '登录后查看申领记录' });
    const { id, limit } = this.data;
    this.setData({ loading: true, error: '' });
    try {
      const res = await api('/guzi/orders' + (id ? '/' + encodeURIComponent(id) : '?limit=' + limit));
      if (!this._closed && account === accountKey('orders')) {
        this.setData(id ? { detail: orderView(res.order) } : { items: res.items.map(orderView) });
      }
    } catch (error) {
      if (!this._closed && account === accountKey('orders')) this.setData({ error: error.message, ...(error.statusCode === 401 ? { items: [], detail: null } : {}) });
    } finally {
      if (!this._closed && account === this._account) this.setData({ loading: false });
    }
  },
  more() { this.setData({ limit: Math.min(100, this.data.limit + 20) }); this.refresh(); },
  open(e) { wx.navigateTo({ url: '/pages/guzi/orders?id=' + encodeURIComponent(e.currentTarget.dataset.id) }); },
  list() { wx.redirectTo({ url: '/pages/guzi/orders' }); },
  copy() { wx.setClipboardData({ data: this.data.detail.tracking_no }); },
  create() { wx.navigateTo({ url: '/pages/guzi/index' }); },
});
