const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = path => fs.readFileSync(path, 'utf8').replace(/^import .*;$/gm, '').replace(/export /g, '');
const theme = JSON.parse(fs.readFileSync('theme/tokens.json', 'utf8'));
let api, saved = [], removed = [], exportFailure = false, failAt = -1, errorMessage = 'saveImageToPhotosAlbum:fail disk full', settings = false, modal, tabHidden;
const exportedPages = [], drawn = [], toasts = [];
const ctx = { measureText: s => ({ width: Array.from(s).length * 8 }), fillRect() {}, fillText(text) { drawn.push(text); }, drawImage() {}, scale() {}, beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, closePath() {}, fill() {}, stroke() {} };
const canvas = { getContext: () => ctx, createImage() { return { width: 96, height: 96, set src(value) { this.onload(); } }; } };
const wx = {
  env: { USER_DATA_PATH: '/user-data' },
  hideKeyboard() {}, showLoading() {}, hideLoading() {}, showToast(o) { toasts.push(o.title); },
  getWindowInfo: () => ({ windowWidth: 402, windowHeight: 874 }),
  getFileSystemManager: () => ({ mkdir(o) { o.success(); }, copyFile(o) { o.success(); }, rmdir(o) { o.success(); }, unlink(o) { removed.push(o.filePath); o.success?.(); } }),
  canvasToTempFilePath(o) {
    if (exportFailure) { o.fail(new Error('export failed')); return; }
    assert(o.height <= 2800); assert.equal(o.destWidth, 750);
    exportedPages.push(drawn.splice(0)); o.success({ tempFilePath: `/tmp/share-${exportedPages.length}.png` });
  },
  saveImageToPhotosAlbum(o) { if (saved.length === failAt) o.fail({ errMsg: errorMessage }); else { saved.push(o.filePath); o.success(); } },
  showModal(o) { modal = o; }, openSetting() { settings = true; },
};
vm.runInNewContext(`${read('utils/modal-layout.js')}\n${read('utils/assistant-share-render.js')}\n${read('utils/assistant-share.js')}\nexpose({shareBlocks,findSharePair,wrapPosterText,assistantShareMethods,shareImageFilename});`, {
  expose: value => { api = value; }, theme, wx, setTimeout, clearTimeout,
  downloadPetImage: async () => { throw new Error('unexpected image fetch'); }, isPrivatePetImage: () => false,
});
const groups = Array.from({ length: 9 }, (_, i) => ({ cause: `原因${i}`, mechanism: '完整原因说明'.repeat(60), manifestations: ['表现'], supporting: ['依据'], solution: { version: 1, status: 'matched', scenario: '适用情形', linked_cause: `原因${i}`, steps: ['措施'], escalation: '及时就医' } }));
const communityOverview = {
  version: 1,
  status: 'ready',
  title: '社区数据概览',
  window_label: '近6个月相关讨论分析',
  valid_experience_count: 410,
  factor_explicit_count: 62,
  action_feedback_count: 94,
  factors: [{ factor_code: 'FORMULA_INTOLERANCE', label: '配方不耐受', rate: 42 }],
  factor_note: '以62条因素明确的记录为分母，允许一个案例关联多个因素。',
  solutions: [{ solution_code: 'SWITCH_OR_REVERT_FOOD', label: '更换/恢复原粮', improvement_rate: 69 }],
  disclaimer: '统计来自社区真实经验分享，仅作日常观察参考，不构成医疗诊断或疗效保证。',
};
const messages = [{ id: 'u0', role: 'user', text: '旧问题' }, { id: 'a0', role: 'assistant', text: '旧回复' }, { id: 'u1', role: 'user', text: '这次的问题' }, { id: 'a1', role: 'assistant', healthKnowledge: { text: '需要核对', groups, community_overview: communityOverview, review_note: '请咨询兽医' } }, { id: 'u2', role: 'user', text: '后续问题' }];
assert.equal(api.findSharePair(messages, 'a1').question.id, 'u1');
for (const extra of [{}, { error: true }, { response_type: 'processing' }]) assert.equal(api.findSharePair([{ id: 1, role: 'assistant', ...extra }], 1), null);
const blocks = api.shareBlocks(messages[3]);
assert(blocks.some(b => b.text === '原因8' && b.card === 'cause-8'));
assert(!blocks.some(b => ['伴随表现', '判断依据', '应对措施', '· 表现', '· 依据', '· 措施', '及时就医'].includes(b.text)));
assert(blocks.some(b => b.text === '社区数据概览' && b.heading));
assert(blocks.some(b => b.text.includes('配方不耐受：42%')));
assert(blocks.some(b => b.text.includes('更换/恢复原粮：改善率 69%')));
assert.equal(api.wrapPosterText(ctx, '猫🐱咪\n下一行', 16).join('|'), '猫🐱|咪|下一|行');
function page(chatMessages = messages) { return { ...api.assistantShareMethods, data: { chatMessages }, setData(patch) { Object.assign(this.data, patch); }, getTabBar() { return { setData(o) { tabHidden = o.modalHidden; } }; }, createSelectorQuery() { return { select() { return this; }, fields() { return this; }, exec(cb) { cb([{ node: canvas }]); } }; } }; }
const event = { currentTarget: { dataset: { id: 'a1' } } };
assert.equal(api.shareImageFilename('拉粑粑好臭'), '拉粑粑好臭.png');
assert.equal(api.shareImageFilename('拉粑粑好臭', 1, 3), '拉粑粑好臭_2.png');
assert.equal(api.shareImageFilename('问'.repeat(25), 9, 12), '问'.repeat(17) + '_10.png');
assert.equal(Array.from(api.shareImageFilename('猫🐱'.repeat(20)).slice(0, -4)).length, 20);
assert.equal(api.shareImageFilename('../猫/怎么了?:*'), '猫怎么了.png');
assert.equal(api.shareImageFilename('   '), '图片提问.png');
assert.equal(api.shareImageFilename('问题\n内容'), '问题内容.png');

(async () => {
  const p = page(); await p.shareAssistantReply(event);
  assert(exportedPages.length > 1); assert(p.data.showSharePreview); assert(tabHidden); assert(p.data.sharePreviewCropped);
  assert.equal(p.data.shareImageCount, exportedPages.length);
  const text = exportedPages.flat().join('\n');
  assert(text.includes('这次的问题') && text.includes('原因8')); assert(!text.includes('旧问题') && !text.includes('后续问题'));
  assert(exportedPages.every(rows => rows.some(t => t.includes('不能替代兽医诊断'))));
  failAt = 1; await p.saveShareToAlbum(); assert.equal(saved.length, 1); assert(!p.data.shareSaved); assert(p.data.shareSaveError.includes('1/'));
  failAt = -1; await p.saveShareToAlbum(); assert(p.data.shareSaved); assert.equal(new Set(saved).size, p.data.shareImageCount);
  assert(saved.every((path, index) => path.endsWith('/' + api.shareImageFilename('这次的问题', index, saved.length))));
  const count = saved.length; await p.saveShareToAlbum(); assert.equal(saved.length, count, 'saved click must not duplicate');
  p.closeSharePreview(); assert(!p.data.showSharePreview); assert(!tabHidden); assert.equal(removed.filter(path => path.startsWith('/tmp/')).length, count);
  const short = page([{ id: 'u1', role: 'user', text: '你好' }, { id: 'a1', role: 'assistant', text: '你好，请问有什么可以帮你？' }]);
  await short.shareAssistantReply(event); assert(!short.data.sharePreviewCropped); assert.equal(short.data.shareImageCount, 1);
  saved = []; failAt = 0; errorMessage = 'saveImageToPhotosAlbum:fail auth deny';
  await short.saveShareToAlbum(); assert(modal); assert(!short.data.shareSaved); assert(!short.data.shareSaving);
  modal.success({ confirm: false }); assert(!settings); modal.success({ confirm: true }); assert(settings);
  failAt = -1; await short.saveShareToAlbum(); assert(short.data.shareSaved);
  assert(saved[0].endsWith('/你好.png'));
  short.clearSharePreview();
  const failed = page(); exportFailure = true; await failed.shareAssistantReply(event); assert(!failed.data.showSharePreview); assert.equal(failed._sharingReply, false); assert(toasts.includes('export failed'));
  exportFailure = false;
  const disposed = page(); disposed._shareDisposed = true; await disposed.shareAssistantReply(event); assert(!disposed.data.showSharePreview);
  console.log('PASS: share pairing, complete cards, pagination, short/long modal, tab-bar, album save, partial retry, permission, cleanup and export failure');
})().catch(error => { console.error(error); process.exitCode = 1; });
