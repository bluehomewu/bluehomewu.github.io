(() => {
  const sky = document.querySelector('#tag-observatory');
  if (!sky) return;

  const field = sky.querySelector('[data-tag-field]');
  const svg = field.querySelector('svg');
  const input = sky.querySelector('#tag-map-search');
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
    svg.replaceChildren();

    const origin = hovered || focused;
    if (!origin || origin.parentElement.hidden) return;

    origin.classList.add('is-origin');
    highlighted.push(origin);
    const related = JSON.parse(origin.dataset.tagNeighbors)
      .map((name) => starsByName.get(name))
      .filter((star) => star && star !== origin && !star.parentElement.hidden)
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
      svg.append(line);
      star.classList.add('is-connected');
      highlighted.push(star);
    }
  }

  function queueDraw() {
    cancelAnimationFrame(redraw);
    redraw = requestAnimationFrame(drawConnections);
  }

  function filterStars() {
    const query = normalize(input.value);
    let matches = 0;
    for (const star of stars) {
      const visible = normalize(star.dataset.tagStar).includes(query);
      star.parentElement.hidden = !visible;
      if (visible) matches++;
    }
    count.textContent = `${matches} / ${stars.length} 個標籤`;
    empty.hidden = matches !== 0;
    queueDraw();
  }

  field.addEventListener('pointerover', (event) => {
    hovered = event.target.closest('[data-tag-star]');
    queueDraw();
  });
  field.addEventListener('pointerleave', () => {
    hovered = null;
    queueDraw();
  });
  field.addEventListener('focusin', (event) => {
    focused = event.target.closest('[data-tag-star]');
    queueDraw();
  });
  field.addEventListener('focusout', (event) => {
    focused = event.relatedTarget?.closest('[data-tag-star]');
    queueDraw();
  });
  window.addEventListener('resize', queueDraw);
  input.addEventListener('input', filterStars);

  sky.querySelector('[data-tag-controls]').hidden = false;
  filterStars();
})();
