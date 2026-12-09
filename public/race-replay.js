const colors = ['#d3ff8f', '#7ab2f6', '#ffad86', '#b995ed', '#86ddd4', '#ffe092', '#f094b9', '#a8bdd5', '#f6f7ed'];
const playheads = new WeakMap();

function trackMap(track, width, height) {
  const xs = track.map(row => row[1]);
  const zs = track.map(row => row[2]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = Math.min((width - 100) / Math.max(50, x1 - x0), (height - 110) / Math.max(50, z1 - z0));
  const points = track.map(([meters, x, z]) => [meters, width / 2 + (x - (x0 + x1) / 2) * scale,
    height / 2 + (z - (z0 + z1) / 2) * scale]);
  const length = points.at(-1)[0];
  return {
    points, length,
    position(meters, lane = 0) {
      const distance = Math.min(length, Math.max(0, meters));
      const next = Math.max(1, points.findIndex(row => row[0] >= distance));
      const [m, x, y] = points[next - 1];
      const [m1, x1, y1] = points[next];
      const fraction = (distance - m) / (m1 - m);
      const size = Math.hypot(x1 - x, y1 - y) || 1;
      const lateral = lane * 14;
      return [x + (x1 - x) * fraction + (y1 - y) / size * lateral,
        y + (y1 - y) * fraction - (x1 - x) / size * lateral];
    },
  };
}

export function mountReplay(replay, t, n, portraits = [], artKeys = [], publicArt = false) {
  const canvas = document.querySelector('#race-canvas');
  if (!canvas || !replay.frames.length || replay.track.length < 2) return;
  const ui = id => document.querySelector('#' + id);
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const map = trackMap(replay.track, width, height);
  const start = map.position(0);
  const finish = map.position(map.length);
  const frames = replay.frames;
  const end = frames.at(-1)[0];
  const finishTimes = new Map(replay.results.map(row => [row.index, row.seconds]));
  const slider = ui('race-timeline');
  slider.max = String(end);
  const saved = playheads.get(replay);
  const watch = ui('race-watch');
  watch.value = String(saved?.runner ?? 0);
  const scope = ui('race-event-filter');
  scope.value = String(saved?.scope ?? 0);
  const timeline = ui('race-skill-timeline');
  const timelineContext = timeline.getContext('2d');
  const portraitBox = ui('race-portrait');
  const portraitUrl = card => portraits.includes(card) ? '/api/portrait/' + card :
    Number.isSafeInteger(card) && card > 0 && (publicArt || artKeys.includes('trainee-' + card)) ? '/api/game-art/trainee-' + card : null;
  const skillIcon = event => {
    if (!Number.isSafeInteger(event.icon) || event.icon <= 0 || (!publicArt && !artKeys.includes('skill-' + event.icon))) return null;
    const icon = new Image(20, 20);
    icon.alt = '';
    icon.dataset.art = '';
    icon.src = '/api/game-art/skill-' + event.icon;
    return icon;
  };
  const avatars = (replay.portraits ?? []).map(card => {
    const url = portraitUrl(card);
    if (!url) return null;
    const image = new Image();
    image.src = url;
    return image;
  });
  function showPortrait() {
    const url = portraitUrl(replay.portraits?.[Number(watch.value)]);
    portraitBox.hidden = !url;
    portraitBox.replaceChildren();
    if (!portraitBox.hidden) {
      const avatar = new Image(42, 42);
      avatar.alt = '';
      avatar.dataset.art = '';
      avatar.src = url;
      portraitBox.append(avatar);
    }
  }
  const initialHP = frames[0][1].map((r, i) => Math.max(r[3], frames[1]?.[1][i]?.[3] ?? 0));
  let playing = false;
  let current = saved?.time ?? 0;
  let previous = 0;
  let frameIndex = 0;
  let animation;
  let selected;
  let events = [];
  let activeKey = '';
  const margin = 30;
  const timeX = time => margin + (timeline.width - 2 * margin) * Math.max(0, Math.min(time / end, 1));
  const packRows = replay.names.map((name, i) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'race-pack-row';
    row.title = name;
    row.style.setProperty('--runner-color', colors[i]);
    const label = document.createElement('span');
    label.textContent = i ? name : '#1 · ' + name;
    const lane = document.createElement('span');
    lane.className = 'race-pack-lane';
    const marker = document.createElement('i');
    lane.append(marker);
    const gap = document.createElement('strong');
    row.append(label, lane, gap);
    row.addEventListener('click', () => { watch.value = String(i); watch.dispatchEvent(new Event('change')); });
    ui('race-pack-list').append(row);
    return { row, marker, gap };
  });

  function drawTimeline() {
    const w = timeline.width;
    const h = timeline.height;
    const context = timelineContext;
    context.fillStyle = '#101b1e';
    context.fillRect(0, 0, w, h);
    context.font = '12px system-ui';
    context.textAlign = 'center';
    for (let i = 0; i <= 5; i++) {
      const x = timeX(end * i / 5);
      context.fillStyle = '#37524c';
      context.fillRect(x, 12, 1, 49);
      context.fillStyle = '#bcd0c7';
      context.fillText(Math.round(end * i / 5) + ' s', x, 77);
    }
    for (const event of events) {
      const y = 13 + (scope.value === '1' ? event.runner * 5 : Number(event.unique) * 15 + event.index % 3 * 9);
      context.fillStyle = event.unique ? '#ffcf7e' : colors[event.runner];
      context.fillRect(timeX(event.t), y, event.duration ? Math.max(3, timeX(event.t + event.duration) - timeX(event.t)) : 3, 5);
    }
    context.fillStyle = '#f2fff9';
    context.fillRect(timeX(current), 7, 2, 55);
  }

  function seek(time, event) {
    toggle(false);
    current = Math.max(0, Math.min(end, time));
    selected = event;
    draw();
  }

  function fillEvents() {
    const runner = Number(watch.value);
    events = replay.events.map((event, index) => ({ ...event, index }))
      .filter(event => scope.value === '1' || event.runner === runner);
    const elements = events.map(event => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'race-event ' + (event.unique ? 'race-unique' : '');
      button.dataset.event = String(event.index);
      const at = document.createElement('time');
      at.textContent = n(event.t) + ' s';
      const name = document.createElement('strong');
      name.textContent = (scope.value === '1' ? '#' + (event.runner + 1) + ' · ' : '') + event.skill;
      const distance = document.createElement('small');
      const frame = frames.find(row => row[0] >= event.t) ?? frames.at(-1);
      distance.textContent = n(Math.max(0, Math.round(frame[1][event.runner][0]))) + ' m' +
        (event.duration ? ' · ' + n(event.duration) + ' s ' + t('efektu', 'effect') : '');
      const icon = skillIcon(event);
      if (icon) name.prepend(icon);
      button.append(at, name, distance);
      button.addEventListener('click', () => seek(event.t, event));
      return button;
    });
    ui('race-event-list').replaceChildren(...(elements.length ? elements : [t('Brak aktywacji w tym replayu.', 'No activations in this replay.')]));
    showPortrait();
  }

  function draw() {
    current = Math.min(end, current);
    if (frames[frameIndex][0] > current) frameIndex = 0;
    while (frameIndex + 1 < frames.length && frames[frameIndex + 1][0] <= current) frameIndex++;
    const [moment, runners] = frames[frameIndex];
    const next = frames[frameIndex + 1];
    const fraction = next ? Math.max(0, (current - moment) / (next[0] - moment)) : 0;
    const runner = Number(watch.value);
    const activeEvents = events.filter(event => event.t <= current + 0.00001 &&
      event.t >= current - Math.max(2.4, event.duration ?? 0));
    const recent = events.filter(event => event.t <= current + 0.00001).slice(-5).reverse();
    const highlights = new Set(activeEvents.map(event => event.runner));
    ctx.fillStyle = '#122226';
    ctx.fillRect(0, 0, width, height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [lineWidth, color] of [[35, '#344d4a'], [27, '#526b58'], [2, '#769381']]) {
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(...start);
      for (const [, x, y] of map.points) ctx.lineTo(x, y);
      ctx.stroke();
    }
    for (const [point, label, yOffset] of [[start, 'START', -23], [finish, 'FINISH', 29]]) {
      ctx.fillStyle = '#e2efe5';
      ctx.fillRect(point[0] - 3, point[1] - 3, 6, 6);
      ctx.font = '600 13px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, point[0], point[1] + yOffset);
    }
    for (const index of runners.map((_, i) => i).reverse()) {
      const [pos, lane] = runners[index];
      const [nextPos, nextLane] = next?.[1][index] ?? [pos, lane];
      const [x, y] = map.position(pos + (nextPos - pos) * fraction, lane + (nextLane - lane) * fraction);
      if (highlights.has(index) || selected?.runner === index) {
        ctx.beginPath();
        ctx.arc(x, y, index === runner ? 16 : 12, 0, 2 * Math.PI);
        ctx.strokeStyle = colors[index];
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(x, y, index === runner ? 11 : 7.5, 0, 2 * Math.PI);
      ctx.fillStyle = colors[index];
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#122226';
      ctx.stroke();
      const avatar = avatars[index];
      if (avatar?.complete && avatar.naturalWidth) {
        const radius = index === runner ? 9 : 6;
        const square = Math.min(avatar.naturalWidth, avatar.naturalHeight);
        ctx.save();
        ctx.clip();
        ctx.drawImage(avatar, (avatar.naturalWidth - square) / 2, (avatar.naturalHeight - square) / 2,
          square, square, x - radius, y - radius, radius * 2, radius * 2);
        ctx.restore();
        continue;
      }
      ctx.fillStyle = '#122226';
      ctx.font = 'bold ' + (index === 0 ? 13 : 10) + 'px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(index + 1), x, y);
    }
    const [position, , speed, hp, blocker] = runners[runner];
    const positions = runners.map(([pos], i) => pos + ((next?.[1][i]?.[0] ?? pos) - pos) * fraction);
    const leader = Math.max(...positions);
    const span = Math.max(18, leader - Math.min(...positions));
    for (const [i, { row, marker, gap }] of packRows.entries()) {
      const meters = leader - positions[i];
      row.setAttribute('aria-pressed', String(i === runner));
      row.classList.toggle('cast', highlights.has(i));
      marker.style.left = (6 + 88 * (1 - meters / span)) + '%';
      marker.style.top = (22 + 60 * Math.min(1, Math.max(0, runners[i][1] / 1.2))) + '%';
      gap.textContent = meters < 0.05 ? t('Prowadzi', 'Leader') : '−' + n(Math.round(meters * 10) / 10) + ' m';
    }
    const rank = 1 + runners.filter(([pos], i) => pos > position && i !== runner).length;
    const stage = position < map.length / 6 ? t('Start', 'Early race') : position < map.length * 2 / 3 ?
      t('Środek', 'Mid race') : position < map.length ? t('Finisz', 'Late race') : t('Meta', 'Finished');
    ui('race-clock').textContent = n(current) + ' s · ' + stage;
    ui('race-telemetry').textContent = (current >= finishTimes.get(runner) ?
      '#' + replay.results.find(row => row.index === runner).rank : '#' + rank) +
      ' · ' + n(Math.min(map.length, Math.max(0, Math.round(position)))) + ' m · ' + n(speed) + ' m/s · HP ' +
      n(Math.max(0, Math.round(100 * hp / Math.max(1, initialHP[runner])))) + '%' +
      (Number.isInteger(blocker) && blocker >= 0 && blocker !== runner && blocker < runners.length ? ' · ' +
      t('blokuje ', 'blocked by ') + '#' + (blocker + 1) : '');
    const key = recent.map(event => event.index).join() + '/' + activeEvents.map(event => event.index).join() + '/' + (selected?.index ?? '');
    if (key !== activeKey) {
      activeKey = key;
      const cards = recent.map(event => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'race-cast ' + (event.unique ? 'race-unique ' : '') + (activeEvents.includes(event) ? 'cast-now' : '');
        const at = document.createElement('time');
        at.textContent = n(event.t) + ' s';
        const label = document.createElement('span');
        label.textContent = (scope.value === '1' ? '#' + (event.runner + 1) + ' · ' : '') + event.skill;
        const icon = skillIcon(event);
        chip.append(...(icon ? [icon, at, label] : [at, label]));
        chip.addEventListener('click', () => seek(event.t, event));
        return chip;
      });
      ui('race-activation').replaceChildren(...cards);
      ui('race-event-list').querySelector('[aria-current]')?.removeAttribute('aria-current');
      const latest = selected ?? activeEvents.at(-1);
      if (latest) ui('race-event-list').querySelector('[data-event="' + latest.index + '"]')?.setAttribute('aria-current', 'true');
    }
    drawTimeline();
    slider.value = String(current);
    playheads.set(replay, { time: current, runner, scope: Number(scope.value) });
  }

  function tick(stamp) {
    if (!playing || !canvas.isConnected) return;
    const speed = Number(ui('race-speed').value);
    if (previous) current += Math.min(0.15, (stamp - previous) / 1000) * speed;
    previous = stamp;
    draw();
    if (current < end) animation = requestAnimationFrame(tick);
    else toggle(false);
  }

  const play = ui('race-play');
  function toggle(value) {
    playing = value;
    play.textContent = playing ? 'Pause' : 'Play';
    if (playing) {
      if (current >= end) current = 0;
      selected = undefined;
      previous = 0;
      animation = requestAnimationFrame(tick);
    } else cancelAnimationFrame(animation);
  }
  play.addEventListener('click', () => toggle(!playing));
  slider.addEventListener('input', () => seek(Number(slider.value)));
  timeline.addEventListener('click', click => {
    const rect = timeline.getBoundingClientRect();
    const x = (click.clientX - rect.x) * timeline.width / rect.width;
    const time = Math.max(0, Math.min(end, (x - margin) / (timeline.width - 2 * margin) * end));
    const nearest = events.reduce((closest, event) => Math.abs(event.t - time) < Math.abs((closest?.t ?? Infinity) - time) &&
      Math.abs(timeX(event.t) - x) < 14 ? event : closest, undefined);
    seek(nearest?.t ?? time, nearest);
  });
  for (const control of [watch, scope]) control.addEventListener('change', () => {
    selected = undefined;
    activeKey = '';
    fillEvents();
    draw();
  });
  fillEvents();
  draw();
  for (const avatar of avatars) avatar?.addEventListener('load', () => { if (canvas.isConnected) draw(); }, { once: true });
}
