// Exercise the actual page handlers without login, network calls or sending messages.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const storage = new Map();
const navigations = [];
let pet, definition, hidden;
const question = '帮我对比常吃的粮食和试用粮区别';
const accountKey = key => key + ':tester';
const pending = accountKey('pending-trial-question');
const wx = {
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  navigateTo: options => navigations.push(options),
  switchTab: options => navigations.push(options),
  showToast() {},
};
const load = file => fs.readFileSync(file, 'utf8').replace(/^import .*;$/gm, '').replace(/export function /g, 'function ');
function page(file) {
  vm.runInNewContext(['utils/modal-layout.js', 'utils/guzi-intro.js', file].map(load).join('\n'), {
    wx, categories: [], accountKey, currentPet: () => pet, Page: p => { definition = p; },
    chatMethods: {}, assistantShareMethods: {}, setTimeout, clearTimeout,
  });
  return {
    ...definition,
    setData(patch) { Object.assign(this.data, patch); },
    getTabBar() { return { setData(patch) { if ('modalHidden' in patch) hidden = patch.modalHidden; } }; },
    async refreshChatPet() {},
  };
}
const home = page('pages/home/index.js');
const assistant = page('pages/assistant/index.js');
const tap = id => home.openExperience({ currentTarget: { dataset: { id } } });
function enterAssistant() {
  const nav = navigations.pop();
  assert.equal(nav.url, '/pages/assistant/index');
  assert.equal(storage.get(pending), question);
  assistant.onShow();
  nav.complete();
  assert.equal(storage.has(pending), false);
  assert.equal(assistant.data.inputMessage, question);
}
(async () => {
  const template = load('pages/home/index.wxml');
  assert.equal(template.match(/bindtap="openExperience"/g).length, 2);
  assert.equal(home.data.experiences.map(e => e.label).join(','), '领证书,玩表情包,做谷子,领试吃');
  for (const { id } of home.data.experiences) {
    for (const suffix of ['.webp', '-title.png', '-gift.webp']) {
      assert.ok(fs.statSync('static/activity/experience/' + id + suffix).size);
    }
  }
  for (const [id, url] of Object.entries({
    certificate: '/pages/pet-space/certificate', emoji: '/pages/guzi/emoji', guzi: '/pages/guzi/index',
  })) {
    home.setData({ showGuziIntro: true });
    await tap(id);
    assert.equal(navigations.pop().url, url);
    assert.equal(home.data.showGuziIntro, false);
  }
  home.setData({ showGuziIntro: true });
  await tap('trial');
  assert.equal(hidden, true);
  assert.equal(home.data.showTrialBinding, true);
  assert.equal(home.data.showGuziIntro, false);
  assert.equal(navigations.length, 0);
  home.askTrialQuestion();
  home.askTrialQuestion();
  assert.equal(navigations.length, 1);
  assert.equal(hidden, false);
  enterAssistant();
  await tap('trial');
  home.bindTrialPet();
  const editor = navigations.pop();
  assert.equal(editor.url, '/pages/pet-space/pet-edit?mode=create');
  assert.equal(storage.has(pending), false);
  pet = { id: 'cat-1' };
  editor.events.petSaved(pet.id);
  home.onShow();
  enterAssistant();
  await tap('trial');
  assert.equal(home.data.showTrialBinding, false);
  const failed = navigations.pop();
  failed.fail();
  failed.complete();
  assert.equal(storage.has(pending), false);
  pet = null;
  home._petSync = Promise.resolve().then(() => { pet = { id: 'cloud' }; });
  await tap('trial');
  enterAssistant();
  assert.equal(navigations.length, 0);
  assistant.data.inputMessage = '原有草稿';
  storage.set(pending, question);
  assistant.onShow();
  assert.equal(assistant.data.inputMessage, question + '\n原有草稿');
  assistant.data.inputMessage = '字'.repeat(4000);
  storage.set(pending, question);
  assistant.onShow();
  assert.equal(assistant.data.inputMessage, '字'.repeat(4000));
  console.log('PASS home experiences: assets, four routes, skip, save, prefill once, retry and cold start');
})().catch(error => { console.error(error); process.exitCode = 1; });
