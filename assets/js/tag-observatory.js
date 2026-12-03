(() => {
  const sky = document.querySelector('#tag-observatory');
  if (!sky) return;

  const field = sky.querySelector('#tag-map-field');
  const svg = field.querySelector('svg');
  const links = svg.querySelector('.tag-map-links');
  const dust = svg.querySelector('.tag-map-dust');
  const sparks = svg.querySelector('.tag-map-sparks');
  const constellations = svg.querySelector('.tag-map-constellations');
  const input = sky.querySelector('#tag-map-search');
  const hint = sky.querySelector('#tag-map-hint');
  const toggle = sky.querySelector('.tag-map-toggle');
  const count = sky.querySelector('[data-tag-count]');
  const empty = sky.querySelector('[data-tag-empty]');
  const stars = [...sky.querySelectorAll('[data-tag-star]')];
  const starsByName = new Map(stars.map((star) => [star.dataset.tagStar, star]));
  const normalize = (value) => value.normalize('NFKC').trim().toLocaleLowerCase();
  let hovered = null;
  let focused = null;
  let highlighted = [];
  let redraw = 0;

  function drawConnections() {
    highlighted.forEach((star) => star.classList.remove('is-connected', 'is-origin'));
    highlighted = [];
    links.replaceChildren();

    const visible = (star) => star && !star.parentElement.hidden &&
      !star.parentElement.classList.contains('is-obscured');
    const origin = hovered || focused;
    if (!visible(origin)) return;

    origin.classList.add('is-origin');
    highlighted.push(origin);
    const related = JSON.parse(origin.dataset.tagNeighbors)
      .map((name) => starsByName.get(name))
      .filter((star) => visible(star) && star !== origin)
      .sort((a, b) => Number(b.dataset.tagSize) - Number(a.dataset.tagSize))
      .slice(0, 5);
    const bounds = field.getBoundingClientRect();

    function center(star) {
      const dot = star.querySelector('.tag-star-light').getBoundingClientRect();
      return [dot.left - bounds.left + dot.width / 2, dot.top - bounds.top + dot.height / 2];
    }

    svg.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`);
    const [x1, y1] = center(origin);
    for (const star of related) {
      const [x2, y2] = center(star);
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', x1);
      line.setAttribute('y1', y1);
      line.setAttribute('x2', x2);
      line.setAttribute('y2', y2);
      links.append(line);
      star.classList.add('is-connected');
      highlighted.push(star);
    }
  }

  function queueConnections() {
    cancelAnimationFrame(redraw);
    redraw = requestAnimationFrame(drawConnections);
  }

  // Space directions evenly, starting the view on the most-used tag.
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const featured = stars.reduce((best, star, i) =>
    Number(star.dataset.tagSize) > Number(stars[best].dataset.tagSize) ? i : best, 0);
  const pins = stars.map((star, i) => {
    const index = (i - featured + stars.length) % stars.length;
    const z = 1 - 2 * index / stars.length;
    const ring = Math.sqrt(1 - z * z);
    const angle = index * goldenAngle;
    return {
      cell: star.parentElement, name: star.dataset.tagStar,
      neighbors: new Set(JSON.parse(star.dataset.tagNeighbors)),
      direction: [ring * Math.cos(angle), ring * Math.sin(angle), z]
    };
  });

  const distantStars = Array.from({ length: 780 }, () => {
    const z = Math.random() * 2 - 1;
    const ring = Math.sqrt(1 - z * z);
    const angle = Math.random() * Math.PI * 2;
    return [ring * Math.cos(angle), ring * Math.sin(angle), z];
  });

  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let listMode = false;
  let exploring = false;
  let frame = 0;
  let drag = null;
  let suppressClick = false;
  let dotOffset = 0;

  // Keep the same direction in the sky under the pointer throughout a drag.
  function turn(from, to) {
    const axis = cross(from, to);
    const divisor = 1 + dot(from, to);
    if (divisor < 0.00001) return;
    basis = basis.map((vector) => {
      const first = cross(axis, vector);
      const second = cross(axis, first);
      return vector.map((value, i) => value + first[i] + second[i] / divisor);
    });
    queueSky();
  }

  // Stereographic projection looks out at the sky and has no horizon or poles.
  function viewScale(width, height) {
    return Math.max(width, height) * 0.49;
  }

  function viewDirection(x, y) {
    const squared = x * x + y * y;
    return [2 * x / (1 + squared), 2 * y / (1 + squared), (1 - squared) / (1 + squared)];
  }

  function pointerVector(event) {
    const box = field.getBoundingClientRect();
    const scale = viewScale(box.width, box.height);
    return viewDirection((event.clientX - box.left - box.width / 2) / scale,
      (event.clientY - box.top - box.height / 2) / scale);
  }

  function drawSky() {
    frame = 0;
    if (!exploring) return;
    const width = field.clientWidth;
    const height = field.clientHeight;
    if (!width || !height) return;
    const scale = viewScale(width, height);
    const axes = [0, 1, 2].map((i) => basis.map((vector) => vector[i]));
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    function project(direction) {
      const z = dot(axes[2], direction);
      if (1 + z < 0.001) return null;
      const x = width / 2 + dot(axes[0], direction) * scale / (1 + z);
      const y = height / 2 + dot(axes[1], direction) * scale / (1 + z);
      if (x < 0 || x > width || y < 0 || y > height) return null;
      return { x, y, z };
    }

    const specks = [];
    const glints = [];
    distantStars.forEach((direction, i) => {
      const point = project(direction);
      if (!point) return;
      const move = `M${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
      if (i % 19 === 0) glints.push(move + 'm-2 0h4m-2 -2v4');
      else specks.push(move + 'h0.01');
    });

    // Preserve an actual link for each label. Only its position in the sky changes.
    const candidates = [];
    for (const pin of pins) {
      const point = project(pin.direction);
      if (point) candidates.push({ pin, ...point });
      else pin.cell.classList.add('is-obscured');
    }
    const placed = [];
    for (const candidate of candidates.sort((a, b) => b.z - a.z)) {
      const { pin, x, y } = candidate;
      const left = x - pin.width / 2;
      const right = left + pin.width;
      const top = y - dotOffset;
      const bottom = top + pin.height;
      const margin = Math.min(left, width - right, top, height - bottom);
      const fits = margin > 0 && !placed.some((box) => left < box.right + 5 && right > box.left - 5 &&
        top < box.bottom + 5 && bottom > box.top - 5);
      pin.cell.classList.toggle('is-obscured', !fits);
      if (fits) {
        placed.push({ pin, x, y, left, right, top, bottom });
        pin.cell.style.left = `${x}px`;
        pin.cell.style.top = `${y}px`;
        pin.cell.style.setProperty('--star-opacity', Math.min(1, margin / 18));
      } else {
        specks.push(`M${x.toFixed(1)} ${y.toFixed(1)}h0.01`);
      }
    }
    dust.setAttribute('d', specks.join(''));
    sparks.setAttribute('d', glints.join(''));

    // Connect nearby tags only when they share an article.
    const paths = [];
    placed.forEach(({ pin, x, y }, i) => {
      let nearest;
      let limit = Math.min(width * 0.48, 210);
      for (const other of placed.slice(0, i)) {
        if (!pin.neighbors.has(other.pin.name)) continue;
        const distance = Math.hypot(x - other.x, y - other.y);
        if (distance < limit) {
          nearest = other;
          limit = distance;
        }
      }
      if (nearest) paths.push(`M${x} ${y}L${nearest.x} ${nearest.y}`);
    });
    constellations.setAttribute('d', paths.join(''));
    drawConnections();
  }

  function queueSky() {
    if (exploring && !frame) frame = requestAnimationFrame(drawSky);
  }

  function measure() {
    if (exploring) {
      dotOffset = field.querySelector('.tag-star-light').offsetTop;
      for (const pin of pins) {
        pin.width = pin.cell.offsetWidth;
        pin.height = pin.cell.offsetHeight;
      }
      queueSky();
    } else {
      queueConnections();
    }
  }

  function updateView() {
    const query = normalize(input.value);
    suppressClick = false;
    exploring = !listMode && !query && pins.length > 0;
    field.classList.toggle('is-exploring', exploring);
    if (exploring) field.tabIndex = 0;
    else field.removeAttribute('tabindex');
    toggle.disabled = !!query;
    toggle.setAttribute('aria-pressed', String(!exploring));
    hint.textContent = exploring ? '拖曳或使用方向鍵探索星空，點選標籤閱讀文章。' : '點選標籤，閱讀相關文章。';
    hovered = focused = null;
    let matches = 0;
    for (const star of stars) {
      const visible = normalize(star.dataset.tagStar).includes(query);
      star.parentElement.hidden = !visible;
      star.parentElement.classList.remove('is-obscured');
      if (visible) matches++;
    }
    count.textContent = query ? `${matches} / ${stars.length} 個標籤` : `${stars.length} 個標籤`;
    empty.hidden = matches !== 0;
    measure();
  }

  field.addEventListener('pointerdown', (event) => {
    if (!exploring || !event.isPrimary || event.button !== 0) return;
    suppressClick = false;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: pointerVector(event) };
    event.target.setPointerCapture(event.pointerId);
  });
  field.addEventListener('dragstart', (event) => {
    if (exploring) event.preventDefault();
  });
  field.addEventListener('pointermove', (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!suppressClick) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      suppressClick = true;
      hovered = focused = null;
      field.setPointerCapture(event.pointerId);
      field.focus({ preventScroll: true });
      field.classList.add('is-dragging');
    }
    const to = pointerVector(event);
    turn(drag.from, to);
    drag.from = to;
  });
  // Keep a single-finger drag from consuming the next tap as a scroll stop.
  field.addEventListener('touchmove', (event) => {
    if (drag && suppressClick && event.touches.length === 1 && event.cancelable) {
      event.preventDefault();
    }
  }, { passive: false });

  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    field.classList.remove('is-dragging');
  }
  field.addEventListener('pointerup', endDrag);
  field.addEventListener('pointercancel', endDrag);
  field.addEventListener('lostpointercapture', (event) => {
    if (event.target === field) endDrag(event);
  });
  field.addEventListener('click', (event) => {
    if (suppressClick && event.detail > 0) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);
  const directions = { ArrowLeft: [-0.22, 0], ArrowRight: [0.22, 0], ArrowUp: [0, -0.22], ArrowDown: [0, 0.22] };
  field.addEventListener('keydown', (event) => {
    if (!exploring || !Object.hasOwn(directions, event.key)) return;
    event.preventDefault();
    field.focus({ preventScroll: true });
    hovered = null;
    turn([0, 0, 1], viewDirection(...directions[event.key]));
  });
  field.addEventListener('pointerover', (event) => {
    if (drag || event.pointerType === 'touch') return;
    hovered = event.target.closest('[data-tag-star]');
    queueConnections();
  });
  field.addEventListener('pointerleave', () => {
    hovered = null;
    queueConnections();
  });
  field.addEventListener('focusin', (event) => {
    focused = event.target.closest('[data-tag-star]');
    queueConnections();
  });
  field.addEventListener('focusout', (event) => {
    focused = event.relatedTarget?.closest('[data-tag-star]');
    queueConnections();
  });

  new ResizeObserver(measure).observe(field);
  document.fonts.ready.then(measure);
  toggle.addEventListener('click', () => {
    listMode = !listMode;
    updateView();
  });
  input.addEventListener('input', updateView);
  sky.querySelector('[data-tag-controls]').hidden = false;
  updateView();
})();
