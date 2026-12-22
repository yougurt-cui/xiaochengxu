const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const pets = [{ id: 'a', name: '奶糖' }, { id: 'b', name: '糯米' }];
const record = { id: 'old', profile_id: 'b', certificate_type: 'neuter', event_date: '2024-02-29', image_url: '/old' };
let owner = 'alice', page, cached, album, denied = false, modal, downloadStatus = 200;
const posts = [];
const wx = {
  downloadFile: o => o.success({ statusCode: downloadStatus, tempFilePath: 'local.png' }),
  saveImageToPhotosAlbum(o) {
    if (denied) return o.fail({ errMsg: 'saveImageToPhotosAlbum:fail auth deny' });
    album = o.filePath;
    o.success();
  },
  showModal: o => { modal = o; },
  showToast() {},
};
const read = path => fs.readFileSync(path, 'utf8').replace(/^import .*;$/gm, '').replace(/export /g, '');
const dayKey = vm.runInNewContext(read('utils/pet-store.js') + '; dayKey');
vm.runInNewContext(read('pages/pet-space/certificate.js'), {
  Page(def) { page = { ...def, setData(values) { Object.assign(this.data, values); } }; },
  wx, dayKey, accountKey: () => owner, mapPet: p => p, currentPet: () => pets[1],
  cachePetList: list => { cached = list; }, requireSession: () => true, hasSession: () => true,
  mediaUrl: url => 'https://test.invalid' + url, errorText: e => e.message, clearTimeout, setTimeout: () => 1,
  async api(path, method, body) {
    if (path === '/cat-profiles?limit=100') return { items: pets };
    if (path === '/pet-certificates/types') return { items: [{ id: 'neuter' }] };
    if (path === '/pet-certificates?limit=100') return { items: [record] };
    if (path === '/pet-certificates/old') return { certificate: record };
    assert.equal(path, '/pet-certificates');
    assert.equal(method, 'POST');
    posts.push({ ...body });
    return { certificate: { ...body, id: 'new', image_url: '/new' } };
  },
});
async function run() {
  page.onShow();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(page.data.date, '2024-02-29');
  await page.viewHistory();
  assert.equal(page.data.image, 'https://test.invalid/old');
  page.edit();
  page.showSheet('pet');
  page.choose({ currentTarget: { dataset: { index: 0 } } });
  assert.equal(page.data.date, '');
  assert.equal(page.data.history, null);
  page.generate();
  assert.equal(page.data.sheet, 'date');
  const year = page.data.years.indexOf(2023);
  assert.ok(year >= 0);
  page.changeDate({ detail: { value: [year, 1, 30] } });
  page.confirmDate();
  assert.equal(page.data.date, '2023-02-28');
  assert.equal(posts.length, 0);
  await Promise.all([page.generate(), page.generate()]);
  assert.deepEqual(posts, [{ profile_id: 'a', certificate_type: 'neuter', event_date: '2023-02-28' }]);
  assert.equal(cached[0].neutered, true);
  assert.equal(cached[0].neutered_date, '2023-02-28');
  assert.equal(cached[1].neutered, undefined);
  page.edit();
  page.showSheet('date');
  page.updateWheel([year + 1, 1, 28]);
  page.confirmDate();
  await page.generate();
  assert.equal(posts[1].event_date, '2024-02-29');
  assert.equal(page.data.history.id, 'new');
  downloadStatus = 404;
  await page.save();
  assert.equal(album, undefined);
  downloadStatus = 200;
  denied = true;
  await page.save();
  assert.equal(modal.confirmText, '去设置');
  denied = false;
  await page.save();
  assert.equal(album, 'local.png');
  assert.equal(page.data.saved, true);
  page.edit();
  const pending = page.generate();
  owner = 'bob';
  page.onShow();
  await pending;
  assert.equal(page.data.image, '');
  page.onUnload();
  console.log('PASS certificate: history, pet switching, calendar, create/update, duplicate submit, cache, album and account isolation');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
