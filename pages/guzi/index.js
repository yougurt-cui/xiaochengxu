import { createGeneration, DEFAULT_PROMPT, DEMO_IMAGE, MAX_PHOTO_BYTES, PROMPT_LIMIT, normalizePrompt } from './generation';
import { accountKey } from '../../utils/pet-store';
import { shareCard } from '../../utils/share';
import { requireSession, api } from '../../api/miniprogram';

const STYLE_CARDS = [
  { id: 'dunhuang-apsaras', name: '敦煌飞天', description: '飘逸丝带 · 敦煌古韵', image: 'assets/styles/dunhuang-apsaras.jpg' },
  { id: 'cat-cultivator', name: '喵系修行者', description: '林间静坐 · 禅意猫生', image: 'assets/styles/cat-cultivator.jpg' },
  { id: 'lucky-cat', name: '招财猫', description: '国风财神 · 好运连连', image: 'assets/styles/lucky-cat.jpg' },
  { id: 'pet-attitude', name: '毛孩子有脾气', description: '傲娇神态 · 趣味表达', image: 'assets/styles/pet-attitude.jpg' },
  { id: 'felt', name: '毛毡', description: '风格参考 · 以生成结果为准', image: 'assets/styles/felt-relief.jpg' },
  // User-selected reference artwork for the provider's current style IDs.
  // These previews do not change the template requested from the provider.
  { id: 'washi-collage', name: '手工撕纸拼贴', description: '风格参考 · 以生成结果为准', image: 'assets/styles/japanese-ink.jpg' },
  { id: 'naive-hand-drawn', name: '复古角色绘本', description: '风格参考 · 以生成结果为准', image: 'assets/styles/korean-flat.jpg' },
  { id: 'japanese-ink', name: '日系自由线描', description: '松弛线条 · 艺术留白', image: 'assets/styles/japanese-ink.jpg' },
  { id: 'korean-flat', name: '韩式复古扁平插画', description: '几何色块 · 复古撞色', image: 'assets/styles/korean-flat.jpg' },
  { id: 'lifestyle-doodle', name: '生活涂鸦插画', description: '搞怪日常 · 夸张表情', image: 'assets/styles/lifestyle-doodle.jpg' },
  { id: 'felt-relief', name: '毛毡浮雕', description: '蓬松羊毛 · 立体手作', image: 'assets/styles/felt-relief.jpg' },
];

// Keep both selections visible when the gallery folds back to one row.
function featuredStyles(styles) {
  const remaining = 3 - styles.filter(item => item.selected).length;
  let unselected = 0;
  return styles.filter(item => item.selected || ++unselected <= remaining);
}

Page({
  data: {
    state: 'editing', photoPath: '', originalPath: '', prompt: DEFAULT_PROMPT,
    promptValid: !!DEFAULT_PROMPT.trim(), promptCount: Array.from(DEFAULT_PROMPT).length, promptLimit: PROMPT_LIMIT,
    passcodeMode: true, checkingCode: false, codeError: '', themeName: '', themeDescription: '', springTheme: false, resultTaskId: '',
    mode: 'prompt', badgeStyles: [], featured: [], expanded: false, badgeStyle: '', badgeName: '',
    selectedBadgeIds: [], results: [], activeResult: 0, completedCount: 0, batchRunning: false, batchSaving: false, hasUnfinished: false,
    stylesLoading: false, stylesError: false,
    demoImage: DEMO_IMAGE, resultPath: '', resultSaved: false, isDemo: false, preview: 'badge',
    choosing: false, saving: false, sharing: false, inputFocused: false, error: '', generationLabel: '正在生成卡通头像…',
  },
  onLoad(options = {}) { this._activityId = Number(options.activity_id); this._alive = true; this.loadPromptStyles(); },
  onShow() {
    if (this._resultAccount && this._resultAccount !== accountKey('guzi-batch')) {
      if (this._task) this._task.cancel();
      this._resultAccount = null;
      this.setData({ results: [], completedCount: 0, hasUnfinished: false, resultTaskId: '', resultPath: '', resultSaved: false, state: 'editing' });
    }
    this.updateLeaveAlert();
    if (this._albumSettingsReturn) this._albumSettingsReturn();
  },
  hasUnsavedResults() {
    return this.data.results.length ? this.data.results.some(item => item.imagePath && !item.saved) : this.data.resultPath && !this.data.resultSaved;
  },
  updateLeaveAlert() {
    if (this.hasUnsavedResults()) {
      if (wx.enableAlertBeforeUnload) wx.enableAlertBeforeUnload({
        message: '头像还未保存，离开后将无法再次下载。确定离开吗？',
      });
    } else if (wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
  },
  async leavePage() {
    if (this._leaving) return;
    this._leaving = true;
    try {
      if (this.hasUnsavedResults()) {
        const confirmed = await new Promise(resolve => wx.showModal({
          title: '头像还未保存', content: '离开后将无法再次下载本次生成的头像，确定离开吗？',
          confirmText: '仍然离开', cancelText: '留下保存',
          success: result => resolve(result.confirm), fail: () => resolve(false),
        }));
        if (!confirmed || !this._alive) return;
      }
      if (wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
      const options = { fail: () => this.updateLeaveAlert() };
      if (getCurrentPages().length > 1) wx.navigateBack(options);
      else wx.switchTab({ ...options, url: '/pages/home/index' });
    } finally { this._leaving = false; }
  },
  async loadPromptStyles() {
    if (this.data.stylesLoading) return;
    this.setData({ stylesLoading: true, stylesError: false });
    try {
      const result = await api('/image-generations/prompts');
      if (this._alive) {
        const available = Array.isArray(result.badge_styles) ? result.badge_styles : [];
        // The API owns availability and naming. Previews are fixed local artwork,
        // never an allowlist: providers can add or replace styles independently.
        const supported = available.filter((item, index) => item && item.id !== 'pet-new-year' && item.available !== false && typeof item.id === 'string' && item.id &&
          available.findIndex(other => other && other.id === item.id) === index).map(item => {
          const card = STYLE_CARDS.find(value => value.id === item.id);
          return { id: item.id, name: item.name || (card && card.name) || '预设风格',
            description: typeof item.description === 'string' && item.description.trim() ? item.description.trim() : card ? card.description : '按所选模板生成',
            image: card ? card.image : '' };
        });
        const selectedBadgeIds = this._badgeTouched
          ? this.data.selectedBadgeIds.filter(id => supported.some(item => item.id === id))
          : supported.slice(0, 1).map(item => item.id);
        const badgeStyles = supported.map(item => ({ ...item, selected: selectedBadgeIds.includes(item.id) }));
        const badge = badgeStyles.find(item => item.id === this.data.badgeStyle) || badgeStyles[0];
        this.setData({ badgeStyles, featured: featuredStyles(badgeStyles), selectedBadgeIds, passcodeMode: result.passcode_mode_enabled === true,
          ...(!this._modeTouched && badgeStyles.length ? { mode: 'badge' } : {}),
          badgeStyle: badge ? badge.id : '', badgeName: badge ? badge.name : '' });
      }
    } catch (_) {
      if (this._alive) this.setData({ stylesError: true });
    } finally {
      if (this._alive) this.setData({ stylesLoading: false });
    }
  },
  setMode(event) {
    const mode = event.currentTarget.dataset.mode;
    if (this.data.state !== 'editing' || !['badge', 'prompt'].includes(mode) || mode === this.data.mode) return;
    this._modeTouched = true;
    if (this.data.inputFocused) wx.hideKeyboard();
    this.setData({ mode, error: '', inputFocused: false });
  },
  toggleStyles() {
    this.setData({ expanded: !this.data.expanded });
  },
  selectBadgeStyle(event) {
    if (this.data.state !== 'editing') return;
    const id = event.currentTarget.dataset.id;
    if (!this.data.badgeStyles.some(item => item.id === id)) return;
    let ids = this.data.selectedBadgeIds;
    if (ids.includes(id)) ids = ids.filter(value => value !== id);
    else if (ids.length < 2) ids = [...ids, id];
    else { wx.showToast({ title: '最多选两种，请先取消一种', icon: 'none' }); return; }
    this._badgeTouched = true;
    const badgeStyles = this.data.badgeStyles.map(item => ({ ...item, selected: ids.includes(item.id) }));
    this.setData({ selectedBadgeIds: ids, badgeStyle: ids[0] || '', error: '',
      badgeStyles, featured: featuredStyles(badgeStyles) });
  },
  onUnload() {
    this._alive = false;
    if (this._codeTimer) clearTimeout(this._codeTimer);
    if (this._albumSettingsReturn) this._albumSettingsReturn();
    if (this._task) this._task.cancel();
  },
  onShareAppMessage() {
    const query = Number.isSafeInteger(this._activityId) && this._activityId > 0 ? '?activity_id=' + this._activityId : '';
    return shareCard('给毛孩子生成专属谷子', '/pages/guzi/index' + query);
  },
  openClaim() {
    if (!requireSession()) return;
    const { state, results, activeResult, resultTaskId, resultPath, isDemo } = this.data;
    const taskId = results.length ? results[activeResult].taskId : resultTaskId;
    const generated = state === 'success';
    if (generated && (!taskId || !resultPath || isDemo)) return;
    const aid = Number.isSafeInteger(this._activityId) && this._activityId > 0 ? this._activityId : 0;
    wx.navigateTo({
      url: '/pages/guzi/claim?activity_id=' + aid,
      success: res => {
        if (generated) res.eventChannel.emit('artwork', { taskId, path: resultPath });
      },
    });
  },
  onCodeInput(event) {
    const prompt = event.detail.value;
    if (this._codeTimer) clearTimeout(this._codeTimer);
    this._codeVersion = (this._codeVersion || 0) + 1;
    this.setData({ prompt, promptValid: false, checkingCode: !!prompt.trim(), codeError: '', themeName: '', themeDescription: '', springTheme: false, error: '' });
    if (prompt.trim()) this._codeTimer = setTimeout(() => this.validateCode(), 400);
  },
  async validateCode() {
    if (this._codeTimer) clearTimeout(this._codeTimer);
    const passcode = this.data.prompt.trim();
    if (!passcode) return;
    const version = this._codeVersion;
    this.setData({ checkingCode: true, codeError: '', error: '' });
    try {
      const result = await api('/image-generations/passcodes/validate', 'POST', { passcode });
      if (!this._alive || version !== this._codeVersion) return;
      this.setData({ checkingCode: false, promptValid: result.valid === true,
        springTheme: result.valid === true && /春节|新春|贺岁|农历新年/.test(result.theme_name || ''),
        themeName: result.theme_name || '', themeDescription: result.description || '',
        codeError: result.valid ? '' : result.error || '口令无效或活动已结束' });
    } catch (error) {
      if (this._alive && version === this._codeVersion) this.setData({ checkingCode: false, promptValid: false, codeError: error.message || '校验失败，请重试' });
    }
  },
  onPromptInput(event) {
    const prompt = normalizePrompt(event.detail.value);
    this.setData({ prompt, promptValid: !!prompt.trim(), promptCount: Array.from(prompt).length, error: '' });
    return prompt;
  },
  onPromptFocus() { this.setData({ inputFocused: true }); },
  onPromptBlur() { this.setData({ inputFocused: false }); },
  choosePhoto() {
    if (this.data.choosing || this.data.state === 'generating') return;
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
  recropPhoto() { if (this.data.originalPath) this.openCrop(this.data.originalPath); },
  openCrop(source) {
    wx.navigateTo({
      url: '/pages/guzi/crop',
      events: {
        photoCropped: ({ path }) => {
          if (this._alive && path) this.setData({ photoPath: path, originalPath: source, state: 'editing', error: '' });
        },
      },
      success: result => result.eventChannel.emit('cropSource', { path: source }),
      fail: () => wx.showToast({ title: '裁剪页面打开失败', icon: 'none' }),
    });
  },
  async generate() {
    if (this._task || this._batchRunning || this.data.state === 'generating' || this.data.choosing) return;
    if (this.data.mode === 'badge') return this.generateBatch();
    if (!this.data.photoPath) return this.choosePhoto();
    if (this.data.passcodeMode && !this.data.promptValid) return this.validateCode();
    if (!this.data.prompt.trim()) {
      this.setData({ error: '请填写头像描述' });
      return;
    }
    if (!requireSession()) return;
    wx.hideKeyboard();
    this.setData({ results: [], completedCount: 0, hasUnfinished: false, state: 'generating', inputFocused: false, error: '', generationLabel: '正在生成卡通头像…' });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    let task;
    try {
      task = createGeneration({
        photoPath: this.data.photoPath,
        ...(this.data.passcodeMode ? { passcode: this.data.prompt.trim() } : { prompt: this.data.prompt.trim() }),
        onStage: stage => {
          if (this._alive && this.data.state === 'generating' && stage === 'preparing') {
            this.setData({ generationLabel: '图片已生成，正在准备完整预览…' });
          }
        },
      });
      this._task = task;
      const result = await task.promise;
      if (!this._alive || this._task !== task) return;
      if (!result || !result.imagePath) throw new Error('未能获取生成结果，请重试');
      if (result.taskId) this._resultAccount = accountKey('guzi-batch');
      this.setData({ state: 'success', resultTaskId: result.taskId || '', resultPath: result.imagePath, isDemo: !!result.isDemo, preview: 'badge', resultSaved: false });
      this.updateLeaveAlert();
    } catch (error) {
      if (this._alive && this.data.passcodeMode && error.statusCode === 400) {
        this.setData({ state: 'editing', promptValid: false, themeName: '', themeDescription: '', codeError: error.message });
        return;
      }
      if (this._alive && !error.cancelled) this.setData({ state: 'failed', error: error.message || '暂时无法生成，请稍后重试。' });
    } finally {
      if (this._task === task) this._task = null;
    }
  },
  async generateBatch() {
    if (this._batchRunning || this._task || this.data.saving || this.data.batchSaving) return;
    if (!this.data.photoPath) return this.choosePhoto();
    if (!requireSession()) return;
    if (!this.data.selectedBadgeIds.length || this.data.selectedBadgeIds.length > 2) {
      this.setData({ error: '请选择 1–2 种风格' }); return;
    }
    if (this.data.state === 'editing') {
      const results = this.data.badgeStyles.filter(item => this.data.selectedBadgeIds.includes(item.id))
        .map(item => ({ ...item, status: 'waiting', imagePath: '', saved: false, error: '' }));
      this.setData({ results, activeResult: 0, completedCount: 0, resultPath: '', resultSaved: false });
    }
    this._batchRunning = true;
    const account = accountKey('guzi-batch');
    this._resultAccount = account;
    this.setData({ state: this.data.completedCount ? 'success' : 'generating', batchRunning: true, error: '', inputFocused: false });
    wx.hideKeyboard();
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    try {
      for (let index = 0; index < this.data.results.length; index++) {
        if (!this._alive || accountKey('guzi-batch') !== account) break;
        const item = this.data.results[index];
        if (item.status === 'succeeded') continue;
        this.patchResult(index, { status: 'generating', error: '' });
        const task = createGeneration({ photoPath: this.data.photoPath, prompt: '', style: item.id,
          onStage: stage => { if (this._alive && stage === 'preparing') this.patchResult(index, { status: 'preparing' }); } });
        this._task = task;
        try {
          const result = await task.promise;
          if (!this._alive || accountKey('guzi-batch') !== account) break;
          if (!result.imagePath) throw new Error('未能获取生成结果，请重试');
          this.patchResult(index, { status: 'succeeded', imagePath: result.imagePath, taskId: result.taskId, saved: false });
          if (!this.data.resultPath) this.activateResult(index);
          this.updateLeaveAlert();
        } catch (error) {
          if (this._alive && !error.cancelled) this.patchResult(index, { status: 'failed', error: error.message || '暂时无法生成，请重试' });
          // A transport failure can leave a paid task running. Resume that task
          // before submitting the next style; never overwrite its request identity.
          break;
        } finally { if (this._task === task) this._task = null; }
      }
    } finally {
      this._batchRunning = false;
      if (this._alive) {
        this.setData({ batchRunning: false, state: accountKey('guzi-batch') !== account ? 'editing' : this.data.completedCount ? 'success' : 'generating' });
        this.updateLeaveAlert();
      }
    }
  },
  patchResult(index, patch) {
    const results = this.data.results.map((item, position) => position === index ? { ...item, ...patch } : item);
    this.setData({ results, completedCount: results.filter(item => item.status === 'succeeded').length,
      hasUnfinished: results.some(item => item.status !== 'succeeded') });
  },
  activateResult(index) {
    const item = this.data.results[index];
    if (!item || !item.imagePath) return;
    this.setData({ activeResult: index, resultPath: item.imagePath, resultSaved: item.saved, isDemo: false });
  },
  selectResult(event) {
    if (this.data.saving || this.data.batchSaving || this.data.sharing) return;
    this.activateResult(Number(event.currentTarget.dataset.index));
  },
  onResultTouchStart(event) {
    const touch = event.touches && event.touches[0];
    this._resultTouch = touch ? { x: touch.clientX, y: touch.clientY } : null;
  },
  onResultTouchEnd(event) {
    const start = this._resultTouch;
    const end = event.changedTouches && event.changedTouches[0];
    this._resultTouch = null;
    if (!start || !end || this.data.saving || this.data.batchSaving || this.data.sharing) return;
    const dx = end.clientX - start.x, dy = end.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
    const index = this.data.activeResult + (dx < 0 ? 1 : -1);
    this.activateResult(index);
  },
  viewCompleted() {
    const index = this.data.results.findIndex(item => item.status === 'succeeded');
    if (index < 0) return;
    this.activateResult(index);
    this.setData({ state: 'success' });
  },
  async saveAll() {
    if (this.data.batchSaving || this.data.saving || this.data.sharing) return;
    const active = this.data.activeResult;
    this.setData({ batchSaving: true });
    try {
      for (let index = 0; index < this.data.results.length && this._alive; index++) {
        const item = this.data.results[index];
        if (!item.imagePath || item.saved) continue;
        this.activateResult(index);
        await this.saveImage();
        if (!this.data.results[index].saved) break;
      }
    } finally {
      if (this._alive) { this.activateResult(active); this.setData({ batchSaving: false }); }
    }
  },
  recreate() {
    if (this._batchRunning || this.data.saving || this.data.batchSaving) return;
    this.setData({ state: 'editing', error: '' });
    wx.pageScrollTo({ scrollTop: 0, duration: 0 });
  },
  setPreview(event) { this.setData({ preview: event.currentTarget.dataset.mode }); },
  previewResult() {
    const { state, resultPath } = this.data;
    if (state !== 'success' || !resultPath) return;
    wx.previewImage({
      current: resultPath,
      urls: this.data.results.length ? this.data.results.filter(item => item.imagePath).map(item => item.imagePath) : [resultPath],
      showmenu: true,
      fail: () => {
        if (this._alive) wx.showToast({ title: '图片预览失败，请重试', icon: 'none' });
      },
    });
  },
  async showOff() {
    if (this.data.sharing || this.data.state !== 'success' || !this.data.resultPath) return;
    if (!requireSession()) return;
    const source = this.data.resultPath;
    const account = accountKey('guzi-share');
    this.setData({ sharing: true });
    try {
      let sources = [source];
      const completed = this.data.results.filter(item => item.imagePath);
      if (completed.length > 1) {
        const choice = await new Promise(resolve => wx.showActionSheet({
          itemList: ['分享当前作品', '分享两张作品'],
          success: result => resolve(result.tapIndex), fail: () => resolve(-1),
        }));
        if (choice < 0 || !this._alive) return;
        if (choice === 1) sources = completed.map(item => item.imagePath);
      }
      const imagePaths = [];
      for (const imageSource of sources) {
        // Keep the local results intact when returning from the composer.
        const info = await new Promise((resolve, reject) => wx.getImageInfo({ src: imageSource, success: resolve, fail: reject }));
        const extension = { jpeg: 'jpg', jpg: 'jpg', png: 'png' }[String(info.type).toLowerCase()];
        if (!extension) throw new Error('图片格式不支持');
        const path = `${wx.env.USER_DATA_PATH}/guzi-post-${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`;
        await new Promise((resolve, reject) => wx.getFileSystemManager().copyFile({ srcPath: imageSource, destPath: path, success: resolve, fail: reject }));
        imagePaths.push(path);
      }
      if (!this._alive || account !== accountKey('guzi-share')) return;
      const imagePath = imagePaths[0];
      if (wx.disableAlertBeforeUnload) wx.disableAlertBeforeUnload();
      await new Promise((resolve, reject) => wx.navigateTo({
        url: '/pages/release/index?source=guzi',
        success: result => {
          result.eventChannel.emit('guziResult', { imagePath, imagePaths, account, resultSaved: !this.hasUnsavedResults() });
          resolve();
        },
        fail: reject,
      }));
    } catch (_) {
      if (this._alive) {
        this.updateLeaveAlert();
        wx.showToast({ title: '暂时无法带入图片，请重试', icon: 'none' });
      }
    } finally {
      if (this._alive) this.setData({ sharing: false });
    }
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
  async saveImage() {
    if (this.data.saving || !this.data.resultPath) return;
    this.setData({ saving: true });
    let albumFile;
    let retrySave = false;
    let saveStage = 'permission';
    try {
      if (!await this.ensureAlbumPermission()) return;
      saveStage = 'prepare';
      const source = this.data.resultPath;
      let filePath = source;
      if (/^https:\/\//.test(filePath)) {
        filePath = await new Promise((resolve, reject) => wx.downloadFile({
          url: filePath,
          success: r => r.statusCode === 200 ? resolve(r.tempFilePath) : reject(new Error('图片下载失败')),
          fail: reject,
        }));
      }
      // Download paths may have no image extension. Resolve and validate the
      // actual file, then give the album API an explicitly typed local path.
      const info = await new Promise((resolve, reject) => wx.getImageInfo({ src: filePath, success: resolve, fail: reject }));
      const extension = { jpeg: 'jpg', jpg: 'jpg', png: 'png' }[String(info.type).toLowerCase()];
      if (!extension) throw new Error('图片格式暂不支持保存到相册');
      albumFile = `${wx.env.USER_DATA_PATH}/guzi-album-${Date.now()}.${extension}`;
      await new Promise((resolve, reject) => wx.getFileSystemManager().copyFile({
        srcPath: info.path || filePath, destPath: albumFile, success: resolve, fail: reject,
      }));
      filePath = albumFile;
      if (!this._alive) return;
      saveStage = 'album';
      await new Promise((resolve, reject) => wx.saveImageToPhotosAlbum({ filePath, success: resolve, fail: reject }));
      if (this._alive && this.data.resultPath === source) {
        this.setData({ resultSaved: true });
        const index = this.data.results.findIndex(item => item.imagePath === source);
        if (index >= 0) this.patchResult(index, { saved: true });
        this.updateLeaveAlert();
      }
      if (this._alive) wx.showToast({ title: this.data.isDemo ? '示例已保存' : '已保存到相册', icon: 'success' });
    } catch (error) {
      const reason = error.errMsg || error.message || '';
      const detail = reason.replace(/^[^:]+:fail\s*/i, '');
      const diagnostic = { stage: saveStage, errMsg: reason, errno: error.errno, errCode: error.errCode };
      console.warn('guzi save image failed', diagnostic);
      if (wx.getRealtimeLogManager) wx.getRealtimeLogManager().warn('guzi album save', diagnostic);
      if (!this._alive) return;
      if (Number(error.errno) === 112 || /api scope is not declared|privacy api banned/i.test(detail)) {
        wx.showModal({ title: '暂时无法保存', content: '小程序的相册功能尚未完成隐私配置，请联系管理员处理。生成的头像仍保留在当前页面。', showCancel: false });
      } else if ([103, 104].includes(Number(error.errno)) || /auth deny|auth denied|authorize no response|user den(?:y|ied)|cancel|privacy.*(?:deny|disagree)|privacy permission is not authorized/i.test(detail)) {
        wx.showToast({ title: '未获得相册授权，图片尚未保存', icon: 'none' });
      } else if (/system.*(?:denied|permission)|permission denied/i.test(detail)) {
        if (await this.openAlbumSettings(true)) retrySave = true;
      } else {
        wx.showModal({ title: '保存未完成', content: `${saveStage === 'prepare' ? '图片读取失败' : saveStage === 'permission' ? '相册授权失败' : '相册保存失败'}，请重试。\n${reason.slice(0, 200)}${error.errno != null ? `（${error.errno}）` : ''}`, showCancel: false });
      }
    } finally {
      if (albumFile) {
        try { wx.getFileSystemManager().unlink({ filePath: albumFile, fail() {} }); } catch (_) { /* Saving must unlock even if cleanup fails. */ }
      }
      if (this._alive) this.setData({ saving: false });
    }
    if (retrySave && this._alive) return this.saveImage();
  },
});
