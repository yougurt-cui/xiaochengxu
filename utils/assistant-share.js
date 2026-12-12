import { setModalData } from './modal-layout';
import { renderSharePoster } from './assistant-share-render';

// Only presentation fields enter the poster; never serialize the raw result or IDs.
export function shareBlocks(message) {
  const blocks = [];
  let card = '', tone = '';
  const add = (text, heading = false) => {
    if (text !== undefined && text !== null && String(text).trim()) blocks.push({ text: String(text), heading, card, tone });
  };
  const list = (items) => (items || []).forEach((item) => add(typeof item === 'string' ? `· ${item}` : [item.title, item.summary || item.text].filter(Boolean).join('：')));
  const section = (title, items) => { if (items?.length) { add(title, true); list(items); } };
  const health = message.healthKnowledge;
  const report = message.guardianReport;
  if (health) {
    add('可能的原因与判断', true); add(health.text);
    (health.groups || []).forEach((group, index) => {
      card = `cause-${index}`; tone = 'cause';
      add(group.cause, true); blocks[blocks.length - 1].causeTitle = true; add(group.mechanism);
      section('伴随表现', group.manifestations?.length ? group.manifestations : ['资料未提供']);
      section('判断依据', group.supporting?.length ? group.supporting : ['资料未提供']);
      const solution = group.solution;
      if (solution?.version === 1) {
        tone = 'solution'; add('应对措施', true);
        if (solution.status === 'matched') {
          add(solution.scenario && `请先核对是否符合此情形：${solution.scenario}`);
          add(solution.linked_cause && `关联原因：${solution.linked_cause}`);
          add(solution.action_note); list(solution.steps);
          add(solution.expected_result && `观察方向（不保证效果）：${solution.expected_result}`);
          add(solution.escalation); add(solution.review_note);
        } else add(solution.text);
      }
    });
    card = ''; tone = '';
    const overview = health.community_overview;
    if (overview && overview.status === 'ready') {
      add(overview.title || '社区数据概览', true);
      add(overview.window_label);
      add(`有效经验记录 ${overview.valid_experience_count || 0} 条 · 因素明确记录 ${overview.factor_explicit_count || 0} 条 · 有措施反馈记录 ${overview.action_feedback_count || 0} 条`);
      if (Array.isArray(overview.factors) && overview.factors.length) {
        add('社区提到的主要原因（提及率）', true);
        overview.factors.forEach((factor) => add(`· ${factor.label}：${factor.rate}%`));
        add(overview.factor_note);
      }
      if (Array.isArray(overview.solutions) && overview.solutions.length) {
        add('大家都怎么解决？（实际反馈）', true);
        overview.solutions.forEach((solution) => add(`· ${solution.label}：改善率 ${solution.improvement_rate}%`));
      }
      add(overview.disclaimer);
    }
    add(health.review_note); section('继续了解', health.questions);
  } else if (report) {
    add(`${report.pet.name || '当前宠物'}的饮食报告`, true);
    add([report.pet.breed, report.pet.life_stage].filter(Boolean).join(' · '));
    add('整体总结', true); add(report.summary.text); add(report.coverage_note);
    add('喂养建议', true); add(report.feeding.text);
    const nutrition = report.feeding.task_nutrition;
    if (!nutrition) (report.feeding.products || []).forEach((product) => {
      add(product.label, true); if (product.status === 'provisional') add('初算 · 待核对');
      add(product.structure?.headline); section('好在哪里', product.strengths); section('哪里需要留心', product.cautions);
      list(product.data_notes); add(product.note);
    });
    if (nutrition) {
      add(nutrition.note);
      (nutrition.pairs || []).forEach((pair) => {
        add(`${pair.from_label} → ${pair.to_label}`, true);
        (pair.products || []).forEach((product) => {
          add(product.label, true); section('营养优势', product.strengths); section('日常关注', product.observations);
        });
        add('换粮影响', true);
        const changeGroups = [true, false].map((better) => {
          const items = (pair.top_changes || []).filter((change) => change.right_better === better).sort((a, b) => (b.magnitude || 0) - (a.magnitude || 0));
          const copy = (field) => [...new Set(items.flatMap((item) => (item.rules || []).map((rule) => rule[field])).filter(Boolean))];
          return { title: better ? '好的方向' : '留心的方向', items, explanations: copy('recommendation_text'), observations: copy('owner_observation') };
        });
        changeGroups.forEach((group) => {
          if (!group.items?.length) return;
          add(group.title, true);
          group.items.forEach((item) => add(`${item.metric_title || item.title}：${item.from_score} → ${item.to_score} / ${item.scale_max}`));
          list(group.explanations); section('日常观察', group.observations);
        });
        (pair.health_links || []).forEach((link) => { list(link.manifestations); add(link.relation); });
        add(pair.health_note); add(pair.note);
      });
    }
    (report.feeding.comparisons || []).forEach((pair) => {
      add(`${pair.left_label} / ${pair.right_label}`, true);
      if (pair.status === 'comparable') (pair.dimensions || []).forEach((dimension) => {
        const score = (side) => side?.score == null ? '暂无分值' : `${side.score} / ${side.scale_max}`;
        add(`${dimension.title}：${score(dimension.left)} → ${score(dimension.right)}`);
      });
      add(pair.note);
    });
    add('社区经验', true); add(report.community.text);
    (report.community.items || []).forEach((item) => { add(item.title, true); add(item.text); add(item.source?.evidence_status); });
    add(report.community.note); add('接下来', true); add(report.next_steps.prompt);
    list(report.next_steps.switch_plan?.steps); add(report.next_steps.switch_plan?.confirmation); section('继续了解', report.next_steps.questions);
  } else if (message.healthSubjects?.length) {
    const overview = message.healthOverview;
    if (overview) {
      add(overview.title, true); section('好在哪里', overview.advantages); section('哪里需要留心', overview.attentions);
      section('资料不足', overview.unavailable_subjects); add(overview.note);
    }
    message.healthSubjects.forEach((subject) => {
      add(subject.label, true); add(subject.roleText);
      if (subject.hasPresentation) {
        section('好在哪里', subject.advantages); section('哪里需要留心', subject.attentions); add(subject.presentation?.note);
        if (!subject.advantages?.length && !subject.attentions?.length) add(subject.message);
      } else {
        if (!subject.concerns?.length) add(subject.message);
        (subject.concerns || []).forEach((item) => { add(item.title, true); add(item.tag); add(item.evidence_text); add(item.mechanism_text); add(item.observation_text); });
        add(subject.skippedText && `中间档暂不解读：${subject.skippedText}`); add(subject.note);
      }
      add(subject.missingText && `资料不足：${subject.missingText}`); add(subject.unmappedText && `暂缺对应知识：${subject.unmappedText}`);
    });
    (message.healthComparisons || []).forEach((item) => { add(`${item.left} 与 ${item.right} · 对比`, true); add(item.text); });
    add(message.healthCoverage); add(message.healthPrompt);
  } else if (message.knowledgeCards?.length) {
    const nodeText = (nodes) => (nodes || []).map((node) => node.type === 'text' ? node.text : `${nodeText(node.children)}${['p', 'li'].includes(node.name) ? '\n' : ''}`).join('');
    message.knowledgeCards.forEach((card) => { add(card.title, true); if (card.questions?.length) list(card.questions); else add(nodeText(card.nodes)); });
    add(message.knowledgeNote);
  } else if (message.result?.ingredient_guide?.sections) {
    const guide = message.result.ingredient_guide;
    add('先看结论', true); add(guide.intro);
    guide.sections.forEach((item) => { add(item.title, true); add(item.text); add(item.example && `例如：${item.example}`); });
    add(guide.summary);
  } else if (!message.productRecommendations?.length) {
    if (message.blocks?.length) message.blocks.forEach((block) => add(`${block.marker || ''} ${(block.segments || []).map((segment) => segment.text).join('')}`.trim()));
    else add(message.text || message.content || message.reply);
  }
  (message.productRecommendations || []).forEach((product) => {
    add(`${product.brand} · ${product.productLabel}`, true); add([product.source_label, product.stage_label].filter(Boolean).join(' · '));
    add(product.function_summary); list(product.cautions);
  });
  if (message.productRecommendations?.length) add(message.productRecommendationNote);
  if (message.result?.recommendation?.status === 'ready') {
    (message.candidates || []).forEach((item) => {
      add(`${item.brand} ${item.product_name}`, true); add(`${item.stageLabel} · 结构参考分 ${item.fit_score}`);
      section('优势', item.strengths); section('需留意', item.cautions);
    });
    add(message.recommendationNote);
  }
  add(message.riskReasons && `需要留意：${message.riskReasons}`);
  if (message.limitedInfo) add('信息有限，可补充情况让回答更准确。');
  section('继续了解', message.contextQuestions);
  section('继续了解', (message.photoQuestions || []).map((item) => item.question));
  section('继续了解', message.productQuestions);
  return blocks;
}

export function findSharePair(messages, id) {
  const index = messages.findIndex((message) => String(message.id) === String(id));
  const answer = messages[index];
  if (!answer || answer.role !== 'assistant' || answer.error || answer.response_type === 'processing') return null;
  for (let i = index - 1; i >= 0; i -= 1) {
    if (messages[i].role === 'user') return { question: messages[i], answer };
  }
  return null;
}

function removeFiles(paths) {
  if (!wx.getFileSystemManager) return;
  paths.forEach((path) => wx.getFileSystemManager().unlink({ filePath: path, fail() {} }));
}

// The 20-character limit includes a multi-image suffix, but excludes .png.
export function shareImageFilename(question, index = 0, count = 1) {
  const clean = String(question || '').replace(/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '') || '图片提问';
  const suffix = count > 1 ? `_${String(index + 1).padStart(String(count).length, '0')}` : '';
  const stem = Array.from(clean).slice(0, 20 - suffix.length).join('').trim().replace(/[. ]+$/g, '') || '图片提问';
  return `${stem}${suffix}.png`;
}

let shareSaveSequence = 0;
async function saveNamedShareImage(path, filename) {
  const fs = wx.getFileSystemManager();
  // Isolate repeated questions and concurrent pages without changing the visible name.
  const directory = `${wx.env.USER_DATA_PATH}/assistant-share-${Date.now()}-${++shareSaveSequence}`;
  const filePath = `${directory}/${filename}`;
  const call = (method, options) => new Promise((resolve, reject) => fs[method]({ ...options, success: resolve, fail: reject }));
  await call('mkdir', { dirPath: directory });
  try {
    await call('copyFile', { srcPath: path, destPath: filePath });
    await new Promise((resolve, reject) => wx.saveImageToPhotosAlbum({ filePath, success: resolve, fail: reject }));
  } finally {
    await call('unlink', { filePath }).catch(() => {});
    await call('rmdir', { dirPath: directory }).catch(() => {});
  }
}

export const assistantShareMethods = {
  async shareAssistantReply(event) {
    if (this._sharingReply || this.data.shareSaving || this.data.showSharePreview) return;
    const pair = findSharePair(this.data.chatMessages || [], event.currentTarget.dataset.id);
    if (!pair) { wx.showToast({ title: '暂未找到对应提问', icon: 'none' }); return; }
    this._sharingReply = true;
    const version = this._shareVersion = (this._shareVersion || 0) + 1;
    this.setData({ sharingReplyId: String(pair.answer.id), composerFocused: false, keyboardHeight: 0 });
    wx.hideKeyboard();
    wx.showLoading({ title: '正在生成分享图', mask: true });
    try {
      const result = await renderSharePoster(this, pair, shareBlocks(pair.answer), () => !this._shareDisposed && version === this._shareVersion);
      if (this._shareDisposed || version !== this._shareVersion) { removeFiles(result.paths); return; }
      this._sharePaths = result.paths;
      this._shareQuestion = pair.question.text || pair.question.content || '';
      this._shareSavedCount = 0;
      const info = wx.getWindowInfo();
      // Match the 362px dialog / 330px preview at the 402px design width.
      const modalWidth = Math.min(info.windowWidth - 40, 362);
      const previewWidth = modalWidth - 32;
      const availableHeight = Math.max(100, Math.min(previewWidth * 440 / 330, info.windowHeight - 244));
      const imageHeight = result.sizes[0].height / result.sizes[0].width * previewWidth;
      setModalData(this, {
        showSharePreview: true, sharePreviewSrc: result.paths[0], shareImageCount: result.paths.length,
        sharePreviewHeight: Math.min(imageHeight, availableHeight), sharePreviewCropped: imageHeight > availableHeight,
        shareSaveError: '', shareSaved: false,
      });
    } catch (error) {
      if (!this._shareDisposed && version === this._shareVersion) wx.showToast({ title: error.message || '图片生成失败，请重试', icon: 'none' });
    } finally {
      wx.hideLoading();
      this._sharingReply = false;
      if (!this._shareDisposed) this.setData({ sharingReplyId: '' });
    }
  },
  stopShareTouch() {},
  closeSharePreview() {
    if (this.data.shareSaving) return;
    this.clearSharePreview();
  },
  clearSharePreview() {
    this._shareVersion = (this._shareVersion || 0) + 1;
    removeFiles(this._sharePaths || []);
    this._sharePaths = [];
    this._shareQuestion = '';
    this._shareSavedCount = 0;
    if (!this._shareDisposed) setModalData(this, { showSharePreview: false, sharePreviewSrc: '', shareSaveError: '', shareSaved: false, shareSaving: false });
  },
  async saveShareToAlbum() {
    if (this.data.shareSaving || this.data.shareSaved || !this._sharePaths?.length) return;
    const paths = this._sharePaths.slice();
    const question = this._shareQuestion;
    const version = this._shareVersion;
    const current = () => !this._shareDisposed && version === this._shareVersion && this.data.showSharePreview;
    this.setData({ shareSaving: true, shareSaveError: '' });
    try {
      for (let i = this._shareSavedCount || 0; i < paths.length; i += 1) {
        if (!current()) return;
        await saveNamedShareImage(paths[i], shareImageFilename(question, i, paths.length));
        if (!current()) return;
        this._shareSavedCount = i + 1;
      }
      if (current()) {
        this.setData({ shareSaved: true });
        wx.showToast({ title: paths.length > 1 ? `已保存 ${paths.length} 张图片` : '已保存到相册', icon: 'success' });
      }
    } catch (error) {
      if (!current()) return;
      const message = String(error.errMsg || error.message || '');
      const denied = /auth deny|auth denied|authorize no response|permission|system deny/i.test(message);
      const saved = this._shareSavedCount || 0;
      this.setData({ shareSaveError: denied ? '请允许保存到相册后重试' : saved ? `已保存 ${saved}/${paths.length} 张，点击继续保存剩余图片` : '未能保存，请重试' });
      if (denied) wx.showModal({
        title: '允许保存到相册', content: '开启相册权限后，返回此弹窗点击保存即可继续。', confirmText: '去设置',
        success: (choice) => {
          if (!choice.confirm || !current()) return;
          const system = wx.getAppAuthorizeSetting ? wx.getAppAuthorizeSetting() : {};
          if (system.albumAuthorized === 'denied' && wx.openAppAuthorizeSetting) wx.openAppAuthorizeSetting({});
          else wx.openSetting({});
        },
      });
    } finally {
      if (current()) this.setData({ shareSaving: false });
    }
  },
};
