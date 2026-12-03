// Use the same bitmap for preview, album export and the two-pet composite.
const SIDE = 384;
function loadImage(canvas, src) {
  return new Promise((resolve, reject) => {
    const image = canvas.createImage();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('表情图片加载失败，请重试'));
    image.src = src;
  });
}

export async function renderPlay(page, tiles) {
  const canvas = await new Promise((resolve, reject) => {
    page.createSelectorQuery().select('#play-canvas').fields({ node: true }).exec(rows => {
      if (rows[0] && rows[0].node) resolve(rows[0].node);
      else reject(new Error('画布暂未就绪'));
    });
  });
  const images = await Promise.all(tiles.map(tile => loadImage(canvas, tile.src)));
  canvas.width = SIDE * 2;
  canvas.height = SIDE;
  const ctx = canvas.getContext('2d');
  tiles.forEach(({ caption }, index) => {
    const img = images[index];
    const offset = index * SIDE;
    const scale = Math.min(360 / img.width, 302 / img.height);
    const w = img.width * scale, h = img.height * scale;
    ctx.drawImage(img, offset + (SIDE - w) / 2, 307 - h, w, h);
    let size = 48;
    ctx.font = `bold ${size}px sans-serif`;
    while (ctx.measureText(caption).width > 354 && size > 16) {
      size -= 1;
      ctx.font = `bold ${size}px sans-serif`;
    }
    ctx.lineJoin = 'round';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#201c22';
    ctx.strokeText(caption, offset + SIDE / 2, 339);
    ctx.fillText(caption, offset + SIDE / 2, 339);
  });
  const exportRegion = (x, width) => new Promise((resolve, reject) => wx.canvasToTempFilePath({
    canvas, x, y: 0, width, height: SIDE, destWidth: width, destHeight: SIDE,
    fileType: 'png', success: result => resolve(result.tempFilePath), fail: reject,
  }, page));
  const paths = [];
  for (let i = 0; i < tiles.length; i++) paths.push(await exportRegion(i * SIDE, SIDE));
  return { paths, pair: tiles.length === 2 ? await exportRegion(0, SIDE * 2) : '' };
}
