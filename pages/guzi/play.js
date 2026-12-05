import { playMenu } from './play-menu';
import { api, mediaUrl, requireSession } from '../../api/miniprogram';
import { accountKey } from '../../utils/pet-store';
import { shareCard } from '../../utils/share';
import { createGeneration, MAX_PHOTO_BYTES } from './generation';
import { renderPlay } from './play-render';

const asset = name => '/pages/guzi/assets/plays/' + name + '.png';
const presets = {
  voice: { name: '我家开口了', hint: '毛孩子有话说，看看它想说什么～', names: ['零食雷达', '纸箱霸主'],
    images: ['snack', 'box'], lines: ['谁拆零食了', '箱子归我'], options: [['谁拆零食了', '有我的份吗', '交出零食', '我都听见了', '不带我一个？', '让我尝尝', '开饭了吗', '我也要一口', '别背着我吃', '零食交出来', '馋了馋了', '看我的眼神'], ['箱子归我', '新家已签收', '你买你的，我住我的', '这是朕的窝', '请勿打扰', '住下不走了', '此地已被占领', '大小刚刚好', '我的快乐老家', '不许收走', '今日宅家', '房租用可爱付']] },
  decline: { name: '帮我婉拒', hint: '不想出门，让它替你回', names: ['今天不出门', '给个台阶'],
    images: ['full', 'reply'], lines: ['它今晚得陪我', '改天约，好不好'], options: [['它今晚得陪我', '沙发已经扣住我了', '今天只想窝在家', '主子不批准', '今日不营业', '让我躺会儿', '不想出门', '明天再说吧', '我先休息了', '今天有约了', '被窝需要我', '先欠着吧'], ['改天约，好不好', '下次我带零食', '下回一定出门', '下次一定', '心意我收到了', '今天先放过我', '让我缓缓', '再约个时间', '下次补上', '给我留一口', '替我玩开心', '先云陪你']] },
  mischief: { name: '猜它闯啥祸', hint: '这副表情，肯定又闯祸了～', names: ['被告发言', '现场揭晓'],
    images: ['ask', 'box'], lines: ['不是我干的', '证据在这里'], options: [['不是我干的', '你猜我干了啥', '被告拒绝回答', '我只是路过', '这锅我不背', '先别生气', '听我解释', '我有不在场证明', '它自己倒的', '我还小', '这事不怪我', '下次还敢'], ['证据在这里', '案发现场', '被抓现行', '现场有点乱', '主子干的好事', '收拾残局吧', '抓到你了', '还想狡辩', '人赃并获', '这下藏不住了', '请开始解释', '今天没有零食']] },
  duet: { name: '双宠接话', hint: '你家先问，朋友来接', names: ['我家先问', '朋友来接'],
    images: ['ask', 'reply'], lines: ['你到哪了', '已经下楼了'] },

};
const knownMode = mode => Object.prototype.hasOwnProperty.call(presets, mode);
const validId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const endpoint = id => mediaUrl('/api/miniprogram/moment-images/' + id);
const idFromUrl = url => (String(url).match(/\/api\/miniprogram\/moment-images\/([a-f0-9]{32})$/) || [])[1];
const ownIndex = (mode, invited) => mode === 'duet' && invited ? 1 : 0;

Page({
  data: { playMenu, mode: 'voice', invited: false, tiles: [], selected: 0, editText: '', options: [], optionOffset: 0, editLength: 0, menuOpen: false, savedCount: 0,
    busy: '', rendering: false, error: '', pair: '', personal: false, photo: '', hint: '', title: '', pending: false },
  onLoad(query = {}) {
    this._alive = true;
    this._account = accountKey('emoji-play');
    this._invite = validId(query.from) || query.from === 'sample' ? query.from : '';
    this._inviteCaption = null;
    if (typeof query.caption === 'string' || query.caption_set === '1') {
      let caption = query.caption || '';
      try { caption = decodeURIComponent(caption); } catch (_) { /* Keep malformed legacy query text literal. */ }
      this._inviteCaption = Array.from(caption).slice(0, 16).join('');
    }
    this._pairScene = /^[a-z_]{1,32}$/.test(query.pair_scene || '') ? query.pair_scene : 'door';
    const mode = query.mode === 'guess' ? 'mischief' : query.mode;
    this.init(this._invite ? 'duet' : knownMode(mode) ? mode : 'voice');
    const channel = this.getOpenerEventChannel?.();
    channel?.on?.('petPhoto', ({ path, autoGenerate }) => {
      if (!this._alive || !path || this._entryPhotoReceived) return;
      this._entryPhotoReceived = true;
      if (autoGenerate && requireSession()) {
        // The explicit home CTA starts a new voice flow, not a restored result.
        this.init('voice', false);
        this.setData({ photo: path });
        this.generate(path);
      } else if (!this.data.personal && !this.data.pending) this.setData({ photo: path });
    });
  },
  onReady() { this._ready = true; this.redraw(); },
  onShow() {
    const account = accountKey('emoji-play');
    if (this._account && account !== this._account) {
      if (this._task) this._task.cancel();
      this._task = null; this._account = account;
      this.init(this.data.mode);
    }
  },
  onUnload() { this._alive = false; if (this._task) this._task.cancel(); },
  draftKey() { return this._account + ':' + this.data.mode + ':' + (this.data.invited ? this._invite : 'own') + (this.data.mode === 'duet' ? ':' + this._pairScene : ''); },
  persist() {
    const { tiles, personal, pending, photo } = this.data;
    try { wx.setStorageSync(this.draftKey(), { lines: tiles.map(t => t.caption), ids: tiles.map(t => t.id || ''), suggestions: tiles.map(t => t.suggestions || []), saved: tiles.map(t => !!t.saved), personal, pending, photo }); } catch (_) {}
  },
  init(mode, restore = true) {
    const preset = presets[mode];
    const invited = mode === 'duet' && Boolean(this._invite);
    this.setData({ mode, theme: mode, menuOpen: false,
      editable: !!preset.options, invited, selected: ownIndex(mode, invited), busy: '', pair: '', pending: false,
      title: preset.name, hint: invited ? '朋友先问，你家来接' : preset.hint, error: '' });
    const draft = restore ? wx.getStorageSync(this.draftKey()) || {} : {};
    const tiles = preset.images.map((name, i) => {
      let id = (draft.ids || [])[i];
      if (invited && i === 0) id = this._invite;
      const line = (draft.lines || [])[i];
      return { name: invited ? ['朋友先问', '我家来接'][i] : preset.names[i], src: validId(id) ? endpoint(id) : asset(name), id: validId(id) ? id : '',
        suggestions: Array.isArray(draft.suggestions?.[i]) ? draft.suggestions[i].filter(v => typeof v === 'string' && v.trim()).map(v => Array.from(v).slice(0, 16).join('')) : [], saved: !!draft.saved?.[i],
        caption: invited && i === 0 && this._inviteCaption !== null ? this._inviteCaption : typeof line === 'string' ? line.slice(0, 16) : preset.lines[i], path: '' };
    });
    this.setData({ tiles, personal: Boolean(draft.personal && tiles[ownIndex(mode, invited)].id), pending: !!draft.pending,
      photo: draft.photo || '', savedCount: tiles.filter(t => t.saved).length });
    this.updateEditor(ownIndex(mode, invited));
    if (this._ready) this.redraw();
  },
  changePlay() { if (!this.data.busy) this.setData({ menuOpen: !this.data.menuOpen }); },
  closeMenu() { this.setData({ menuOpen: false }); },
  selectMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!this._alive || this.data.busy || !knownMode(mode)) return;
    if (mode !== this.data.mode) this.init(mode);
    else this.closeMenu();
  },
  updateEditor(index, offset = 0) {
    const tile = this.data.tiles[index];
    if (!tile) return;
    const lines = tile.suggestions?.length ? tile.suggestions : presets[this.data.mode].options?.[index] || [];
    this.setData({ selected: index, editText: tile.caption, editLength: Array.from(tile.caption).length,
      editable: this.data.mode !== 'duet' || index === ownIndex(this.data.mode, this.data.invited),
      optionOffset: offset, options: lines.slice(offset, offset + 6), canRefresh: lines.length > 6 });
  },
  refreshLines() {
    if (this.data.busy) return;
    const tile = this.data.tiles[this.data.selected];
    const lines = tile?.suggestions?.length ? tile.suggestions : presets[this.data.mode].options?.[this.data.selected] || [];
    this.updateEditor(this.data.selected, this.data.optionOffset + 6 < lines.length ? this.data.optionOffset + 6 : 0);
  },
  selectTile(e) {
    const i = Number(e.currentTarget.dataset.index);
    if (!this.data.tiles[i] || this.data.busy) return;
    this.updateEditor(i);
  },
  typeLine(e) {
    if (this.data.busy || !this.data.editable) return;
    const value = Array.from(e.detail.value).slice(0, 16).join('');
    this.setData({ editText: value, editLength: Array.from(value).length });
    this.applyLine(value);
  },
  clearLine() { if (!this.data.busy && this.data.editable) this.typeLine({ detail: { value: '' } }); },
  setLine(e) {
    if (this.data.busy || !this.data.editable) return;
    const line = Array.from(String(e.currentTarget.dataset.line || this.data.editText).trim()).slice(0, 16).join('');
    this.setData({ editText: line, editLength: Array.from(line).length }); this.applyLine(line);
  },
  applyLine(line) {
    const tiles = this.data.tiles.map((t, i) => i === this.data.selected ? { ...t, caption: line, saved: false } : t);
    this.setData({ tiles, savedCount: tiles.filter(t => t.saved).length }); this.persist(); this.redraw();
  },
  async redraw() {
    // Serialize access to one canvas and discard stale exports after a mode or caption change.
    this._revision = (this._revision || 0) + 1;
    if (this._drawing) return;
    this._drawing = true; this.setData({ rendering: true, pair: '' });
    try {
      while (this._alive) {
        const revision = this._revision, tiles = this.data.tiles;
        if (!tiles.length) break;
        try {
          const result = await renderPlay(this, tiles);
          if (!this._alive) return;
          if (revision !== this._revision) continue;
          this.setData({ tiles: tiles.map((t, i) => ({ ...t, path: result.paths[i] })), pair: result.pair });
        } catch (_) {
          if (!this._alive) return;
          if (revision !== this._revision) continue;
          this.setData({ tiles: tiles.map(t => ({ ...t, path: '' })), pair: '', error: '图片加载失败，请重试预览' });
        }
        break;
      }
    } finally { this._drawing = false; if (this._alive) this.setData({ rendering: false }); }
  },
  retryPreview() { this.setData({ error: '' }); this.redraw(); },
  makeWithPhoto() {
    if (this.data.busy || !requireSession()) return;
    if (this.data.photo && !this.data.personal) this.generate(this.data.photo);
    else this.choosePhoto();
  },
  async choosePhoto() {
    if (this.data.busy || !requireSession()) return;
    const account = this._account;
    const current = () => this._alive && this._account === account;
    this.setData({ busy: '选择照片', error: '' });
    try {
      const response = await new Promise((resolve, reject) => wx.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], success: resolve, fail: reject }));
      if (!current()) return;
      const file = response.tempFiles[0];
      if (file.size > MAX_PHOTO_BYTES) throw new Error('请选择 10 MB 以内的照片');
      const info = await new Promise((resolve, reject) => wx.getImageInfo({ src: file.tempFilePath, success: resolve, fail: reject }));
      if (!current()) return;
      if (!['jpeg','jpg','png'].includes(info.type)) throw new Error('请选择 JPG 或 PNG 照片');
      await new Promise((resolve, reject) => wx.navigateTo({
        url: '/pages/guzi/crop',
        events: {
          photoCropped: ({ path }) => {
            if (!current() || !path) return;
            this.generate(path);
          },
        },
        success: res => {
          res.eventChannel.emit('cropSource', { path: file.tempFilePath });
          resolve();
        },
        fail: reject,
      }));
    } catch (e) { if (current() && !/cancel/.test(e.errMsg || '')) this.setData({ error: e.message || '无法选择照片' }); }
    finally { if (current() && this.data.busy === '选择照片') this.setData({ busy: '' }); }
  },
  retryGeneration() { if (this.data.photo && requireSession()) this.generate(this.data.photo); },
  async generate(photo) {
    if (this._task || this.data.busy === '生成中') return;
    const { mode, invited } = this.data;
    const play = mode === 'duet' ? (invited ? 'reply' : 'ask') : mode;
    const account = this._account;
    const current = () => this._alive && this._account === account && accountKey('emoji-play') === account;
    this.setData({ busy: '生成中', photo, pending: true, error: '' }); this.persist();
    let task;
    try {
      const meta = await api('/image-generations/prompts');
      if (!current()) return;
      if (!meta.emoji_plays?.includes(play)) throw new Error('当前服务暂未开放这个玩法，可先用示例试玩');
      if (mode === 'duet' && Array.isArray(meta.emoji_chat_scenes) && !meta.emoji_chat_scenes.includes(this._pairScene)) throw new Error('这个接话场景暂不可用，请重新发起邀请');
      task = createGeneration({ photoPath: photo, style: 'pet-attitude', prompt: '', output: 'emoji', play, pairScene: mode === 'duet' ? this._pairScene : '' });
      this._task = task;
      const { emojiItems } = await task.promise;
      if (!current()) return;
      const tiles = this.data.tiles.map(t => ({ ...t }));
      emojiItems.forEach((item, i) => {
        const index = ownIndex(mode, invited) + i;
        const id = idFromUrl(item.pngUrl);
        if (!id) throw new Error('生成结果地址异常');
        Object.assign(tiles[index], { src: item.imagePath, id, path: '', caption: item.caption || tiles[index].caption, suggestions: item.captionSuggestions || [], saved: false });
      });
      this.setData({ tiles, personal: true, pending: false, selected: ownIndex(mode, invited),
        savedCount: tiles.filter(t => t.saved).length });
      this.updateEditor(ownIndex(mode, invited));
      this.persist(); this.redraw();
    } catch (e) { if (current() && !e.cancelled) this.setData({ error: e.message || '生成失败，请重试' }); }
    finally { if (this._task === task) this._task = null;
      if (current()) this.setData({ busy: '' }); }
  },
  onShareAppMessage() { return this.shareInvitation(); },
  shareInvitation() {
    const { mode, tiles, invited } = this.data;
    if (mode === 'duet' && !invited) return shareCard('你到哪了？让你家毛孩接一句', '/pages/guzi/play',
      { mode, from: tiles[0].id || 'sample', pair_scene: this._pairScene, caption: tiles[0].caption, caption_set: '1' }, tiles[0].id ? endpoint(tiles[0].id) : '');
    return shareCard(presets[mode].name, '/pages/guzi/play', { mode });
  },
  save() { return this.saveImages([this.data.selected]); },
  saveAll() { return this.saveImages(this.data.tiles.map((_, i) => i)); },
  async saveImages(indices) {
    if (this.data.busy || this.data.rendering || !indices.length || indices.some(i => !this.data.tiles[i]?.path)) return;
    const account = this._account;
    const current = () => this._alive && account === this._account && accountKey('emoji-play') === account;
    this.setData({ busy: '保存中' });
    const fs = wx.getFileSystemManager();
    try {
      for (const index of indices) {
        if (!current()) return;
        const tile = this.data.tiles[index];
        if (tile.saved) continue;
        const png = wx.env.USER_DATA_PATH + '/pet-play-export-' + Date.now() + '-' + index + '.png';
        try {
          await new Promise((resolve, reject) => fs.copyFile({ srcPath: tile.path, destPath: png, success: resolve, fail: reject }));
          if (!current()) return;
          await new Promise((resolve, reject) => wx.saveImageToPhotosAlbum({ filePath: png, success: resolve, fail: reject }));
          if (!current()) return;
          const tiles = this.data.tiles.map((t, i) => i === index ? { ...t, saved: true } : t);
          this.setData({ tiles, savedCount: tiles.filter(t => t.saved).length }); this.persist();
        } finally { fs.unlink({ filePath: png, fail() {} }); }
      }
      if (current()) wx.showToast({ title: '已保存到相册', icon: 'success' });
    } catch (e) {
      if (!current() || /cancel/.test(e.errMsg || '')) return;
      if (!/auth|permission|deny/i.test(e.errMsg || '')) {
        wx.showToast({ title: '保存未完成，请重试剩余图片', icon: 'none' }); return;
      }
      wx.showModal({ title: '未能保存图片', content: '请在设置中允许保存到相册，再点一次保存。', confirmText: '去设置',
        success: r => { if (r.confirm && current()) wx.openSetting({}); } });
    } finally { if (current()) this.setData({ busy: '' }); }
  },
});
