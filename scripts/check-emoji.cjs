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
  for (const [play, count] of [['voice', 2], ['ask', 1], ['reply', 1], ['feed', 2], ['decline', 2], ['taste', 2], ['picky', 2]]) {
    const task = context.createGeneration({ photoPath: 'pet.jpg', prompt: '', style: 'pet-attitude', output: 'emoji', play });
    assert.equal(uploads.at(-1).formData.play, play);
    assert.ok(storage.has(`emoji-generation:pet-attitude:${play}:alice`));
    reply(uploads.at(-1), items.slice(0, count).map(item => ({ png_url: item.png_url })));
    for (let i = 0; i < count; i++) downloads.at(-1).success({ statusCode: 200, tempFilePath: `/tmp/play-${i}.png` });
    assert.equal((await task.promise).emojiItems.length, count);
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
    accountKey: key => `${key}:${account}`, requireSession: () => true, shareCard() {}, MAX_PHOTO_BYTES: 1e7,
    api: async () => ({ badge_styles: [{ id: 'felt', name: '毛毡' }, { id: 'pet-attitude', name: '毛孩子有脾气' }] }),
    createGeneration: args => { calls++; assert.equal(args.output, 'emoji'); return { promise: new Promise(r => { resolveTask = r; }), cancel() {} }; },
  });
  const page = { ...definition, data: structuredClone(definition.data), _alive: true, _account: 'pet-emoji:alice', setData(patch) { Object.assign(this.data, patch); } };
  await page.loadStyles(); assert.equal(page.data.styles.length, 1);
  page.data.photoPath = 'crop.jpg';
  const pending = page.generate(); await page.generate(); assert.equal(calls, 1);
  resolveTask(result); await pending; assert.equal(page.data.state, 'success');
  await page.saveAll(); assert.equal(page.data.savedCount, 1); assert.equal(page.data.saving, false);
  failSave = -1; await page.saveAll(); assert.equal(page.data.savedCount, 9);
  assert.equal(albumCalls.length, 10, 'resume skips first successfully saved image');
  await page.saveAll(); assert.equal(albumCalls.length, 10);
  page.data = structuredClone(definition.data); page.restore();
  assert.equal(page.data.results.length, 9); assert.equal(page.data.savedCount, 9);
  assert.ok(page.data.results[0].imagePath.startsWith('https://'), 'restore uses stable URLs, not expired temp files');
  account = 'bob'; page.onShow(); assert.equal(page.data.results.length, 0);
  assert.equal(page.data.photoPath, '');
  page._account = 'pet-emoji:guest'; page.data.state = 'editing'; page.data.photoPath = 'guest-crop.jpg';
  page.data.originalPath = 'guest-original.jpg'; account = 'new-user'; page.onShow();
  assert.equal(page.data.photoPath, 'guest-crop.jpg', 'first login preserves the photo just selected');
  let playDefinition;
  vm.runInNewContext(read('pages/guzi/play.js'), {
    playMenu, wx, Page: p => { playDefinition = p; }, accountKey: key => key + ':' + account,
  });
  const playPage = { ...playDefinition, data: structuredClone(playDefinition.data),
    setData(patch) { Object.assign(this.data, patch); }, redraw() {} };
  playPage.onLoad({ mode: 'guess' });
  playPage.useCasePhoto('face.jpg', 'scene.jpg');
  assert.equal(playPage.data.tiles[0].src, 'face.jpg');
  assert.equal(playPage.data.tiles[1].src, 'scene.jpg');
  assert.equal(storage.has(playPage.draftKey()), false, 'private scene photos stay in page memory');
  for (const { id } of playMenu) {
    playPage.onLoad({ mode: id });
    assert.equal(playPage.data.theme, id);
  }
  playPage.init('picky');
  assert.equal(playPage.data.theme, 'taste');
  playPage.init('guess');
  assert.equal(playPage.data.tiles[1].src, 'scene.jpg');
  account = 'another-owner'; playPage.onShow();
  assert.equal(playPage.data.tiles.length, 0);
  console.log('PASS emoji: nine PNGs, GIF metadata, download retry without regeneration, cancellation, legacy response, account isolation, duplicate submit, partial album save and result restoration');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
