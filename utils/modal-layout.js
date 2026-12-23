// Custom tab bars live outside page stacking contexts. Hide them while a modal is open.
const modalKeys = [
  'showRecord',
  'showGuziIntro',
  'showTrialBinding',
  'showDevices',
  'showFoodSheet',
  'showSymptomSheet',
  'showIngredientSheet',
  'showExitModal',
  'showChatPetPicker',
  'showDailyRecord',
  'showSharePreview',
];
export function hasOpenModal(data) {
  return modalKeys.some((key) => !!data[key]);
}
export function syncModalTabBar(page) {
  const tab = typeof page.getTabBar === 'function' && page.getTabBar();
  if (tab) tab.setData({ modalHidden: hasOpenModal(page.data) });
}
export function setModalData(page, patch, callback) {
  page.setData(patch, callback);
  syncModalTabBar(page);
}
