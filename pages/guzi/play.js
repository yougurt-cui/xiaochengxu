import { api, mediaUrl, requireSession } from '../../api/miniprogram';
import { accountKey } from '../../utils/pet-store';
import { shareCard } from '../../utils/share';
import { createGeneration, MAX_PHOTO_BYTES } from './generation';
import { renderPlay } from './play-render';

const asset = name => '/pages/guzi/assets/plays/' + name + '.png';
const presets = {
  voice: { name: '我家开口了', hint: '选一张，给它换成家里常说的那句话。', names: ['零食雷达', '纸箱霸主'],
    images: ['snack', 'box'], lines: ['谁拆零食了', '箱子归我'], options: [['谁拆零食了', '我听见了', '有我的份吗'], ['箱子归我', '新家已签收', '你买你的，我住我的']] },
  decline: { name: '帮我婉拒', group: 'voice', hint: '今晚想宅家？选一句，让毛孩替你回。', names: ['今天不出门', '给个台阶'],
    images: ['full', 'reply'], lines: ['它今晚得陪我', '改天约，好不好'], options: [['它今晚得陪我', '沙发已经扣住我了', '今天只想窝在家'], ['改天约，好不好', '下次我带零食', '下回一定出门']] },
  taste: { name: '试吃评审', group: 'feed', hint: '选它真实的试吃反应，再用照片制作。', names: ['初尝', '主子打分'],
    images: ['snack', 'full'], lines: ['闻了三秒', '这款可以续费'] },
  picky: { name: '试吃评审', group: 'feed', hint: '选它真实的试吃反应，再用照片制作。', names: ['初尝', '主子打分'],
    images: ['snack', 'ask'], lines: ['我先闻闻', '闻了三秒，走了'] },
  guess: { name: '猜它闯啥祸', hint: '选一张真实现场照，裁出猫脸当谜面。先发脸让朋友猜，再发原图揭晓。', names: ['先发谜面', '再发现场'],
    images: [], lines: ['被告拒绝回答', '案发现场'], options: [['被告拒绝回答', '你猜我干了啥'], ['案发现场', '键盘已被接管', '证据在这里']] },
  duet: { name: '双宠接话', hint: '你家先问一句，朋友用自己的毛孩接下一句。', names: ['我家先问', '朋友来接'],
    images: ['ask', 'reply'], lines: ['你到哪了', '已经下楼了'] },
  feed: { name: '谁喂过它', hint: '它负责讨饭，家里人负责拆穿。两张都能单独发。', names: ['毛孩申诉', '家人作证'],
    images: ['hungry', 'full'], lines: ['今天还没吃', '已喂，勿信'] },
};
const tabs = ['voice', 'duet', 'feed', 'guess'].map(id => ({ id, name: id === 'feed' ? '养宠家庭群' : presets[id].name }));
const themes = {
  voice: [{ id: 'voice', name: '家里口头禅' }, { id: 'decline', name: '帮我婉拒' }],
  feed: [{ id: 'feed', name: '谁喂过它' }, { id: 'taste', name: '试吃评审' }],
};
const knownMode = mode => Object.prototype.hasOwnProperty.call(presets, mode);
const validId = id => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
const endpoint = id => mediaUrl('/api/miniprogram/moment-images/' + id);
const idFromUrl = url => (String(url).match(/\/api\/miniprogram\/moment-images\/([a-f0-9]{32})$/) || [])[1];
const ownIndex = (mode, invited) => mode === 'duet' && invited ? 1 : 0;

Page({
  data: { tabs, mode: 'voice', invited: false, tiles: [], selected: 0, editText: '', options: [],
    busy: '', rendering: false, error: '', pair: '', personal: false, photo: '', hint: '', title: '', pending: false },
  onLoad(query = {}) {
    this._alive = true;
    this._account = accountKey('emoji-play');
    this._invite = validId(query.from) || query.from === 'sample' ? query.from : '';
    this.init(this._invite ? 'duet' : knownMode(query.mode) ? query.mode : 'voice');
  },
  onReady() { this._ready = true; this.redraw(); },
  onShow() {
    const account = accountKey('emoji-play');
    if (this._account && account !== this._account) {
      if (this._task) this._task.cancel();
      this._task = null; this._caseTiles = null; this._account = account;
      this.init(this.data.mode);
    }
  },
  onUnload() { this._alive = false; if (this._task) this._task.cancel(); },
  draftKey() { return this._account + ':' + this.data.mode + ':' + (this.data.invited ? this._invite : 'own'); },
  persist() {
    const { tiles, personal, pending, photo } = this.data;
    if (this.data.mode === 'guess') { this._caseTiles = tiles; return; }
    try { wx.setStorageSync(this.draftKey(), { lines: tiles.map(t => t.caption), ids: tiles.map(t => t.id || ''), personal, pending, photo }); } catch (_) {}
  },
  init(mode) {
    const preset = presets[mode];
    const invited = mode === 'duet' && Boolean(this._invite);
    const group = preset.group || mode;
    this.setData({ mode, group, themes: themes[group] || [], theme: mode === 'picky' ? 'taste' : mode,
      editable: !!preset.options, invited, selected: ownIndex(mode, invited), busy: '', pair: '', pending: false,
      title: preset.name, hint: invited ? '朋友问你到哪了，用你家毛孩回一句。' : preset.hint, error: '' });
    const draft = wx.getStorageSync(this.draftKey()) || {};
    const tiles = mode === 'guess' ? (this._caseTiles || []) : preset.images.map((name, i) => {
      let id = (draft.ids || [])[i];
      if (invited && i === 0) id = this._invite;
      const line = (draft.lines || [])[i];
      return { name: invited ? ['朋友先问', '我家来接'][i] : preset.names[i], src: validId(id) ? endpoint(id) : asset(name), id: validId(id) ? id : '',
        caption: preset.options && typeof line === 'string' && line.trim() ? line.slice(0, 16) : preset.lines[i], path: '' };
    });
    this.setData({ tiles, personal: mode === 'guess' ? !!tiles.length : Boolean(draft.personal && tiles[ownIndex(mode, invited)].id), pending: !!draft.pending,
      photo: draft.photo || '', editText: tiles[0]?.caption || '', options: preset.options ? preset.options[0] : [] });
    if (this._ready) this.redraw();
  },
  selectMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!this.data.busy && mode !== this.data.mode && knownMode(mode)) this.init(mode);
  },
  selectTile(e) {
    const i = Number(e.currentTarget.dataset.index);
    const tile = this.data.tiles[i];
    if (!tile || this.data.busy) return;
    this.setData({ selected: i, editText: tile.caption, options: presets[this.data.mode].options?.[i] || [] });
  },
  typeLine(e) { this.setData({ editText: e.detail.value }); },
  setLine(e) {
    const line = String(e.currentTarget.dataset.line || this.data.editText).trim().slice(0, 16);
    if (!this.data.editable || !this.data.tiles.length || !line || this.data.busy) return;
    const tiles = this.data.tiles.map((t, i) => i === this.data.selected ? { ...t, caption: line } : t);
    this.setData({ tiles, editText: line }); this.persist(); this.redraw();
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
  async choosePhoto() {
    if (this.data.busy || (this.data.mode !== 'guess' && !requireSession())) return;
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
      const faceOnly = this.data.mode === 'guess';
      await new Promise((resolve, reject) => wx.navigateTo({
        url: '/pages/guzi/crop',
        events: {
          photoCropped: ({ path }) => {
            if (!current() || !path) return;
            if (faceOnly) this.useCasePhoto(path, file.tempFilePath);
            else this.generate(path);
          },
        },
        success: res => {
          res.eventChannel.emit('cropSource', { path: file.tempFilePath, faceOnly });
          resolve();
        },
        fail: reject,
      }));
    } catch (e) { if (current() && !/cancel/.test(e.errMsg || '')) this.setData({ error: e.message || '无法选择照片' }); }
    finally { if (current() && this.data.busy === '选择照片') this.setData({ busy: '' }); }
  },
  useCasePhoto(face, original) {
    const preset = presets.guess;
    const tiles = [face, original].map((src, i) => ({ name: preset.names[i], caption: preset.lines[i], src, path: '' }));
    this.setData({ tiles, selected: 0, editText: tiles[0].caption, options: preset.options[0], personal: true, error: '' });
    this.persist(); this.redraw();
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
      task = createGeneration({ photoPath: photo, style: 'pet-attitude', prompt: '', output: 'emoji', play });
      this._task = task;
      const { emojiItems } = await task.promise;
      if (!current()) return;
      const tiles = this.data.tiles.map(t => ({ ...t }));
      emojiItems.forEach((item, i) => {
        const index = ownIndex(mode, invited) + i;
        const id = idFromUrl(item.pngUrl);
        if (!id) throw new Error('生成结果地址异常');
        Object.assign(tiles[index], { src: item.imagePath, id, path: '' });
      });
      this.setData({ tiles, personal: true, pending: false, selected: ownIndex(mode, invited),
        editText: tiles[0].caption, options: presets[mode].options?.[0] || [] });
      this.persist(); this.redraw();
    } catch (e) { if (current() && !e.cancelled) this.setData({ error: e.message || '生成失败，请重试' }); }
    finally { if (this._task === task) this._task = null;
      if (current()) this.setData({ busy: '' }); }
  },
  onShareAppMessage() { return this.shareInvitation(); },
  shareInvitation() {
    const { mode, tiles, invited } = this.data;
    if (mode === 'duet' && !invited) return shareCard('你到哪了？让你家毛孩接一句', '/pages/guzi/play',
      { mode, from: tiles[0].id || 'sample' }, tiles[0].id ? endpoint(tiles[0].id) : '');
    return shareCard(presets[mode].name, '/pages/guzi/play', { mode });
  },
  async save(e) {
    const { tiles, selected, pair, busy, rendering } = this.data;
    const path = e.currentTarget.dataset.pair ? pair : tiles[selected].path;
    if (!path || busy || rendering) return;
    const account = this._account;
    this.setData({ busy: '保存中' });
    const fs = wx.getFileSystemManager();
    const png = wx.env.USER_DATA_PATH + '/pet-play-export-' + Date.now() + '.png';
    try {
      await new Promise((resolve, reject) => fs.copyFile({ srcPath: path, destPath: png, success: resolve, fail: reject }));
      if (!this._alive || account !== this._account) return;
      await new Promise((resolve, reject) => wx.saveImageToPhotosAlbum({ filePath: png, success: resolve, fail: reject }));
      if (this._alive && account === this._account) wx.showToast({ title: '已保存到相册', icon: 'success' });
    } catch (e) {
      if (!this._alive || this._account !== account || /cancel/.test(e.errMsg || '')) return;
      if (!/auth|permission|deny/i.test(e.errMsg || '')) {
        wx.showToast({ title: '保存失败，请再试一次', icon: 'none' }); return;
      }
      wx.showModal({
        title: '未能保存图片', content: '请在设置中允许保存到相册，再点一次保存。', confirmText: '去设置',
        success: r => { if (r.confirm) wx.openSetting({}); } });
    } finally {
      fs.unlink({ filePath: png, fail() {} });
      if (this._alive && account === this._account) this.setData({ busy: '' });
    }
  },
});
