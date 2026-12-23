/**
 * html2canvas `onclone` hook that makes canvas shapes exportable.
 *
 * html2canvas turns each <svg> into a standalone image with its inline styles attached, so the
 * canvas position is applied a second time inside that image and pushes the drawing out of view.
 * Anything drawn outside the svg box (frame titles, routed arrows) is cropped as well.
 *
 * Moves positioning onto wrapper divs and sizes each svg to what it actually draws.
 * Only the cloned document is modified, never the live board.
 */
export function prepareSvgsForExport(doc: Document) {
  const PAD = 12; // getBBox ignores stroke width

  doc.querySelectorAll<SVGSVGElement>('#canvasWorld > svg').forEach((svg) => {
    // Standalone svg images cannot use the page's web fonts, so frame titles become HTML text
    const title = svg.querySelector<SVGTextElement>('[data-frame-title]');
    let titleEl: HTMLDivElement | null = null;
    if (title) {
      const t = title.getBBox();
      const { fontFamily, fontSize, fontWeight, fill } = doc.defaultView!.getComputedStyle(title);
      titleEl = doc.createElement('div');
      titleEl.textContent = title.textContent;
      Object.assign(titleEl.style, {
        position: 'absolute', left: `${t.x}px`, top: `${t.y}px`, lineHeight: `${t.height}px`,
        whiteSpace: 'nowrap', color: fill, fontFamily, fontSize, fontWeight,
      });
      title.remove();
    }

    const box = svg.getBBox();
    if (!box.width && !box.height) return;
    const x = box.x - PAD, y = box.y - PAD;
    const w = box.width + PAD * 2, h = box.height + PAD * 2;
    const { left, top, width, height, transform, transformOrigin, opacity, zIndex } = svg.style;

    // Same box as the original svg, so rotation keeps its centre
    const outer = doc.createElement('div');
    Object.assign(outer.style, { position: 'absolute', left, top, width, height, transform, transformOrigin, opacity, zIndex });
    const inner = doc.createElement('div');
    Object.assign(inner.style, { position: 'absolute', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });

    svg.replaceWith(outer);
    outer.appendChild(inner);
    inner.appendChild(svg);
    if (titleEl) outer.appendChild(titleEl);

    svg.removeAttribute('class');
    svg.style.cssText = `display: block; position: static; width: ${w}px; height: ${h}px;`;
    svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
  });
}
