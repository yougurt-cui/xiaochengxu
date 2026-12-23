import { playMenu } from './play-menu';
import { createGeneration, MAX_PHOTO_BYTES } from './generation';
import { api, mediaUrl, requireSession } from '../../api/miniprogram';
import { accountKey } from '../../utils/pet-store';
import { shareCard } from '../../utils/share';

const EMOJI_PAGE = '/pages/guzi/emoji';
const IMAGE_PATH = '/api/miniprogram/moment-images/';
const PACK_PATTERN = /^[0-9a-f]{32}(?:\.[0-9a-f]{32}){8}$/;
const NEW_YEAR = 'pet-new-year';
const STYLE_ID = 'pet-attitude';
Page({
  data: {
    playMenu,
    generationSlots: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    state: 'editing', photoPath: '', originalPath: '', choosing: false,
    withCaption: true, styles: [], styleId: '', stylesLoading: false, stylesError: '',
    results: [], savedCount: 0, activeIndex: -1, animated: false, saving: false,
    error: '', generationLabel: '可爱正在赶来…', saveLabel: '',
  },
  onLoad(options = {}) {
    this._alive = true;
    this._account = accountKey('pet-emoji');
    if (options.pack !== undefined) {
      this._shared = true;
      if (!PACK_PATTERN.test(options.pack)) {
        this.setData({ state: 'invalid' });
        return;
      }
      const results = options.pack.split('.').map(id => {
        const pngUrl = mediaUrl(IMAGE_PATH + id);
        return { pngUrl, imagePath: pngUrl, saved: false };
      });
      this.setData({ state: 'success', results, styleId: options.style === NEW_YEAR ? NEW_YEAR : STYLE_ID });
      return;
    }
    this._fresh = options.create === '1';
    if (!this._fresh) this.restore();
    this.loadStyles();
  },
  onShow() {
    const account = accountKey('pet-emoji');
    if (this._shared) {
      if (this._account !== account) {
        this._account = account;
        this.setData({ results: this.data.results.map(item => ({ ...item, saved: false })), savedCount: 0, saving: false });
      }
      if (this._albumSettingsReturn) this._albumSettingsReturn();
      return;
    }
    if (this._account !== account) {
      const draft = this._account === 'pet-emoji:guest' && this.data.state === 'editing' && !this.data.results.length
        ? { photoPath: this.data.photoPath, originalPath: this.data.originalPath, styleId: this.data.styleId, withCaption: this.data.withCaption } : null;
      if (this._task) this._task.cancel();
      this._task = null;
      this._account = account;
      this.setData({ state: 'editing', photoPath: '', originalPath: '', styleId: (this.data.styles.find(item => item.id === STYLE_ID) || this.data.styles[0] || {}).id || '', withCaption: true, results: [], savedCount: 0, activeIndex: -1, error: '', saving: false });
      this.restore();
      if (draft && draft.photoPath) { this.setData(draft); this.persist(); }
    }
    if (this._albumSettingsReturn) this._albumSettingsReturn();
    this.updateLeaveAlert();
  },
  onUnload() {
    this.persist(); this._alive = false;
    if (this._task) this._task.cancel();
    if (this._albumSettingsReturn) this._albumSettingsReturn();
  },
  onShareAppMessage() {
    const { state, results, styleId } = this.data;
    if (state === 'success' && results.length === 9) {
      const prefix = mediaUrl(IMAGE_PATH);
      const pack = results.map(item => item.pngUrl.startsWith(prefix) ? item.pngUrl.slice(prefix.length) : '').join('.');
      if (PACK_PATTERN.test(pack)) {
        return shareCard('今天的聊天，它包了！送你 9 张宠物表情包', EMOJI_PAGE, { pack, style: styleId }, results[0].pngUrl);
      }
    }
    return shareCard('让毛孩子替你说，生成专属表情包', EMOJI_PAGE);
  },
  isCurrent(account) { return this._alive && this._account === account && accountKey('pet-emoji') === account; },
  persist() {
    if (this._shared || (this._fresh && !this.data.photoPath) || !this.isCurrent(this._account)) return;
    const { photoPath, originalPath, state, results, styleId, withCaption } = this.data;
    try { wx.setStorageSync(this._account, { photoPath, originalPath, state, styleId, withCaption, results: results.map(item => ({ ...item, imagePath: item.pngUrl })) }); } catch (_) { /* Current page remains usable if storage is full. */ }
  },
  restore() {
    try {
      const saved = wx.getStorageSync(this._account);
      if (!saved) return;
      if (!saved.photoPath) { this.setData({ styleId: saved.styleId || STYLE_ID, withCaption: saved.withCaption !== false }); return; }
      const results = Array.isArray(saved.results) && saved.results.length === 9 && saved.results.every(item => item && item.pngUrl) ? saved.results : [];
      const state = saved.state === 'success' && results.length === 9 ? 'success' : ['generating', 'failed'].includes(saved.state) ? 'failed' : 'editing';
      this.setData({ photoPath: saved.photoPath, originalPath: saved.originalPath || saved.photoPath, styleId: saved.styleId || STYLE_ID, withCaption: saved.withCaption !== false,
        results, savedCount: results.filter(item => item.saved).length, state,
        error: state === 'failed' ? '上次任务已保留，点击继续查看' : '' });
    } catch (_) { /* Ignore invalid local drafts. */ }
  },
  async loadStyles() {
    if (this.data.stylesLoading) return;
    this.setData({ stylesLoading: true, stylesError: '' });
    try {
      const response = await api('/image-generations/prompts');
      if (!this._alive) return;
      const styles = (Array.isArray(response.badge_styles) ? response.badge_styles : [])
        .filter(item => item && [STYLE_ID, NEW_YEAR].includes(item.id) && item.available !== false)
        .map(item => item.id === NEW_YEAR
          ? { id: item.id, name: item.name || '宠物拜年表情包', image: 'assets/emoji-new-year-demo.jpg' }
          : { id: item.id, name: item.name || '毛孩子有脾气', image: 'assets/styles/pet-attitude.jpg' });
      const selected = styles.find(item => item.id === this.data.styleId) || styles.find(item => item.id === STYLE_ID) || styles[0];
      this.setData({ styles, styleId: this.data.state === 'editing' ? (selected ? selected.id : '') : this.data.styleId,
        stylesError: styles.length ? '' : '表情包风格暂未开放' });
    } catch (error) { if (this._alive) this.setData({ stylesError: error.message || '风格加载失败，请重试' }); }
    finally { if (this._alive) this.setData({ stylesLoading: false }); }
  },
  openPlay(event) {
    if (this._openingPlay || this.data.choosing) return;
    const autoGenerate = event.currentTarget.dataset.generate === true || event.currentTarget.dataset.generate === 'true';
    const mode = autoGenerate ? 'voice' : event.currentTarget.dataset.mode || 'voice';
    if (!playMenu.some(item => item.id === mode)) return;
    const photoPath = this.data.photoPath;
    if (autoGenerate && photoPath && !requireSession()) return;
    this._openingPlay = true;
    wx.navigateTo({ url: '/pages/guzi/play?mode=' + mode, success: result => {
      if (photoPath) result.eventChannel.emit('petPhoto', { path: photoPath, autoGenerate });
    }, complete: () => { this._openingPlay = false; } });
  },
  selectCaption(event) {
    if (this.data.state !== 'editing' || this._task || this.data.saving) return;
    this.setData({ withCaption: event.currentTarget.dataset.caption !== 'none' });
    this.persist();
  },
  selectStyle(event) {
    if (this.data.state !== 'editing') return;
    if (this.data.styles.some(item => item.id === event.currentTarget.dataset.id)) {
      this.setData({ styleId: event.currentTarget.dataset.id }); this.persist();
    }
  },
  async generate() {
    if (this._task || this.data.saving || this.data.choosing) return;
    if (!this.data.photoPath) return this.choosePhoto();
    if (!this.data.styleId || (this.data.state === 'editing' && !this.data.styles.some(item => item.id === this.data.styleId))) return;
    if (!requireSession()) return;
    const account = this._account;
    this.setData({ state: 'generating', activeIndex: -1, error: '', generationLabel: '可爱正在赶来…' });
    this.persist();
    const task = createGeneration({ photoPath: this.data.photoPath, prompt: '', style: this.data.styleId, output: 'emoji', withCaption: this.data.withCaption,
      onStage: (stage, count) => { if (this.isCurrent(account) && stage === 'preparing') this.setData({ generationLabel: count ? `正在准备表情包 ${count} / 9` : '表情包已生成，正在准备图片…' }); } });
    this._task = task;
    try {
      const result = await task.promise;
      if (!this.isCurrent(account) || this._task !== task) return;
      if (!result.emojiItems || result.emojiItems.length !== 9) throw new Error('表情包结果不完整，请重试');
      this.setData({ state: 'success', results: result.emojiItems, savedCount: 0 });
      this.persist(); this.updateLeaveAlert();
    } catch (error) {
      if (this.isCurrent(account) && !error.cancelled) { this.setData({ state: 'failed', error: error.message || '生成失败，请重试' }); this.persist(); }
    } finally { if (this._task === task) this._task = null; }
  },
  showPreview(event) { this.setData({ activeIndex: Number(event.currentTarget.dataset.index), animated: false }); },
  closePreview() { if (!this.data.saving) this.setData({ activeIndex: -1, animated: false }); },
  changePreview(event) { if (!this.data.saving) this.setData({ activeIndex: event.detail.current }); },
  toggleAnimated() { this.setData({ animated: !this.data.animated }); },
  imageFailed(event) {
    const index = Number(event.currentTarget.dataset.index);
    const item = this.data.results[index];
    if (!item) return;
    if (item.imagePath !== item.pngUrl) this.setData({ [`results[${index}].imagePath`]: item.pngUrl });
    else wx.showToast({ title: '图片加载失败，请检查网络', icon: 'none' });
  },
  startMaking() {
    if (this.data.saving) return;
    if (!this._shared) return this.editAgain();
    wx.navigateTo({ url: EMOJI_PAGE + '?create=1' });
  },
  async editAgain() {
    if (this.data.saving || this._task) return;
    if (this.data.results.some(item => !item.saved)) {
      const confirmed = await new Promise(resolve => wx.showModal({ title: '还有表情包未保存', content: '开始新一组后将替换当前结果。', confirmText: '继续制作', cancelText: '先保存', success: r => resolve(r.confirm), fail: () => resolve(false) }));
      if (!confirmed || !this._alive) return;
    }
    this.setData({ state: 'editing', activeIndex: -1, error: '' }); this.persist();
  },
  updateLeaveAlert() {
    if (this._shared) return;
    if (this.data.results.some(item => !item.saved)) {
      if (wx.enableAlertBeforeUnload) wx.enableAlertBeforeUnload({ message: '还有表情包未保存，确定离开吗？' });
    } else if (wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
  },
  async leavePage() {
    if (this.data.activeIndex >= 0) return this.closePreview();
    if (this.data.saving) return;
    if (!this._shared && this.data.results.some(item => !item.saved)) {
      const leave = await new Promise(resolve => wx.showModal({ title: '还有表情包未保存', content: '确定离开吗？', confirmText: '仍然离开', cancelText: '留下保存', success: r => resolve(r.confirm), fail: () => resolve(false) }));
      if (!leave || !this._alive) return;
    }
    if (wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
    if (getCurrentPages().length > 1) wx.navigateBack({ fail: () => this.updateLeaveAlert() });
    else wx.switchTab({ url: '/pages/home/index', fail: () => this.updateLeaveAlert() });
  },
  choosePhoto() {
    if (this.data.choosing || this.data.state === 'generating' || this.data.saving) return;
    this.setData({ choosing: true });
    wx.chooseMedia({
      count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], sizeType: ['original'],
      success: async ({ tempFiles }) => {
        try {
          const file = tempFiles && tempFiles[0];
          if (!file || !file.tempFilePath) throw new Error('未能读取照片，请重试');
          const size = file.size || await new Promise((resolve, reject) => {
            wx.getFileSystemManager().getFileInfo({ filePath: file.tempFilePath, success: r => resolve(r.size), fail: reject });
          });
          if (size > MAX_PHOTO_BYTES) throw new Error('请选择 10MB 以内的照片');
          const info = await new Promise((resolve, reject) => wx.getImageInfo({ src: file.tempFilePath, success: resolve, fail: reject }));
          if (!['jpeg', 'jpg', 'png'].includes(String(info.type).toLowerCase())) throw new Error('请选择 JPG 或 PNG 照片');
          if (info.width < 15 || info.height < 15 || info.width * info.height > 36000000) throw new Error('照片尺寸不支持，请换一张');
          if (this._alive) this.openCrop(file.tempFilePath);
        } catch (error) {
          if (this._alive) wx.showToast({ title: error.message || '照片读取失败', icon: 'none' });
        } finally {
          if (this._alive) this.setData({ choosing: false });
        }
      },
      fail: error => {
        if (!this._alive) return;
        this.setData({ choosing: false });
        if (!/cancel/.test(error.errMsg || '')) wx.showToast({ title: '无法选择照片，请检查相册权限', icon: 'none' });
      },
    });
  },
  recropPhoto() { if (this.data.state === 'editing' && !this.data.choosing && this.data.originalPath) this.openCrop(this.data.originalPath); },
  openCrop(source) {
    wx.navigateTo({
      url: '/pages/guzi/crop',
      events: {
        photoCropped: ({ path }) => {
          if (this._alive && path) { this.setData({ photoPath: path, originalPath: source, state: 'editing', error: '' }); this.persist(); }
        },
      },
      success: result => result.eventChannel.emit('cropSource', { path: source }),
      fail: () => wx.showToast({ title: '裁剪页面打开失败', icon: 'none' }),
    });
  },
  openAlbumSettings(system = false) {
    return new Promise((resolve, reject) => wx.showModal({
      title: '允许保存到相册',
      content: system ? '微信还没有系统相册权限，请前往手机设置开启。' : '请开启“保存到相册”，返回后将继续保存图像。',
      confirmText: '去设置',
      success: choice => {
        if (!choice.confirm || !this._alive) { resolve(false); return; }
        // These APIs require a user gesture: call directly inside the modal callback.
        if (!system) {
          wx.openSetting({
            success: updated => {
              const granted = updated.authSetting?.['scope.writePhotosAlbum'] === true;
              if (!granted && this._alive) wx.showToast({ title: '未开启相册权限，图片尚未保存', icon: 'none' });
              resolve(this._alive && granted);
            }, fail: reject,
          });
          return;
        }
        if (!wx.openAppAuthorizeSetting) {
          wx.showToast({ title: '请在手机设置中开启微信的相册权限', icon: 'none' });
          resolve(false); return;
        }
        this._albumSettingsReturn = () => {
          this._albumSettingsReturn = null;
          try {
            const granted = this._alive && wx.getAppAuthorizeSetting().albumAuthorized !== 'denied';
            if (!granted && this._alive) wx.showToast({ title: '系统相册权限未开启，图片尚未保存', icon: 'none' });
            resolve(granted);
          } catch (error) { reject(error); }
        };
        wx.openAppAuthorizeSetting({
          // Success means settings opened, not that the user has returned.
          fail: error => { this._albumSettingsReturn = null; reject(error); },
        });
      }, fail: reject,
    }));
  },
  async ensureAlbumPermission() {
    const scope = 'scope.writePhotosAlbum';
    const system = wx.getAppAuthorizeSetting ? wx.getAppAuthorizeSetting() : {};
    if (system.albumAuthorized === 'denied' && !await this.openAlbumSettings(true)) return false;
    const settings = await new Promise((resolve, reject) => wx.getSetting({ success: resolve, fail: reject }));
    if (!this._alive) return false;
    const granted = (settings.authSetting || {})[scope];
    if (granted === true) return true;
    if (granted === false) return this.openAlbumSettings();
    // WeChat presents its native privacy/permission dialogs here. Do not swallow
    // authorize:fail errors: the API name itself contains the substring "auth".
    await new Promise((resolve, reject) => wx.authorize({ scope, success: resolve, fail: reject }));
    return this._alive;
  },
  saveAll() { return this.saveItems(this.data.results.map((_, index) => index)); },
  saveCurrent() { if (this.data.activeIndex >= 0) return this.saveItems([this.data.activeIndex]); },
  async saveItems(indices) {
    if (this.data.saving || !indices.length) return;
    const account = this._account;
    this.setData({ saving: true, saveLabel: '正在保存…' });
    try {
      if (!await this.ensureAlbumPermission() || !this.isCurrent(account)) return;
      for (const index of indices) {
        if (!this.isCurrent(account)) return;
        const item = this.data.results[index];
        if (!item || item.saved) continue;
        let source = item.imagePath;
        if (/^https?:\/\//.test(source)) {
          source = await new Promise((resolve, reject) => wx.downloadFile({ url: item.pngUrl, timeout: 60000,
            success: r => r.statusCode === 200 ? resolve(r.tempFilePath) : reject(new Error('图片下载失败')), fail: reject }));
        }
        const info = await new Promise((resolve, reject) => wx.getImageInfo({ src: source, success: resolve, fail: reject }));
        if (!this.isCurrent(account)) return;
        const ext = { png: 'png', jpeg: 'jpg', jpg: 'jpg' }[String(info.type).toLowerCase()];
        if (!ext) throw new Error('图片格式不支持');
        const file = `${wx.env.USER_DATA_PATH}/emoji-${Date.now()}-${index}.${ext}`;
        try {
          await new Promise((resolve, reject) => wx.getFileSystemManager().copyFile({ srcPath: info.path || source, destPath: file, success: resolve, fail: reject }));
          if (!this.isCurrent(account)) return;
          await new Promise((resolve, reject) => wx.saveImageToPhotosAlbum({ filePath: file, success: resolve, fail: reject }));
          if (!this.isCurrent(account)) return;
          const results = this.data.results.map((entry, i) => i === index ? { ...entry, saved: true } : entry);
          const savedCount = results.filter(entry => entry.saved).length;
          this.setData({ results, savedCount, saveLabel: `已保存 ${savedCount} / 9` });
          this.persist(); this.updateLeaveAlert();
        } finally { try { wx.getFileSystemManager().unlink({ filePath: file, fail() {} }); } catch (_) { /* Temporary file cleanup is best effort. */ } }
      }
      if (this.isCurrent(account)) wx.showToast({ title: indices.length === 1 ? '已保存到相册' : '已保存全部 9 张', icon: 'success' });
    } catch (error) {
      if (this.isCurrent(account)) wx.showModal({ title: '保存未完成', content: '已保存的图片会保留，再次点击只保存未完成的图片。请检查相册权限或网络后重试。', showCancel: false });
    } finally { if (this.isCurrent(account)) this.setData({ saving: false, saveLabel: '' }); }
  },
});
