const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let definition, account = 'alice', calls = [], notices = [];
let availableStyles = ['japanese-ink', 'korean-flat', 'lifestyle-doodle', 'felt-relief'].map(id => ({ id }));
const wx = { hideKeyboard() {}, pageScrollTo() {}, showToast: o => notices.push(o.title), enableAlertBeforeUnload() {}, disableAlertBeforeUnload() {} };
vm.runInNewContext(fs.readFileSync('pages/guzi/index.js', 'utf8').replace(/^import .*;$/gm, ''), {
  Page: value => { definition = value; }, wx, DEFAULT_PROMPT: '', DEMO_IMAGE: '', PROMPT_LIMIT: 2000,
  requireSession: () => true, accountKey: key => `${account}:${key}`,
  api: async () => ({ items: [{ id: 'felt', name: '毛毡', prompt: '猫' }], badge_styles: availableStyles }),
  createGeneration: options => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    calls.push({ options, resolve, reject });
    return { promise, cancel() { reject(Object.assign(new Error('cancel'), { cancelled: true })); } };
  },
});
const page = () => ({ ...definition, data: JSON.parse(JSON.stringify(definition.data)), _alive: true, setData(patch) { Object.assign(this.data, patch); } });
const tap = id => ({ currentTarget: { dataset: { id } } });
const tick = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  const p = page();
  await p.loadPromptStyles();
  assert.equal(p.data.mode, 'badge');
  assert.equal(p.data.selectedBadgeIds[0], 'japanese-ink');
  assert.equal(p.data.featured.length, 3);
  p.toggleStyles();
  assert.equal(p.data.expanded, true);
  p.selectBadgeStyle(tap('felt-relief'));
  p.toggleStyles();
  assert.equal(p.data.expanded, false);
  assert.equal(p.data.featured.length, 3);
  assert.equal(p.data.featured.filter(item => item.selected).length, 2, 'folding keeps both selections visible');
  p.selectBadgeStyle(tap('korean-flat'));
  assert.equal(p.data.selectedBadgeIds.length, 2);
  assert.match(notices.at(-1), /最多/);
  p.data.photoPath = 'pet.jpg';
  const batch = p.generate();
  await p.generate();
  assert.equal(calls.length, 1, 'double submit and two selected styles still start one task');
  assert.equal(calls[0].options.style, 'japanese-ink');
  calls[0].resolve({ imagePath: 'one.png', taskId: 'one' });
  await tick();
  assert.equal(calls.length, 2, 'second task starts after first succeeds');
  assert.equal(calls[1].options.style, 'felt-relief');
  assert.equal(p.data.completedCount, 1);
  p.viewCompleted();
  assert.equal(p.data.resultPath, 'one.png');
  assert.equal(p.data.state, 'success');
  calls[1].reject(new Error('网络中断'));
  await batch;
  assert.equal(p.data.results[0].status, 'succeeded');
  assert.equal(p.data.results[1].status, 'failed');
  assert.equal(p.data.resultPath, 'one.png');
  const retry = p.generateBatch();
  assert.equal(calls.length, 3, 'retry does not regenerate successful style');
  assert.equal(calls[2].options.style, 'felt-relief');
  calls[2].resolve({ imagePath: 'two.png', taskId: 'two' });
  await retry;
  assert.equal(p.data.completedCount, 2);
  p.selectResult({ currentTarget: { dataset: { index: 1 } } });
  assert.equal(p.data.resultPath, 'two.png');
  p.patchResult(1, { saved: true });
  assert.equal(p.hasUnsavedResults(), true, 'saving current leaves the other result protected');
  const saved = [];
  p.saveImage = async function () { saved.push(this.data.resultPath); this.patchResult(this.data.activeResult, { saved: true }); };
  await p.saveAll();
  assert.deepEqual(saved, ['one.png'], 'save all skips already saved pictures');
  assert.equal(p.data.resultPath, 'two.png', 'restore current result after saving');
  assert.equal(p.hasUnsavedResults(), false);
  let emitted;
  wx.showActionSheet = options => options.success({ tapIndex: 1 });
  wx.env = { USER_DATA_PATH: '/user' };
  wx.getImageInfo = options => options.success({ type: options.src === 'one.png' ? 'jpeg' : 'png' });
  wx.getFileSystemManager = () => ({ copyFile: options => options.success() });
  wx.navigateTo = options => options.success({ eventChannel: { emit: (name, payload) => { emitted = payload; } } });
  await p.showOff();
  assert.equal(emitted.imagePaths.length, 2, 'sharing both forwards two local copies to composer');
  assert.match(emitted.imagePaths[0], /\.jpg$/, 'use decoded JPEG format even when source filename ends in png');
  assert.match(emitted.imagePaths[1], /\.png$/, 'each shared image uses its own actual format');
  assert.equal(emitted.resultSaved, true);
  assert.equal(p.data.resultPath, 'two.png', 'sharing preserves local preview');
  p.onResultTouchStart({ touches: [{ clientX: 30, clientY: 20 }] });
  p.onResultTouchEnd({ changedTouches: [{ clientX: 130, clientY: 22 }] });
  assert.equal(p.data.resultPath, 'one.png', 'horizontal swipe switches completed results');
  const q = page(); await q.loadPromptStyles(); q.selectBadgeStyle(tap('felt-relief')); q.data.photoPath = 'pet.jpg';
  const stopped = q.generate(); calls.at(-1).reject(new Error('提交结果未知')); await stopped;
  assert.equal(q.data.results[1].status, 'waiting', 'ambiguous first task prevents a second paid submission');
  const resumed = q.generateBatch(); q.onUnload(); await resumed;
  const r = page(); await r.loadPromptStyles(); r.data.photoPath = 'pet.jpg';
  const switched = r.generate(); account = 'bob'; r.onShow(); await switched;
  assert.equal(r.data.results.length, 0); assert.equal(r.data.state, 'editing');
  availableStyles = [
    { id: 'washi-collage', name: '手工撕纸拼贴' },
    { id: 'lifestyle-doodle', name: '蜡笔表情插画' },
    { id: 'naive-hand-drawn', name: '复古角色绘本' },
    { id: 'felt-relief', name: '3D 针扎羊毛毡公仔' },
  ];
  const live = page(); await live.loadPromptStyles();
  assert.equal(live.data.badgeStyles.length, 4, 'new provider style IDs must not be filtered out');
  assert.equal(live.data.badgeStyles[0].name, '手工撕纸拼贴');
  assert.equal(live.data.badgeStyles[0].image, 'assets/styles/japanese-ink.jpg', 'collage uses the user-selected first reference');
  assert.equal(live.data.badgeStyles[2].image, 'assets/styles/korean-flat.jpg', 'storybook uses the user-selected second reference');
  assert.ok(live.data.badgeStyles.every(item => item.image), 'all four current styles have reference artwork');
  assert.equal(live.data.badgeStyles[1].name, '蜡笔表情插画', 'server names take precedence');
  live.selectBadgeStyle(tap('naive-hand-drawn'));
  live.data.photoPath = 'pet.jpg';
  const dynamicBatch = live.generate();
  assert.equal(calls.at(-1).options.style, 'washi-collage');
  calls.at(-1).resolve({ imagePath: 'collage.png' }); await tick();
  assert.equal(calls.at(-1).options.style, 'naive-hand-drawn');
  calls.at(-1).resolve({ imagePath: 'storybook.png' }); await dynamicBatch;
  assert.equal(live.data.completedCount, 2);
  availableStyles = [
    { id: 'dunhuang-apsaras', name: '敦煌飞天', preview_url: 'https://example.com/dunhuang.jpg', description: '敦煌风格参考' },
    { id: 'felt', name: '毛毡', preview_url: 'https://example.com/felt.jpg' },
    { id: 'disabled', available: false },
    { id: 'lucky-cat', name: '招财猫' },
  ];
  const previews = page(); await previews.loadPromptStyles();
  assert.equal(previews.data.badgeStyles.length, 3);
  assert.equal(previews.data.badgeStyles[0].image, 'assets/styles/dunhuang-apsaras.jpg');
  assert.equal(previews.data.badgeStyles[0].description, '敦煌风格参考');
  assert.equal(previews.data.badgeStyles[1].image, 'assets/styles/felt-relief.jpg', 'preview stays local even when API includes a URL');
  assert.equal(previews.data.badgeStyles[2].image, 'assets/styles/lucky-cat.jpg');
  availableStyles = ['dunhuang-apsaras', 'lucky-cat', 'cat-cultivator', 'pet-attitude', 'felt'].map(id => ({ id }));
  await previews.loadPromptStyles();
  for (const style of previews.data.badgeStyles) {
    const filename = style.id === 'felt' ? 'felt-relief' : style.id;
    assert.equal(style.image, `assets/styles/${filename}.jpg`);
    assert.ok(fs.existsSync(`pages/guzi/${style.image}`), 'bundled preview exists');
  }
  availableStyles = [{ id: 'felt', preview_url: null }, { id: 'unknown', preview_url: 'http://example.com/insecure.jpg' }];
  await previews.loadPromptStyles();
  assert.equal(previews.data.badgeStyles[0].image, 'assets/styles/felt-relief.jpg');
  assert.equal(previews.data.badgeStyles[1].image, '');
  console.log('PASS multi-style: max two, sequential requests, partial results, retry, per-image save, cancellation, account isolation');
})().catch(error => { console.error(error); process.exitCode = 1; });
