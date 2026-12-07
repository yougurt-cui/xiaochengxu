const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
let definition, preference = {}, saved, query;
const source = fs.readFileSync('pages/home/index.js', 'utf8').replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '');
vm.runInNewContext(source, {
  Page: value => { definition = value; },
  categories: ['all', 'ADOPT', 'ACTIVITY', 'SLEEP', 'FUNNY', 'CHIN', 'VOMIT', 'STOOL'].map(id => ({ id })),
  loadStore: () => ({ homeFeedPreference: preference }),
  saveStore: value => { saved = value; },
  accountKey: () => 'account',
  fetchPosts: async (_, options) => { query = options; },
});
const page = { ...definition, data: { ...definition.data }, setData(value) { Object.assign(this.data, value); }, resetFeedScroll() {}, filterPosts() {} };
let reloads = 0;
page.loadFeed = () => { reloads++; };
page.restoreFeedPreference();
assert.equal(page.data.feedSort, 'latest');
page.selectCategory({ currentTarget: { dataset: { id: 'ADOPT' } } });
page.selectFeedSort({ currentTarget: { dataset: { sort: 'popular' } } });
assert.equal(page.data.category, 'ADOPT');
assert.equal(page.data.feedSort, 'popular');
assert.equal(saved.homeFeedPreference.category, 'ADOPT');
assert.equal(page.data.sortMenuOpen, false);
page.selectCategory({ currentTarget: { dataset: { id: 'ACTIVITY' } } });
assert.equal(page.data.feedSort, 'popular');
assert.equal(page.data.categoryScrollTarget, 'topic-ACTIVITY');
const previousReloads = reloads;
page.selectFeedSort({ currentTarget: { dataset: { sort: 'popular' } } });
assert.equal(reloads, previousReloads);
preference = { category: 'ADOPT', feedModeIndex: 1 };
page.restoreFeedPreference();
assert.equal(page.data.feedSort, 'popular');
preference = { category: 'ACTIVITY', feedSort: 'latest' };
page.restoreFeedPreference();
assert.equal(page.data.category, 'ACTIVITY');
assert.equal(page.data.feedSort, 'latest');
page.data.feedSort = 'popular';
(async () => {
  await definition.loadFeed.call(page);
  assert.equal(query.sort, 'popular');
  assert.equal(query.categoryCode, 'ACTIVITY');
  console.log('PASS: topic and sort stay independent, preferences migrate, redundant reloads avoided, category popularity requested');
})().catch(error => { console.error(error); process.exitCode = 1; });
