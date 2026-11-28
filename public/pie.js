// Gráfico de pizza em SVG, animado via stroke-dasharray.
// Uso: const pie = createPie(container, { colors, textColors }); pie.update(snapshot)
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const R = 25;                       // raio do traço; stroke-width = 2R => pizza cheia
  const C = 2 * Math.PI * R;

  function el(name, attrs) {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  window.createPie = function (container, opts) {
    const colors = opts.colors;
    const textColors = opts.textColors || [];
    const svg = el('svg', { viewBox: '0 0 100 100', role: 'img', class: 'pie-svg' });
    const empty = el('circle', { cx: 50, cy: 50, r: 49, class: 'pie-empty' });
    const slices = el('g', { transform: 'rotate(-90 50 50)' });
    const labels = el('g', {});
    svg.append(empty, slices, labels);
    container.appendChild(svg);

    const sliceEls = [];
    const labelEls = [];

    return {
      update(snap) {
        const total = snap.total || 0;
        svg.setAttribute('aria-label', snap.options.map((o) => `${o.label}: ${pct(o.count, total)}%`).join(', '));
        empty.style.opacity = total ? 0 : 1;
        let acc = 0;
        snap.options.forEach((o, i) => {
          if (!sliceEls[i]) {
            sliceEls[i] = el('circle', {
              cx: 50, cy: 50, r: R, fill: 'none', 'stroke-width': R * 2,
              stroke: colors[i % colors.length], class: 'pie-slice',
              'stroke-dasharray': `0 ${C}`, 'stroke-dashoffset': 0,
            });
            slices.appendChild(sliceEls[i]);
            labelEls[i] = el('text', { class: 'pie-label', 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: textColors[i] || '#000212' });
            labels.appendChild(labelEls[i]);
          }
          const frac = total ? o.count / total : 0;
          const len = frac * C;
          sliceEls[i].setAttribute('stroke-dasharray', `${len} ${C}`);
          sliceEls[i].setAttribute('stroke-dashoffset', -acc);

          const mid = ((acc + len / 2) / C) * 2 * Math.PI - Math.PI / 2;
          const lr = frac > 0.999 ? 0 : 31;
          const t = labelEls[i];
          t.setAttribute('x', (50 + lr * Math.cos(mid)).toFixed(2));
          t.setAttribute('y', (50 + lr * Math.sin(mid)).toFixed(2));
          t.textContent = `${pct(o.count, total)}%`;
          t.style.opacity = frac >= 0.05 ? 1 : 0;
          acc += len;
        });
      },
    };
  };

  function pct(n, total) {
    return total ? Math.round((n / total) * 100) : 0;
  }
  window.pct = pct;
})();
