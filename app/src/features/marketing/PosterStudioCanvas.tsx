import React, { useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import {
  DesignerPalette,
  PosterDesignState,
  PosterFontStyle,
} from '../../types/marketing';
import {
  buildOfferFormulaSummary,
  DESIGNER_PALETTES,
} from './poster-presets';
import { getActiveCurrencySymbol, getBaseCurrencyMeta, useActiveCurrencySymbol } from '../../utils/currency';

function getFontFamily(style: PosterFontStyle): string {
  switch (style) {
    case 'editorial-serif':
      return 'Georgia, "Times New Roman", serif';
    case 'script-festive':
      return '"Brush Script MT", "Segoe Script", Georgia, cursive';
    case 'bold-display':
      return '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
    case 'impact-promo':
      return 'Impact, "Arial Black", system-ui, sans-serif';
    case 'modern-sans':
    default:
      return 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  }
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const test = `${current} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 4 && ctx.measureText(`${clipped}...`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped !== rest ? `${clipped}...` : rest);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  shape: PosterDesignState['badgeShape'],
  palette: DesignerPalette
): void {
  const label = (text || 'SPECIAL OFFER').toUpperCase().slice(0, 26);
  ctx.save();
  ctx.font = '800 24px Inter, "Segoe UI", sans-serif';
  const tw = Math.max(240, ctx.measureText(label).width + 74);

  if (shape === 'starburst') {
    const outerR = 66;
    const innerR = 52;
    const spikes = 16;
    const rx = cx + tw / 2 - 20;
    const ry = cy + 6;
    // Also draw a glowing pill centered
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2, cy - 28, tw, 56, 28);
    ctx.fill();

    // Accent starburst on left edge
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR * 0.48 : innerR * 0.42;
      const angle = (Math.PI / spikes) * i;
      const sx = cx - tw / 2 + 24 + Math.cos(angle) * r;
      const sy = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fillStyle = palette.bgFrom;
    ctx.fill();
    ctx.fillStyle = palette.accent;
    ctx.font = '900 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', cx - tw / 2 + 24, cy + 1);
    void rx;
    void ry;
  } else if (shape === 'ribbon') {
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.moveTo(cx - tw / 2 - 24, cy - 26);
    ctx.lineTo(cx + tw / 2 + 24, cy - 26);
    ctx.lineTo(cx + tw / 2 + 4, cy);
    ctx.lineTo(cx + tw / 2 + 24, cy + 26);
    ctx.lineTo(cx - tw / 2 - 24, cy + 26);
    ctx.lineTo(cx - tw / 2 - 4, cy);
    ctx.closePath();
    ctx.fill();
  } else if (shape === 'stamp') {
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 5]);
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2, cy - 28, tw, 56, 8);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = palette.cardBg;
    ctx.fillRect(cx - tw / 2 + 4, cy - 24, tw - 8, 48);
  } else if (shape === 'shield') {
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.moveTo(cx - tw / 2, cy - 28);
    ctx.lineTo(cx + tw / 2, cy - 28);
    ctx.lineTo(cx + tw / 2, cy + 8);
    ctx.lineTo(cx, cy + 32);
    ctx.lineTo(cx - tw / 2, cy + 8);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.roundRect(cx - tw / 2, cy - 28, tw, 56, 28);
    ctx.fill();
  }

  ctx.fillStyle = shape === 'stamp' ? palette.accent : palette.accentText;
  ctx.font = '800 22px Inter, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, shape === 'shield' ? cy - 2 : cy + 1);
  ctx.restore();
}

function drawDecorativeOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: PosterDesignState['graphicOverlay'],
  width: number,
  height: number,
  palette: DesignerPalette
): void {
  if (!overlay || overlay === 'none') return;
  ctx.save();
  ctx.strokeStyle = palette.accent;
  ctx.fillStyle = palette.accent;

  if (overlay === 'corners') {
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 4;
    const m = 54;
    const len = 58;
    const drawCorner = (x: number, y: number, dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(x, y + dy * len);
      ctx.lineTo(x, y);
      ctx.lineTo(x + dx * len, y);
      ctx.stroke();
    };
    drawCorner(m, m, 1, 1);
    drawCorner(width - m, m, -1, 1);
    drawCorner(m, height - 290, 1, -1);
    drawCorner(width - m, height - 290, -1, -1);
  } else if (overlay === 'sunburst') {
    ctx.globalAlpha = palette.isLight ? 0.08 : 0.12;
    const cx = width / 2;
    const cy = Math.min(height * 0.4, 430);
    for (let i = 0; i < 18; i++) {
      const a1 = (Math.PI * 2 * i) / 18;
      const a2 = a1 + Math.PI / 36;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a1) * width, cy + Math.sin(a1) * width);
      ctx.lineTo(cx + Math.cos(a2) * width, cy + Math.sin(a2) * width);
      ctx.closePath();
      ctx.fill();
    }
  } else if (overlay === 'confetti') {
    ctx.globalAlpha = 0.25;
    const seeds = [
      [110, 120, 10], [950, 130, 12], [180, 310, 8], [890, 290, 9],
      [140, 560, 11], [930, 540, 8], [210, 740, 7], [860, 720, 12],
      [80, 420, 9], [990, 440, 10],
    ];
    seeds.forEach(([x, y, r], idx) => {
      ctx.fillStyle = idx % 2 === 0 ? palette.accent : palette.textMuted;
      if (idx % 3 === 0) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, r * 1.4, r * 0.7);
      }
    });
  } else if (overlay === 'geometric-grid') {
    ctx.globalAlpha = palette.isLight ? 0.06 : 0.09;
    ctx.lineWidth = 1.5;
    for (let x = 72; x < width - 72; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 60);
      ctx.lineTo(x, height - 280);
      ctx.stroke();
    }
    for (let y = 72; y < height - 280; y += 64) {
      ctx.beginPath();
      ctx.moveTo(60, y);
      ctx.lineTo(width - 60, y);
      ctx.stroke();
    }
  } else if (overlay === 'diwali-diyas') {
    ctx.globalAlpha = 0.28;
    const drawDiya = (x: number, y: number) => {
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.ellipse(x, y, 28, 12, 0, 0, Math.PI);
      ctx.fill();
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.moveTo(x, y - 34);
      ctx.quadraticCurveTo(x + 12, y - 14, x, y - 6);
      ctx.quadraticCurveTo(x - 12, y - 14, x, y - 34);
      ctx.fill();
    };
    drawDiya(115, 118);
    drawDiya(width - 115, 118);
  }
  ctx.restore();
}

export async function renderPosterToCanvas(
  canvas: HTMLCanvasElement,
  design: PosterDesignState
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const palette =
    DESIGNER_PALETTES.find((p) => p.id === design.paletteId) || DESIGNER_PALETTES[0];

  const width = 1080;
  const height =
    design.aspectRatio === '1080x1920'
      ? 1920
      : design.aspectRatio === '1080x1350'
        ? 1350
        : 1080;
  canvas.width = width;
  canvas.height = height;

  // 1. Background Layer (Gradient + Optional Custom Photo Overlay)
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, palette.bgFrom);
  bgGrad.addColorStop(1, palette.bgTo);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  if (design.customBgDataUrl) {
    const customImg = await loadImageSafe(design.customBgDataUrl);
    if (customImg) {
      const scale = Math.max(width / customImg.width, height / customImg.height);
      const dw = customImg.width * scale;
      const dh = customImg.height * scale;
      ctx.drawImage(customImg, (width - dw) / 2, (height - dh) / 2, dw, dh);
      const scrimAlpha =
        typeof design.bgOpacity === 'number'
          ? Math.max(0.15, Math.min(0.92, design.bgOpacity))
          : 0.72;
      ctx.fillStyle = palette.isLight
        ? `rgba(255,255,255,${scrimAlpha})`
        : `rgba(9,13,26,${scrimAlpha})`;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    // Subtle decorative ambient circles
    ctx.save();
    ctx.globalAlpha = palette.isLight ? 0.08 : 0.14;
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(width - 90, 120, 220, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(110, height - 160, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawDecorativeOverlay(ctx, design.graphicOverlay, width, height, palette);

  // 2. Outer & Inner Frame Borders
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 28, width - 56, height - 56);

  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = palette.textPrimary;
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 42, width - 84, height - 84);
  ctx.restore();

  // Optional Header Logo Placement
  let topYOffset = 102;
  const logoPos = design.logoPosition || 'footer-left';
  const logoScale = Math.max(0.65, Math.min(1.45, Number(design.logoScale || 1)));
  if (design.showLogo && design.logoDataUrl && logoPos !== 'footer-left') {
    const logoImg = await loadImageSafe(design.logoDataUrl);
    if (logoImg) {
      const box = Math.round(92 * logoScale);
      const lx = logoPos === 'top-center' ? (width - box) / 2 : 68;
      const ly = 64;
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(lx, ly, box, box, 16);
      ctx.fill();
      ctx.clip();
      const s = Math.min((box - 14) / logoImg.width, (box - 14) / logoImg.height);
      ctx.drawImage(
        logoImg,
        lx + (box - logoImg.width * s) / 2,
        ly + (box - logoImg.height * s) / 2,
        logoImg.width * s,
        logoImg.height * s
      );
      ctx.restore();
      if (logoPos === 'top-center') {
        topYOffset = 64 + box + 48;
      }
    }
  }

  // 3. Top Badge
  drawBadge(ctx, design.badgeText, width / 2, topYOffset, design.badgeShape, palette);

  // 4. Headline
  const fontFam = getFontFamily(design.fontStyle);
  ctx.fillStyle = palette.textPrimary;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `800 ${design.aspectRatio === '1080x1920' ? 60 : 54}px ${fontFam}`;
  const headlineLines = wrapLines(ctx, design.headline, width - 160, 3);
  let yCursor = topYOffset + 64;
  for (const line of headlineLines) {
    ctx.fillText(line, width / 2, yCursor);
    yCursor += 64;
  }

  // 5. Sub-headline
  yCursor += 10;
  ctx.fillStyle = palette.textMuted;
  ctx.font = '500 26px Inter, "Segoe UI", sans-serif';
  const subLines = wrapLines(ctx, design.subHeadline, width - 190, 3);
  for (const line of subLines) {
    ctx.fillText(line, width / 2, yCursor);
    yCursor += 36;
  }

  // 6. Dynamic Formula Offer Strip (if active)
  const offerText = (design.offerBannerText || buildOfferFormulaSummary(design)).trim();
  if (offerText) {
    yCursor += 18;
    const stripW = Math.min(width - 140, 860);
    const stripX = (width - stripW) / 2;
    ctx.fillStyle = palette.cardBg;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(stripX, yCursor, stripW, 64, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.accent;
    ctx.font = '800 26px Inter, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const clippedOffer = offerText.length > 52 ? `${offerText.slice(0, 49)}...` : offerText;
    ctx.fillText(clippedOffer, width / 2, yCursor + 32);
    yCursor += 82;
  }

  // 7. Featured Catalog Items Cards (1-4 live items from kb_items)
  const items = (design.featuredItems || []).slice(0, 4);
  if (items.length > 0) {
    yCursor += 12;
    const cols = items.length === 1 ? 1 : 2;
    const cardGap = 20;
    const gridW = width - 140;
    const cardW = cols === 1 ? gridW * 0.78 : (gridW - cardGap) / 2;
    const cardH = items.length <= 2 ? 156 : 132;
    const startX = (width - (cols === 1 ? cardW : gridW)) / 2;

    items.forEach((item, idx) => {
      const col = cols === 1 ? 0 : idx % 2;
      const row = cols === 1 ? idx : Math.floor(idx / 2);
      const cx = startX + col * (cardW + cardGap);
      const cy = yCursor + row * (cardH + cardGap);

      ctx.fillStyle = palette.isLight ? 'rgba(255,255,255,0.88)' : 'rgba(15,23,42,0.78)';
      ctx.strokeStyle = palette.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(cx, cy, cardW, cardH, 18);
      ctx.fill();
      ctx.stroke();

      // Item Name
      ctx.fillStyle = palette.textPrimary;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '700 24px Inter, "Segoe UI", sans-serif';
      const itemLabel =
        item.item_name.length > (cols === 1 ? 36 : 23)
          ? `${item.item_name.slice(0, cols === 1 ? 33 : 20)}...`
          : item.item_name;
      ctx.fillText(itemLabel, cx + 22, cy + 20);

      // Compute discounted offer price if applicable
      const baseMrp = Number(item.mrp) > 0 ? Number(item.mrp) : Number(item.sale_price || 0);
      let offerPrice = Number(item.sale_price || baseMrp || 0);
      if (design.formulaType === 'PERCENT_OFF' && design.percentOff > 0) {
        const ref = baseMrp > 0 ? baseMrp : offerPrice;
        offerPrice = Math.max(0, Math.round(ref * (1 - design.percentOff / 100) * 100) / 100);
      } else if (design.formulaType === 'FLAT_OFF' && design.flatDiscountAmount > 0 && items.length === 1) {
        offerPrice = Math.max(0, offerPrice - design.flatDiscountAmount);
      }

      const pctSaved =
        baseMrp > offerPrice && baseMrp > 0
          ? Math.round(((baseMrp - offerPrice) / baseMrp) * 100)
          : 0;

      // Price Line
      ctx.fillStyle = palette.accent;
      ctx.font = '800 34px Inter, "Segoe UI", sans-serif';
      const priceStr = `${getActiveCurrencySymbol()}${offerPrice.toLocaleString(getBaseCurrencyMeta().locale)}`;
      ctx.fillText(priceStr, cx + 22, cy + (items.length <= 2 ? 68 : 56));
      const priceW = ctx.measureText(priceStr).width;

      if (baseMrp > offerPrice) {
        ctx.fillStyle = palette.textMuted;
        ctx.font = '500 22px Inter, "Segoe UI", sans-serif';
        const mrpStr = `${getActiveCurrencySymbol()}${baseMrp.toLocaleString(getBaseCurrencyMeta().locale)}`;
        const mrpX = cx + 32 + priceW;
        const mrpY = cy + (items.length <= 2 ? 78 : 66);
        ctx.fillText(mrpStr, mrpX, mrpY);
        const mw = ctx.measureText(mrpStr).width;
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(mrpX - 2, mrpY + 13);
        ctx.lineTo(mrpX + mw + 2, mrpY + 13);
        ctx.stroke();
      }

      if (pctSaved > 0 || design.formulaType === 'B1G1' || design.formulaType === 'B2G1') {
        const pillText =
          design.formulaType === 'B1G1'
            ? 'B1G1 FREE'
            : design.formulaType === 'B2G1'
              ? 'B2G1 FREE'
              : `SAVE ${pctSaved}%`;
        ctx.font = '800 18px Inter, "Segoe UI", sans-serif';
        const pw = ctx.measureText(pillText).width + 24;
        const px = cx + cardW - pw - 18;
        const py = cy + cardH - 44;
        ctx.fillStyle = palette.accent;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, 30, 15);
        ctx.fill();
        ctx.fillStyle = palette.accentText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pillText, px + pw / 2, py + 15);
      }

      // Unit tag
      if (item.unit_short_name) {
        ctx.fillStyle = palette.textMuted;
        ctx.font = '600 18px Inter, "Segoe UI", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`Per ${item.unit_short_name}`, cx + 22, cy + cardH - 16);
      }
    });

    const rowsUsed = cols === 1 ? items.length : Math.ceil(items.length / 2);
    yCursor += rowsUsed * (cardH + cardGap);

    if (design.formulaType === 'BUY_A_GET_B' && design.giftItem) {
      ctx.fillStyle = palette.accent;
      ctx.font = '800 22px Inter, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `+ FREE GIFT: ${design.giftItem.item_name} (Worth ${getActiveCurrencySymbol()}${Number(
          design.giftItem.mrp || design.giftItem.sale_price || 0
        ).toLocaleString(getBaseCurrencyMeta().locale)})`,
        width / 2,
        yCursor
      );
      yCursor += 38;
    }
  }

  // 8. Coupon Code & CTA Pill above Footer
  const footerHeight = 228;
  const footerTop = height - 42 - footerHeight;
  const ctaAreaY = Math.min(footerTop - 96, Math.max(yCursor + 12, footerTop - 108));

  const coupon = (design.couponCode || '').trim();
  const validity = (design.validityText || '').trim();
  if (coupon || validity) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const metaText = [
      coupon ? `COUPON CODE: ${coupon.toUpperCase()}` : '',
      validity ? `VALID: ${validity}` : '',
    ]
      .filter(Boolean)
      .join('   •   ');
    ctx.fillStyle = palette.accent;
    ctx.font = '700 21px Inter, "Segoe UI", sans-serif';
    ctx.fillText(metaText, width / 2, ctaAreaY - 26);
  }

  if (design.ctaText) {
    ctx.font = '800 23px Inter, "Segoe UI", sans-serif';
    const ctaW = Math.min(width - 160, Math.max(400, ctx.measureText(design.ctaText).width + 72));
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.roundRect((width - ctaW) / 2, ctaAreaY, ctaW, 56, 28);
    ctx.fill();
    ctx.fillStyle = palette.accentText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(design.ctaText, width / 2, ctaAreaY + 29);
  }

  // 9. Auto-Branded Business Footer (Synced with kb_firms + optional UPI QR)
  ctx.fillStyle = palette.isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(0, 0, 0, 0.35)';
  ctx.fillRect(42, footerTop, width - 84, footerHeight);

  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(42, footerTop);
  ctx.lineTo(width - 42, footerTop);
  ctx.stroke();

  let leftX = 76;

  // Company Logo in footer if positioned footer-left
  if (design.showLogo && design.logoDataUrl && logoPos === 'footer-left') {
    const logoImg = await loadImageSafe(design.logoDataUrl);
    if (logoImg) {
      const box = Math.round(128 * logoScale);
      const ly = footerTop + (footerHeight - box) / 2;
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(leftX, ly, box, box, 18);
      ctx.fill();
      ctx.clip();
      const s = Math.min((box - 16) / logoImg.width, (box - 16) / logoImg.height);
      ctx.drawImage(
        logoImg,
        leftX + (box - logoImg.width * s) / 2,
        ly + (box - logoImg.height * s) / 2,
        logoImg.width * s,
        logoImg.height * s
      );
      ctx.restore();
      leftX += box + 24;
    }
  }

  // Business Details Block
  const hasUpiQr = Boolean(design.showUpiQr && design.upiIdOverride);
  const hasStoreQr = Boolean(design.showStoreQr && design.storeUrlOverride);
  const qrCount = (hasUpiQr ? 1 : 0) + (hasStoreQr ? 1 : 0);
  const upiReserve = qrCount * 168 + 20;
  const maxFooterTextW = width - 42 - upiReserve - leftX - 20;
  let fy = footerTop + 34;

  if (design.showBusinessName && design.businessNameOverride) {
    ctx.fillStyle = palette.accent;
    ctx.font = '800 34px Inter, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const bName =
      design.businessNameOverride.length > 32
        ? `${design.businessNameOverride.slice(0, 29)}...`
        : design.businessNameOverride;
    ctx.fillText(bName, leftX, fy);
    fy += 46;
  }

  if (design.showPhone && design.phoneOverride) {
    ctx.fillStyle = palette.textPrimary;
    ctx.font = '700 24px Inter, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`WhatsApp / Call: ${design.phoneOverride}`, leftX, fy);
    fy += 36;
  }

  if (design.showAddress && design.addressOverride) {
    ctx.fillStyle = palette.textMuted;
    ctx.font = '500 20px Inter, "Segoe UI", sans-serif';
    const addrLines = wrapLines(ctx, design.addressOverride, Math.max(240, maxFooterTextW), 2);
    for (const al of addrLines) {
      ctx.fillText(al, leftX, fy);
      fy += 28;
    }
  }

  if (design.showGstin && design.gstinOverride) {
    ctx.fillStyle = palette.textMuted;
    ctx.font = '700 18px monospace';
    ctx.fillText(`GSTIN: ${design.gstinOverride}`, leftX, fy + 2);
  }

  // Optional QR Codes in Footer Right (UPI QR &/or Online Store QR)
  const drawFooterQr = async (
    payloadUrl: string,
    label: string,
    slotIndexFromRight: number
  ) => {
    try {
      const qrUrl = await QRCode.toDataURL(payloadUrl, {
        width: 130,
        margin: 1,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      const qrImg = await loadImageSafe(qrUrl);
      if (qrImg) {
        const qx = width - 42 - 156 - slotIndexFromRight * 162;
        const qy = footerTop + 26;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.roundRect(qx - 8, qy - 8, 138, 138, 12);
        ctx.fill();
        ctx.drawImage(qrImg, qx, qy, 122, 122);

        ctx.fillStyle = palette.accent;
        ctx.font = '700 15px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(label, qx + 61, qy + 138);
      }
    } catch {
      // Ignore invalid QR encoding
    }
  };

  let slotIdx = 0;
  if (hasUpiQr && design.upiIdOverride) {
    const upiUri = `upi://pay?pa=${encodeURIComponent(design.upiIdOverride)}&pn=${encodeURIComponent(
      design.businessNameOverride || 'Merchant'
    )}&cu=INR`;
    await drawFooterQr(upiUri, 'SCAN TO PAY UPI', slotIdx++);
  }
  if (hasStoreQr && design.storeUrlOverride) {
    await drawFooterQr(design.storeUrlOverride, 'VISIT STORE', slotIdx++);
  }
}

export async function renderPosterToPngBase64(design: PosterDesignState): Promise<string> {
  const offscreen = document.createElement('canvas');
  await renderPosterToCanvas(offscreen, design);
  return offscreen.toDataURL('image/png');
}

interface PosterStudioCanvasProps {
  design: PosterDesignState;
  canvasRef?: React.MutableRefObject<HTMLCanvasElement | null>;
}

export const PosterStudioCanvas: React.FC<PosterStudioCanvasProps> = ({
  design,
  canvasRef,
}) => {
  const activeCurrencySymbol = useActiveCurrencySymbol();
  const localRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = canvasRef || localRef;

  useEffect(() => {
    const canvas = activeRef.current;
    if (!canvas) return;
    let cancelled = false;
    void renderPosterToCanvas(canvas, design).then(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [design, activeRef, activeCurrencySymbol]);

  return (
    <div className="w-full flex items-center justify-center bg-slate-950/5 rounded-xl p-3 border border-border">
      <canvas
        ref={activeRef}
        className="max-w-full h-auto max-h-[540px] rounded-lg shadow-xl border border-slate-300/60"
      />
    </div>
  );
};
