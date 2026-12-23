const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = path => fs.readFileSync(path, 'utf8').replace(/^import .*;$/gm, '').replace(/export /g, '');
const storage = new Map([['miniprogram_token', 'token']]);
const playMenu = vm.runInNewContext(read('pages/guzi/play-menu.js') + '; playMenu');
let uploads = [], requests = [], downloads = [], timers = [], account = 'alice';
const wx = {
  getStorageSync: k => storage.get(k), setStorageSync: (k, v) => storage.set(k, v), removeStorageSync: k => storage.delete(k),
  uploadFile: args => { uploads.push(args); return { abort() {} }; },
  request: args => { requests.push(args); return { abort() {} }; },
  downloadFile: args => { downloads.push(args); return { abort() {} }; },
  getImageInfo: args => args.success({ width: 320, height: 320, type: 'png', path: args.src }),
};
const context = vm.createContext({ wx, config: { apiBaseUrl: 'https://test.invalid' }, mediaUrl: u => u.startsWith('/') ? `https://test.invalid${u}` : u,
  accountKey: key => `${key}:${account}`, setTimeout: fn => { timers.push(fn); return fn; }, clearTimeout: fn => { timers = timers.filter(t => t !== fn); } });
vm.runInContext(read('pages/guzi/generation.js'), context);
const make = () => context.createGeneration({ photoPath: 'crop.jpg', prompt: '', style: 'pet-attitude', output: 'emoji' });
const items = Array.from({ length: 9 }, (_, i) => ({ caption: `表情${i}`, png_url: `/png/${i}`, gif_url: `/gif/${i}` }));
const reply = (transport, emoji_items = items) => transport.success({ statusCode: 200, data: { ok: true, item: { id: 'a'.repeat(32), status: 'succeeded', image_url: '/sheet', emoji_items } } });
async function run() {
  const task = make();
  assert.equal(uploads[0].formData.style, 'pet-attitude');
  assert.equal(uploads[0].formData.with_caption, 'true');
  assert.equal(uploads[0].formData.prompt, undefined);
  reply(uploads[0]);
  for (let i = 0; i < 3; i++) downloads.at(-1).success({ statusCode: 200, tempFilePath: `/tmp/${i}.png` });
  downloads.at(-1).fail();
  await assert.rejects(task.promise, /取回原结果/);
  assert.ok(storage.has('emoji-generation:pet-attitude:alice'));
  assert.equal(storage.has('guzi-generation:pet-attitude:alice'), false);
  const retry = make();
  assert.equal(uploads.length, 1, 'partial download must resume original task');
  reply(requests.at(-1));
  for (let i = 0; i < 9; i++) {
    assert.ok(downloads.at(-1).url.endsWith(`/png/${i}`));
    downloads.at(-1).success({ statusCode: 200, tempFilePath: `/tmp/${i}.png` });
  }
  const result = await retry.promise;
  assert.equal(result.emojiItems.length, 9);
  assert.equal(result.emojiItems[8].caption, '表情8');
  assert.equal(result.emojiItems[0].gifUrl, 'https://test.invalid/gif/0');
  assert.equal(storage.has('emoji-generation:pet-attitude:alice'), false);
  const legacy = make(); reply(uploads.at(-1));
  // Interrupt while PNGs are downloading; the accepted task remains resumable.
  legacy.cancel(); await assert.rejects(legacy.promise, e => e.cancelled);
  const missing = make(); reply(requests.at(-1), []);
  await assert.rejects(missing.promise, /完整的 9 张/);
  const switched = make(); account = 'bob'; reply(requests.at(-1));
  await assert.rejects(switched.promise, /登录状态/);

  account = 'alice';
  for (const [play, count] of [['voice', 2], ['ask', 1], ['reply', 1], ['decline', 2], ['mischief', 2]]) {
    const task = context.createGeneration({ photoPath: 'pet.jpg', prompt: '', style: 'pet-attitude', output: 'emoji', play });
    assert.equal(uploads.at(-1).formData.play, play);
    assert.equal(uploads.at(-1).formData.with_caption, undefined, 'scene plays must not receive grid caption flags');
    assert.ok(storage.has(`emoji-generation:pet-attitude:${play}:alice`));
    reply(uploads.at(-1), items.slice(0, count).map(item => ({ png_url: item.png_url, caption: '默认台词', caption_suggestions: ['第一句', '第二句'] })));
    for (let i = 0; i < count; i++) downloads.at(-1).success({ statusCode: 200, tempFilePath: `/tmp/play-${i}.png` });
    const generated = await task.promise;
    assert.equal(generated.emojiItems.length, count);
    assert.equal(generated.emojiItems[0].captionSuggestions.join(','), '第一句,第二句');
  }

  let definition, resolveTask, calls = 0, albumCalls = [], failSave = 2;
  account = 'alice';
  Object.assign(wx, {
    showToast() {}, showModal: args => args.success && args.success({ confirm: true }),
    getSetting: args => args.success({ authSetting: { 'scope.writePhotosAlbum': true } }),
    env: { USER_DATA_PATH: '/user' },
    getFileSystemManager: () => ({ copyFile: args => args.success({}), unlink() {} }),
    saveImageToPhotosAlbum: args => { albumCalls.push(args.filePath); if (albumCalls.length === failSave) args.fail(new Error('save failed')); else args.success({}); },
  });
  vm.runInNewContext(read('pages/guzi/emoji.js'), { playMenu, wx, Page: p => { definition = p; },
    accountKey: key => `${key}:${account}`, requireSession: () => true, mediaUrl: context.mediaUrl,
    shareCard: vm.runInNewContext(read('utils/share.js') + '; shareCard'), MAX_PHOTO_BYTES: 1e7,
    api: async () => ({ badge_styles: [{ id: 'felt', name: '毛毡' }, { id: 'pet-new-year', name: '宠物拜年表情包' }, { id: 'pet-attitude', name: '毛孩子有脾气' }] }),
    createGeneration: args => { calls++; assert.equal(args.output, 'emoji'); assert.equal(args.withCaption, false); return { promise: new Promise(r => { resolveTask = r; }), cancel() {} }; },
  });
  const page = { ...definition, data: structuredClone(definition.data), _alive: true, _account: 'pet-emoji:alice', setData(patch) { Object.assign(this.data, patch); } };
  await page.loadStyles(); assert.equal(page.data.styles.length, 2);
  assert.equal(page.data.styleId, 'pet-attitude');
  page.selectStyle({ currentTarget: { dataset: { id: 'pet-new-year' } } });
  await page.loadStyles();
  assert.equal(page.data.styleId, 'pet-new-year');
  page.selectCaption({ currentTarget: { dataset: { caption: 'none' } } });
  page.restore(); assert.equal(page.data.withCaption, false, 'caption choice restores before photo upload');
  const pickers = [];
  wx.chooseMedia = options => pickers.push(options);
  await page.generate();
  await page.generate();
  page.choosePhoto();
  assert.equal(pickers.length, 1, 'both controls share the active photo picker');
  pickers[0].fail({ errMsg: 'chooseMedia:fail cancel' });
  assert.equal(page.data.choosing, false);
  page.choosePhoto();
  assert.equal(pickers.length, 2, 'cancel allows another selection');
  pickers[1].fail({ errMsg: 'chooseMedia:fail cancel' });
  page.data.photoPath = 'crop.jpg';
  const pending = page.generate(); await page.generate(); assert.equal(calls, 1);
  resolveTask(result); await pending; assert.equal(page.data.state, 'success');
  await page.saveAll(); assert.equal(page.data.savedCount, 1); assert.equal(page.data.saving, false);
  failSave = -1; await page.saveAll(); assert.equal(page.data.savedCount, 9);
  assert.equal(albumCalls.length, 10, 'resume skips first successfully saved image');
  await page.saveAll(); assert.equal(albumCalls.length, 10);
  page.data = structuredClone(definition.data); page.restore();
  assert.equal(page.data.results.length, 9); assert.equal(page.data.savedCount, 9);
  assert.equal(page.data.withCaption, false);
  assert.ok(page.data.results[0].imagePath.startsWith('https://'), 'restore uses stable URLs, not expired temp files');
  const urls = items.map((_, i) => context.mediaUrl('/api/miniprogram/moment-images/' + String(i).repeat(32)));
  page.data.results = urls.map(pngUrl => ({ pngUrl, saved: true, imagePath: 'private-temp.png' }));
  const card = page.onShareAppMessage();
  assert.equal(card.imageUrl, urls[0]);
  assert.ok(card.path.startsWith('/pages/guzi/emoji?pack='));
  assert.doesNotMatch(card.path, /private-temp|crop.jpg|alice/);
  const open = options => {
    const instance = { ...definition, data: structuredClone(definition.data), setData: page.setData };
    instance.onLoad(options); instance.onShow();
    return instance;
  };
  account = 'friend';
  const draft = { photoPath: 'friend.jpg', state: 'success', results: page.data.results };
  storage.set('pet-emoji:friend', draft);
  const shared = open(Object.fromEntries(new URLSearchParams(card.path.split('?')[1])));
  assert.equal(shared.data.state, 'success');
  assert.equal(shared.data.styleId, 'pet-new-year');
  assert.equal(shared.data.savedCount, 0);
  assert.equal(shared.onShareAppMessage().path, card.path);
  const download = wx.downloadFile;
  const fetched = [];
  wx.downloadFile = args => { fetched.push(args.url); args.success({ statusCode: 200, tempFilePath: '/tmp/shared.png' }); };
  shared.showPreview({ currentTarget: { dataset: { index: 0 } } });
  await shared.saveCurrent(); assert.equal(shared.data.savedCount, 1);
  shared.closePreview(); await shared.saveAll();
  assert.deepEqual(fetched, urls);
  assert.equal(shared.data.savedCount, 9);
  wx.downloadFile = download;
  let destination;
  wx.navigateTo = args => { destination = args.url; };
  shared.startMaking();
  assert.equal(destination, '/pages/guzi/emoji?create=1');
  const maker = open({ create: '1' });
  assert.equal(maker.data.state, 'editing');
  assert.equal(maker.data.photoPath, '');
  maker.onUnload(); shared.onUnload();
  assert.equal(open({ pack: 'https://foreign.invalid' }).data.state, 'invalid');
  assert.equal(storage.get('pet-emoji:friend'), draft);
  account = 'bob'; page.onShow(); assert.equal(page.data.results.length, 0);
  assert.equal(page.data.photoPath, '');
  page._account = 'pet-emoji:guest'; page.data.state = 'editing'; page.data.photoPath = 'guest-crop.jpg';
  page.data.originalPath = 'guest-original.jpg'; account = 'new-user'; page.onShow();
  assert.equal(page.data.photoPath, 'guest-crop.jpg', 'first login preserves the photo just selected');
  let playDefinition;
  const playRequests = [];
  vm.runInNewContext(read('pages/guzi/play.js'), {
    playMenu, wx, Page: p => { playDefinition = p; }, accountKey: key => key + ':' + account,
    mediaUrl: u => 'https://test.invalid' + u, requireSession: () => true,
    shareCard: (title, path, query) => ({ title, path, query }),
    api: async () => ({ emoji_plays: ['voice', 'decline', 'mischief', 'ask', 'reply'], emoji_chat_scenes: ['door', 'box'] }),
    createGeneration: args => {
      playRequests.push(args);
      const count = ['ask', 'reply'].includes(args.play) ? 1 : 2;
      return { cancel() {}, promise: Promise.resolve({ emojiItems: Array.from({ length: count }, (_, i) => ({
        pngUrl: 'https://test.invalid/api/miniprogram/moment-images/' + String(i + 1).repeat(32),
        imagePath: 'generated-' + i, caption: '服务端台词' + i, captionSuggestions: Array.from({ length: 12 }, (_, j) => '候选' + j),
      })) }) };
    },
  });
  const playPage = { ...playDefinition, data: structuredClone(playDefinition.data),
    setData(patch) { Object.assign(this.data, patch); }, redraw() {} };
  playPage.onLoad({ mode: 'guess' });
  assert.equal(playPage.data.mode, 'mischief', 'legacy guess entry migrates to generated mischief');
  assert.equal(playPage.data.tiles.length, 2);
  for (const { id } of playMenu) {
    playPage.onLoad({ mode: id });
    assert.equal(playPage.data.theme, id);
  }
  playPage.init('voice');
  assert.equal(playPage.data.options.length, 6);
  const firstBatch = playPage.data.options.join(',');
  playPage.refreshLines(); assert.notEqual(playPage.data.options.join(','), firstBatch);
  playPage.refreshLines(); assert.equal(playPage.data.options.join(','), firstBatch);
  playPage.typeLine({ detail: { value: '新的台词' } });
  assert.equal(playPage.data.tiles[0].caption, '新的台词');
  playPage.clearLine(); assert.equal(playPage.data.tiles[0].caption, '');
  playPage.init('voice'); assert.equal(playPage.data.tiles[0].caption, '', 'empty edited captions survive restore');
  playPage.changePlay(); assert.equal(playPage.data.menuOpen, true);
  playPage.data.busy = '生成中';
  playPage.selectMode({ currentTarget: { dataset: { mode: 'decline' } } });
  assert.equal(playPage.data.mode, 'voice', 'mode cannot change during generation');
  playPage.data.busy = '';
  playPage.selectMode({ currentTarget: { dataset: { mode: 'decline' } } });
  assert.equal(playPage.data.mode, 'decline'); assert.equal(playPage.data.menuOpen, false);
  playPage.data.tiles = playPage.data.tiles.map((t, i) => ({ ...t, path: 'local-' + i, saved: false }));
  albumCalls = []; failSave = 2;
  await playPage.saveAll(); assert.equal(playPage.data.savedCount, 1);
  failSave = -1; await playPage.saveAll(); assert.equal(playPage.data.savedCount, 2);
  assert.equal(albumCalls.length, 3, 'two-image save retries only the missing image');
  playPage.applyLine('修改后'); assert.equal(playPage.data.savedCount, 1, 'editing invalidates only the selected export');
  account = 'another-owner'; playPage.onShow();
  assert.equal(playPage.data.personal, false); assert.equal(playPage.data.savedCount, 0);
  playPage.data.tiles = []; await playPage.save();
  for (const mode of ['voice', 'decline', 'mischief', 'duet']) {
    playPage.onLoad({ mode });
    await playPage.generate('pet.jpg');
    assert.equal(playRequests.at(-1).play, mode === 'duet' ? 'ask' : mode);
    assert.equal(playPage.data.tiles[0].caption, '服务端台词0');
    assert.equal(playPage.data.options.length, 6);
    assert.equal(playPage.data.tiles[0].suggestions.length, 12);
    if (mode === 'duet') assert.equal(playPage.data.tiles[1].id, '', 'ask generates only the initiator');
  }
  playPage.onLoad({ mode: 'duet', from: 'a'.repeat(32), pair_scene: 'box', caption: encodeURIComponent('朋友的新台词') });
  const friendSrc = playPage.data.tiles[0].src;
  assert.equal(playPage.data.tiles[0].caption, '朋友的新台词');
  await playPage.generate('reply.jpg');
  assert.equal(playRequests.at(-1).play, 'reply');
  assert.equal(playRequests.at(-1).pairScene, 'box');
  assert.equal(playPage.data.tiles[0].src, friendSrc, 'reply preserves the inviter image');
  assert.equal(playPage.data.tiles[0].caption, '朋友的新台词');
  assert.equal(playPage.data.selected, 1);
  assert.equal(playPage.data.editText, '服务端台词0', 'reply editor points to its own returned caption');
  playPage.onLoad({ mode: 'duet', pair_scene: 'box' });
  assert.equal(playPage.shareInvitation().query.pair_scene, 'box');
  const sceneTask = context.createGeneration({ photoPath: 'pet.jpg', prompt: '', style: 'pet-attitude', output: 'emoji', play: 'ask', pairScene: 'box' });
  assert.equal(uploads.at(-1).formData.pair_scene, 'box');
  assert.ok(storage.has('emoji-generation:pet-attitude:ask:box:another-owner'));
  sceneTask.cancel(); await assert.rejects(sceneTask.promise, e => e.cancelled);
  let navigation, transferred, receivePhoto;
  wx.navigateTo = options => { navigation = options; };
  page.data.photoPath = 'home-crop.jpg';
  page.openPlay({ currentTarget: { dataset: { generate: 'true' } } });
  assert.equal(navigation.url, '/pages/guzi/play?mode=voice');
  navigation.success({ eventChannel: { emit: (name, payload) => { transferred = payload; } } });
  navigation.complete();
  assert.equal(transferred.autoGenerate, true);
  playPage.getOpenerEventChannel = () => ({ on: (name, handler) => { receivePhoto = handler; } });
  playPage._entryPhotoReceived = false;
  playPage.onLoad({ mode: 'voice' });
  playPage.data.personal = true; playPage.data.pending = true;
  const priorCalls = playRequests.length;
  receivePhoto(transferred); receivePhoto(transferred);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(playRequests.length, priorCalls + 1, 'CTA generates once even with restored results and duplicate events');
  assert.equal(playRequests.at(-1).play, 'voice');
  assert.equal(playRequests.at(-1).photoPath, 'home-crop.jpg');
  page.data.photoPath = '';
  transferred = null;
  page.openPlay({ currentTarget: { dataset: { generate: 'true' } } });
  navigation.success({ eventChannel: { emit: (name, payload) => { transferred = payload; } } });
  navigation.complete();
  assert.equal(transferred, null, 'without a photo the entry must not submit generation');
  storage.delete('emoji-generation:pet-attitude:another-owner');
  for (const withCaption of [true, false]) {
    const festival = context.createGeneration({ photoPath: 'same.jpg', prompt: '', style: 'pet-new-year', output: 'emoji', withCaption });
    const form = uploads.at(-1).formData;
    assert.deepEqual(Object.keys(form).sort(), ['request_id', 'style', 'with_caption']);
    assert.equal(form.style, 'pet-new-year');
    assert.equal(form.with_caption, String(withCaption));
    festival.cancel(); await assert.rejects(festival.promise, e => e.cancelled);
  }
  const withoutText = () => context.createGeneration({ photoPath: 'same.jpg', prompt: '', style: 'pet-attitude', output: 'emoji', withCaption: false });
  const plain = withoutText();
  assert.equal(uploads.at(-1).formData.with_caption, 'false');
  const plainRequest = uploads.at(-1).formData.request_id;
  plain.cancel(); await assert.rejects(plain.promise, e => e.cancelled);
  const plainRetry = withoutText();
  assert.equal(uploads.at(-1).formData.request_id, plainRequest, 'same option retries with the original request ID');
  plainRetry.cancel(); await assert.rejects(plainRetry.promise, e => e.cancelled);
  const captioned = context.createGeneration({ photoPath: 'same.jpg', prompt: '', style: 'pet-attitude', output: 'emoji', withCaption: true });
  assert.equal(uploads.at(-1).formData.with_caption, 'true');
  assert.notEqual(uploads.at(-1).formData.request_id, plainRequest, 'changing caption mode creates a new request ID');
  captioned.cancel(); await assert.rejects(captioned.promise, e => e.cancelled);
  console.log('PASS emoji: nine PNGs, GIF metadata, download retry without regeneration, cancellation, legacy response, account isolation, duplicate submit, partial album save and result restoration');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
