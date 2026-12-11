import { downloadPetImage, isPrivatePetImage } from '../api/miniprogram';
import theme from '../config/theme';

const WIDTH = 362;
const EXPORT_WIDTH = 750;
const SCALE = EXPORT_WIDTH / WIDTH;
const PAGE_HEIGHT = 2800 / SCALE;
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
const colors = theme.colors;
const DISCLAIMER = 'AI 内容仅供参考，不能替代兽医诊断';

export function wrapPosterText(ctx, value, width) {
  const lines = [];
  String(value).split(/\r?\n/).forEach((paragraph) => {
    let line = '';
    for (const character of Array.from(paragraph)) {
      if (line && ctx.measureText(line + character).width > width) { lines.push(line); line = ''; }
      line += character;
    }
    lines.push(line);
  });
  return lines;
}

function rounded(ctx, x, y, width, height, radius, fill, stroke) {
  const r = Math.min(radius, height / 2, width / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r); ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height); ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

function font(ctx, row) { ctx.font = `${row.heading ? '600' : '400'} ${row.size || 16}px ${FONT}`; }

async function loadImage(canvas, source) {
  const local = isPrivatePetImage(source) ? await downloadPetImage(source) : source;
  const image = canvas.createImage();
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('图片加载超时，请重试')), 15000);
    image.onload = () => { clearTimeout(timeout); resolve(); };
    image.onerror = () => { clearTimeout(timeout); reject(new Error('图片加载失败，请重试')); };
    image.src = local;
  });
  if (!image.width || !image.height) throw new Error('图片尺寸不可用');
  return image;
}

// The same complete files are previewed and saved. The preview fade is UI-only.
export async function renderSharePoster(page, pair, blocks, current = () => true) {
  const canvas = await new Promise((resolve, reject) => page.createSelectorQuery().select('#assistant-share-canvas').fields({ node: true }).exec((rows) => {
    if (rows[0]?.node) resolve(rows[0].node); else reject(new Error('画布暂不可用，请重试'));
  }));
  const ctx = canvas.getContext('2d');
  const paths = [], sizes = [];
  try {
    const avatar = await loadImage(canvas, '/static/assistant/share-avatar.png');
    const entries = [];
    function paragraph(value, attrs = {}) {
      const style = { size: 16, x: 32, width: 298, height: 26, ...attrs };
      font(ctx, style);
      wrapPosterText(ctx, value, style.width).forEach((text) => entries.push({ ...style, text }));
      entries.push({ ...style, text: '', height: attrs.gap === undefined ? 16 : attrs.gap });
    }
    async function images(sources, kind, x, width) {
      for (const source of sources || []) {
        const image = await loadImage(canvas, source);
        const ratio = Math.min(width / image.width, 330 / image.height);
        entries.push({ kind, image, x, width: image.width * ratio, height: image.height * ratio + 16 });
      }
    }
    const question = pair.question.text || pair.question.content || '图片提问';
    ctx.font = `400 16px ${FONT}`;
    const bubbleWidth = Math.min(298, Math.max(110, ctx.measureText(question).width + 24));
    const questionX = WIDTH - 16 - bubbleWidth;
    entries.push({ kind: 'question', x: questionX, width: bubbleWidth, height: 12 });
    paragraph(question, { kind: 'question', x: questionX + 12, width: bubbleWidth - 24, gap: 12 });
    await images(pair.question.images, 'questionImage', 48, 298);
    entries.push({ kind: 'gap', height: 16 });
    entries.push({ kind: 'label', height: 44, image: avatar });
    entries.push({ kind: 'answer', height: 16 });
    await images(pair.answer.images, 'answer', 32, 298);
    blocks.forEach((block, index) => {
      const previous = blocks[index - 1];
      const next = blocks[index + 1];
      const inCard = !!block.card;
      const solution = block.tone === 'solution';
      const common = { kind: 'answer', card: block.card, tone: block.tone };
      if (inCard && previous?.card !== block.card) entries.push({ ...common, height: 14 });
      if (solution && previous?.tone !== 'solution') entries.push({ ...common, height: 12 });
      paragraph(block.causeTitle ? `✦ ${block.text}` : block.text, {
        ...common, heading: block.heading, x: solution ? 58 : inCard ? 46 : 32,
        width: solution ? 246 : inCard ? 270 : 298,
        size: block.causeTitle ? 17 : block.heading && !inCard ? 18 : inCard ? 15 : 16,
        color: solution && block.heading ? '#357c6a' : block.heading && inCard && !block.causeTitle ? colors.primary : colors.text,
        gap: block.heading ? 6 : 14,
      });
      if (inCard && next?.card !== block.card) {
        entries.push({ ...common, height: 14 });
        entries.push({ kind: 'answer', height: 16 });
      }
    });
    entries.push({ kind: 'answer', height: 2 });
    const pages = []; let rows = [], used = 0;
    entries.forEach((entry, index) => {
      const reserve = entry.heading ? (entries[index + 1]?.height || 0) + (entries[index + 2]?.height || 0) : 0;
      if (rows.length && used + entry.height + reserve > PAGE_HEIGHT - 112) { pages.push(rows); rows = []; used = 0; }
      rows.push(entry); used += entry.height;
    });
    if (rows.length) pages.push(rows);
    for (let index = 0; index < pages.length; index += 1) {
      if (!current()) throw new Error('分享已取消');
      const items = pages[index];
      const logicalHeight = items.reduce((sum, row) => sum + row.height, 112);
      canvas.width = EXPORT_WIDTH; canvas.height = Math.ceil(logicalHeight * SCALE);
      ctx.scale(SCALE, SCALE); ctx.textBaseline = 'top';
      ctx.fillStyle = colors.page; ctx.fillRect(0, 0, WIDTH, logicalHeight);
      let y = 24;
      const positioned = items.map((row) => { const result = { ...row, y }; y += row.height; return result; });
      function regions(key, draw) {
        let start = 0;
        while (start < positioned.length) {
          const row = positioned[start]; const value = key(row);
          if (!value) { start += 1; continue; }
          let end = start + 1;
          while (end < positioned.length && key(positioned[end]) === value) end += 1;
          const last = positioned[end - 1];
          draw(row, last.y + last.height - row.y);
          start = end;
        }
      }
      regions(row => row.kind === 'question', (row, h) => rounded(ctx, questionX, row.y, bubbleWidth, h, 18, colors.primarySoft));
      regions(row => row.kind === 'answer', (row, h) => rounded(ctx, 16, row.y, 330, h, 18, colors.surface));
      regions(row => row.card, (row, h) => rounded(ctx, 32, row.y, 298, h, 12, '#fcfaff', '#e8e0ff'));
      regions(row => row.tone === 'solution' ? row.card : '', (row, h) => rounded(ctx, 46, row.y, 270, h, 10, '#f1f8f5'));
      positioned.forEach((row) => {
        if (row.kind === 'label') {
          ctx.drawImage(avatar, 16, row.y, 24, 24); font(ctx, { size: 14, heading: true }); ctx.fillStyle = colors.secondary; ctx.fillText('宠物管家', 48, row.y + 2);
        } else if (row.image) ctx.drawImage(row.image, row.x, row.y, row.width, row.height - 16);
        else if (row.text) { font(ctx, row); ctx.fillStyle = row.color || colors.text; ctx.fillText(row.text, row.x, row.y); }
      });
      ctx.textAlign = 'center'; font(ctx, { size: 13, heading: true }); ctx.fillStyle = colors.primary;
      ctx.fillText('宠析 · 让养宠更有底气', WIDTH / 2, logicalHeight - 64);
      font(ctx, { size: 11 }); ctx.fillStyle = colors.secondary; ctx.fillText(DISCLAIMER, WIDTH / 2, logicalHeight - 40);
      if (pages.length > 1) { font(ctx, { size: 10 }); ctx.fillText(`${index + 1} / ${pages.length}`, WIDTH / 2, logicalHeight - 20); }
      ctx.textAlign = 'left';
      paths.push(await new Promise((resolve, reject) => wx.canvasToTempFilePath({ canvas, width: canvas.width, height: canvas.height,
        destWidth: canvas.width, destHeight: canvas.height, fileType: 'png', success: result => resolve(result.tempFilePath), fail: reject }, page)));
      sizes.push({ width: canvas.width, height: canvas.height });
    }
    return { paths, sizes };
  } catch (error) {
    if (wx.getFileSystemManager) paths.forEach(filePath => wx.getFileSystemManager().unlink({ filePath, fail() {} }));
    throw error;
  } finally { canvas.width = 1; canvas.height = 1; }
}
