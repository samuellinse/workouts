// Kleine Bausteine für die Oberfläche. Texte landen immer als Text im Dokument, nie als HTML.
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'class') element.className = value;
    else if (key in element && typeof value !== 'string') element[key] = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false));
  return element;
}

const SVG = 'http://www.w3.org/2000/svg';
export function svg(tag, attributes = {}, ...children) {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

const icons = {
  play: ['M8 5.2v13.6L19 12z', 'fill'],
  pause: ['M7 5h3.4v14H7zM13.6 5H17v14h-3.4z', 'fill'],
  plus: ['M12 5v14M5 12h14'], minus: ['M6 12h12'],
  back: ['M14.5 5 7.5 12l7 7'], next: ['M9.5 5l7 7-7 7'],
  more: ['M5 12h.01M12 12h.01M19 12h.01', 'dots'],
  close: ['M6 6l12 12M18 6 6 18'], check: ['M5 12.5 10 17.5 19 7'],
  pencil: ['M4 20l1-4.5L16.5 4 20 7.5 8.5 19z'],
  people: ['M9 11.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM3 19c0-3.2 2.6-5 6-5s6 1.8 6 5zM15.5 11.3a2.8 2.8 0 1 0-.6-5.5M17.5 14.3c2.2.4 3.7 2 3.7 4.7h-3'],
  calendar: ['M5 6h14v13.5H5zM5 10h14M8.5 3.5V7M15.5 3.5V7'],
  reset: ['M5 12a7 7 0 1 0 2.2-5.1M5 4.5v4h4'],
  updown: ['M8 10l4-4 4 4M8 14l4 4 4-4'], order: ['M8 5v14M4.5 15.5 8 19l3.5-3.5M16 19V5M12.5 8.5 16 5l3.5 3.5'],
  circuit: ['M5 11a7 7 0 0 1 12.2-4.2L19 8.6M19 4.4v4.2h-4.2M19 13a7 7 0 0 1-12.2 4.2L5 15.4M5 19.6v-4.2h4.2'],
  handle: ['M5 9h14M5 15h14'], trash: ['M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7'],
  video: ['M3.5 7h11v10h-11zM14.5 11l6-3.5v9l-6-3.5'], timer: ['M12 20.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15zM12 13V9M9.5 2.8h5'],
  share: ['M12 15V3.5M8 7l4-3.5L16 7M7 11H5.5v9.5h13V11H17'], receive: ['M12 3.5V15M8 11.5l4 3.5 4-3.5M7 8H5.5v12.5h13V8H17'],
  figure: ['M14 4.6a1.6 1.6 0 1 0 .01 0M13 9l-3.5 4.5 4 1.5M13 9l3 2.5M13 9 9.5 9.5 8 12M13.5 15l1 5H17M9.5 13.5 8 18l-3.5.5'],
};
export function icon(name, extra = '') {
  const [d, kind] = icons[name];
  return svg('svg', { viewBox: '0 0 24 24', class: `icon ${kind ?? ''} ${extra}`, 'aria-hidden': 'true' }, svg('path', { d }));
}

export const iconButton = (name, label, onclick, extra = '') =>
  h('button', { type: 'button', class: `round ${extra}`, 'aria-label': label, onclick }, icon(name));

export const section = (title, content, footer) => h('section', {},
  title && h('h2', {}, title), h('div', { class: 'card' }, content), footer && h('p', { class: 'footer' }, footer));

// MARK: Dialoge

function present(dialog) {
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
  return dialog;
}
export function dismiss(dialog) {
  if (!dialog.open || dialog.classList.contains('closing')) return;
  dialog.classList.add('closing');
  setTimeout(() => dialog.close(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220);
}
export const dismissAll = () => document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());

/** Fenster von unten. `build` bekommt eine Funktion zum Schließen und liefert den Inhalt. */
export function sheet({ title, tint, small, onSave, canSave }, build) {
  const dialog = h('dialog', { class: `sheet ${tint ? `t-${tint}` : ''} ${small ? 'small' : ''}`, 'aria-label': title });
  const close = () => dismiss(dialog);
  const save = onSave && iconButton('check', 'Fertig', () => { document.activeElement?.blur(); onSave(); close(); }, 'prominent');
  const update = () => { if (save && canSave) save.disabled = !canSave(); };
  dialog.append(
    h('header', { class: 'sheet-bar' }, iconButton('close', onSave ? 'Abbrechen' : 'Schließen', close), h('h1', { tabIndex: -1, autofocus: true }, title), save ?? h('span', { class: 'round-space' })),
    h('div', { class: 'sheet-body', oninput: update, onclick: update }, build(close, dialog)));
  // Tippen neben ein reines Anzeigefenster schließt es, ein Formular nicht.
  if (!onSave) dialog.addEventListener('click', event => { if (event.target === dialog) close(); });
  update();
  return present(dialog);
}

export function confirmDialog(title, text, action, isDestructive = true) {
  return new Promise(resolve => {
    let result = false;
    const dialog = h('dialog', { class: 'alert', role: 'alertdialog' }, h('h1', {}, title), text && h('p', {}, text),
      h('div', { class: 'alert-buttons' },
        action && h('button', { type: 'button', onclick: () => dialog.close() }, 'Abbrechen'),
        h('button', { type: 'button', class: action ? (isDestructive ? 'destructive' : 'main') : 'main', onclick: () => { result = true; dialog.close(); } }, action ?? 'OK')));
    dialog.addEventListener('close', () => resolve(result));
    present(dialog);
  });
}

/** Mehrere Antworten untereinander. Liefert den Wert der Antwort oder `null` beim Abbrechen. */
export function choiceDialog(title, text, choices) {
  return new Promise(resolve => {
    let result = null;
    const dialog = h('dialog', { class: 'alert', role: 'alertdialog' }, h('h1', {}, title), text && h('p', {}, text),
      h('div', { class: 'alert-buttons stacked' }, choices.map((choice, index) =>
        h('button', { type: 'button', class: index ? '' : 'main', onclick: () => { result = choice.value; dialog.close(); } }, choice.title)),
      h('button', { type: 'button', onclick: () => dialog.close() }, 'Abbrechen')));
    dialog.addEventListener('close', () => resolve(result));
    present(dialog);
  });
}

export function menu(anchor, items) {
  const dialog = h('dialog', { class: 'menu' }, items.filter(Boolean).map(item =>
    h('button', { type: 'button', disabled: item.disabled, class: item.destructive ? 'destructive' : '', onclick: () => { dialog.close(); item.action(); } }, icon(item.icon), item.title)));
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.style.top = `${anchor.getBoundingClientRect().bottom + 8}px`;
  present(dialog);
}

// MARK: Sortieren durch Ziehen

/** Zeilen lassen sich nach langem Drücken oder sofort am Griff verschieben. */
export function sortable(container, onMove) {
  let drag = null;
  const rows = () => [...container.querySelectorAll(':scope > [data-id]')];

  container.addEventListener('contextmenu', event => { if (event.target.closest('[data-id]')) event.preventDefault(); });
  container.addEventListener('pointerdown', event => {
    const row = event.target.closest('[data-id]');
    // Zeilen eines Zirkels gehören zu ihrer eigenen Liste, der Zirkel selbst bewegt sich an seinem Kopf.
    if (!row || row.parentElement !== container || drag || event.button || !event.isPrimary) return;
    const isHandle = event.target.closest('.handle');
    if (!isHandle && event.target.closest('.check, .delete, .rounds, .round')) return;
    drag = { row, startX: event.clientX, startY: event.clientY, y: event.clientY, id: event.pointerId, active: false };
    if (isHandle) begin(); else drag.press = setTimeout(begin, 380);
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', cancel);
  });

  function begin() {
    const all = rows();
    drag.active = true;
    drag.scroll = scrollY;
    drag.from = drag.to = all.indexOf(drag.row);
    drag.boxes = all.map(row => ({ row, top: row.offsetTop, height: row.offsetHeight }));
    drag.row.classList.add('dragging');
    container.classList.add('sorting');
    drag.frame = requestAnimationFrame(autoScroll);
  }
  function move(event) {
    if (event.pointerId !== drag.id) return;
    drag.y = event.clientY;
    if (drag.active) update();
    else if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 8) cancel();
  }
  function update() {
    const offset = drag.y - drag.startY + scrollY - drag.scroll;
    const own = drag.boxes[drag.from];
    drag.row.style.transform = `translateY(${offset}px)`;
    const top = own.top + offset;
    drag.to = drag.boxes.filter((box, index) => index !== drag.from && (index < drag.from
      ? box.top + box.height / 2 < top : box.top + box.height / 2 < top + own.height)).length;
    drag.boxes.forEach((box, index) => {
      if (index === drag.from) return;
      const shift = index > drag.from && index <= drag.to ? -own.height : index < drag.from && index >= drag.to ? own.height : 0;
      box.row.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  }
  function autoScroll() {
    if (!drag?.active) return;
    const edge = 110;
    const speed = drag.y < edge + 90 ? (drag.y - edge - 90) / 9 : drag.y > innerHeight - edge ? (drag.y - innerHeight + edge) / 9 : 0;
    if (speed) { scrollBy(0, speed); update(); }
    drag.frame = requestAnimationFrame(autoScroll);
  }
  function stop() {
    clearTimeout(drag.press);
    cancelAnimationFrame(drag.frame);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', cancel);
    const finished = drag;
    drag = null;
    if (finished.active) {
      container.classList.remove('sorting');
      finished.row.classList.remove('dragging');
      finished.boxes.forEach(box => { box.row.style.transform = ''; });
      // Das Loslassen darf nicht als Tippen auf die Zeile zählen.
      const block = event => { event.stopPropagation(); event.preventDefault(); };
      addEventListener('click', block, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', block, { capture: true }), 60);
    }
    return finished;
  }
  function cancel() { stop(); }
  function end(event) {
    if (event.pointerId !== drag.id) return;
    const { active, from, to } = stop();
    if (active && from !== to) onMove(from, to);
  }
  // Während des Ziehens darf die Seite nicht mitscrollen.
  container.addEventListener('touchmove', event => { if (drag?.active) event.preventDefault(); }, { passive: false });
}

export function moveItem(list, from, to) {
  list.splice(to, 0, ...list.splice(from, 1));
}
