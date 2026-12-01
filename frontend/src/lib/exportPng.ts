/**
 * Exports the StripView SVG to a 2x resolution PNG with title, package, as-on date, and legend.
 */
export async function exportStripAsPng(
  svgEl: SVGSVGElement,
  opts: { packageCode: string; packageName: string; asOnDate?: string },
): Promise<void> {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  const computed = getComputedStyle(document.documentElement);

  const resolveVar = (val: string): string => {
    const match = /^var\((--[^)]+)\)$/.exec(val.trim());
    if (!match) return val;
    return computed.getPropertyValue(match[1]).trim() || '#64748b';
  };

  // Resolve CSS variables on SVG elements so standalone serialization renders cleanly
  const allEls = clone.querySelectorAll('*');
  allEls.forEach((el) => {
    for (const attr of ['fill', 'stroke']) {
      const v = el.getAttribute(attr);
      if (v && v.startsWith('var(')) {
        el.setAttribute(attr, resolveVar(v));
      }
    }
  });

  const vb = svgEl.viewBox.baseVal;
  const svgW = vb?.width || 1012;
  const svgH = vb?.height || 224;
  clone.setAttribute('width', String(svgW));
  clone.setAttribute('height', String(svgH));

  const xml = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });

    const scale = 2;
    const padX = 28;
    const headerH = 56;
    const footerH = 44;
    const totalW = svgW + padX * 2;
    const totalH = headerH + svgH + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = totalW * scale;
    canvas.height = totalH * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);

    // Background
    ctx.fillStyle = computed.getPropertyValue('--bg-elevated').trim() || '#ffffff';
    ctx.fillRect(0, 0, totalW, totalH);

    // Title block
    ctx.fillStyle = computed.getPropertyValue('--text-primary').trim() || '#1a1916';
    ctx.font = '600 16px "IBM Plex Sans", sans-serif';
    ctx.fillText(
      `Pavement Layer Strip View — ${opts.packageCode} (${opts.packageName})`,
      padX,
      26,
    );

    ctx.fillStyle = computed.getPropertyValue('--text-secondary').trim() || '#525048';
    ctx.font = '400 12px "IBM Plex Mono", monospace';
    ctx.fillText(
      opts.asOnDate ? `As on: ${opts.asOnDate}` : `Generated: ${new Date().toISOString().slice(0, 10)}`,
      padX,
      44,
    );

    // Strip SVG image
    ctx.drawImage(img, padX, headerH, svgW, svgH);

    // Legend footer
    const legendItems = [
      { label: 'Approved', color: resolveVar('var(--status-approved-fill)') },
      { label: 'Under Inspection', color: resolveVar('var(--status-inspection-fill)') },
      { label: 'Returned / Rejected', color: resolveVar('var(--status-rejected-fill)') },
      { label: 'Not Started', color: resolveVar('var(--status-notstarted-fill)') },
    ];
    let lx = padX;
    const ly = headerH + svgH + 16;
    ctx.font = '500 12px "IBM Plex Sans", sans-serif';
    for (const item of legendItems) {
      ctx.fillStyle = item.color;
      ctx.fillRect(lx, ly, 12, 12);
      ctx.fillStyle = computed.getPropertyValue('--text-secondary').trim() || '#525048';
      ctx.fillText(item.label, lx + 18, ly + 10);
      lx += ctx.measureText(item.label).width + 40;
    }

    const pngUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = `${opts.packageCode}-strip-${opts.asOnDate || 'live'}.png`;
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}

