import { figures, figureNames, figureOf } from './data.js';
import * as store from './store.js';
import * as sync from './sync.js';
import * as videos from './videos.js';
import * as rest from './timer.js';
import { h, svg, icon, iconButton, section, sheet, confirmDialog, choiceDialog, menu, sortable, moveItem, dismissAll } from './ui.js';

const { plan, settings } = store;
const root = document.getElementById('app');
const tints = { orange: 'Orange', blue: 'Blau', green: 'Grün', purple: 'Violett', pink: 'Pink' };
const weekdayOrder = [1, 2, 3, 4, 5, 6, 0];
const weekdayShort = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const weekdayLong = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

// MARK: Navigation

let route = history.state?.view ? history.state : { view: 'list' };
let editing = false;

const isValid = target => target.view === 'list'
  || (store.workoutById(target.workout) && (target.view === 'workout' || store.exerciseById(store.workoutById(target.workout), target.exercise)));

function open(next) {
  history.replaceState({ ...route, scroll: scrollY }, '');
  history.pushState(next, '');
  show(next, 'forward');
}
function show(next, direction) {
  route = next;
  editing = false;
  render();
  scrollTo(0, next.scroll ?? 0);
  if (direction) root.firstElementChild.classList.add(direction);
}
addEventListener('popstate', event => {
  dismissAll();
  show(event.state?.view ? event.state : { view: 'list' });
});

function render() {
  if (!isValid(route)) {
    route = { view: 'list' };
    history.replaceState(route, '');
  }
  const top = scrollY;
  root.replaceChildren(views[route.view]());
  scrollTo(0, top);
  tick();
}
const commit = () => { store.savePlan(); render(); };

// MARK: Texte

const twoDigits = number => String(number).padStart(2, '0');
const clockText = seconds => { const s = Math.ceil(seconds); return `${Math.floor(s / 60)}:${twoDigits(s % 60)}`; };
function elapsedText(seconds) {
  const s = Math.floor(seconds);
  return s < 3600 ? `${Math.floor(s / 60)}:${twoDigits(s % 60)}` : `${Math.floor(s / 3600)}:${twoDigits(Math.floor(s / 60) % 60)}:${twoDigits(s % 60)}`;
}
const rangeText = exercise => exercise.upper ? `${exercise.amount}–${exercise.upper}` : `${exercise.amount}`;
const amountText = (exercise, circuit) => circuit
  ? `${rangeText(exercise)} ${exercise.unit === 'seconds' ? 's' : 'Wdh.'}`
  : `${exercise.sets} × ${rangeText(exercise)}${exercise.unit === 'seconds' ? ' s' : ''}`;
const roundText = (workout, circuit) => `Runde ${store.roundOf(workout, circuit) + 1} von ${circuit.rounds}`;
const unitName = exercise => exercise.unit === 'seconds' ? 'Sekunden' : 'Wiederholungen';
const formatDate = (date, options) => new Intl.DateTimeFormat('de-DE', options).format(date);

function pastDay(time) {
  const days = store.daysBetween(new Date(time), new Date());
  return days <= 0 ? 'heute' : days === 1 ? 'gestern' : days < 7 ? `vor ${days} Tagen` : `am ${formatDate(time, { day: 'numeric', month: 'long' })}`;
}
function upcomingDay(date) {
  const days = store.daysBetween(new Date(), date);
  if (days > 7) return formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
  return days === 0 ? 'Heute' : days === 1 ? 'Morgen' : (days === 7 ? 'Nächsten ' : '') + weekdayLong[date.getDay()];
}
function workoutStatus(workout) {
  const count = workout.exercises.length;
  if (store.hasProgress(workout)) return `${store.doneCount(workout)} von ${store.totalCount(workout)} erledigt`;
  const { completions, lastDuration } = store.progressOf(workout);
  if (!completions.length) return count === 1 ? '1 Übung' : `${count} Übungen`;
  return `Zuletzt ${pastDay(completions.at(-1))}${lastDuration ? `, ${Math.max(1, Math.round(lastDuration / 60))} Min.` : ''}`;
}

// MARK: Übersicht

const statusMark = (workout, status) => h('span', { class: `mark ${status} t-${workout.tint}` }, status === 'done' && icon('check'));

function weekStrip() {
  const today = new Date();
  const monday = store.addDays(today, -((today.getDay() + 6) % 7));
  return h('button', { type: 'button', class: 'card week', 'aria-label': 'Kalender', onclick: calendarSheet },
    Array.from({ length: 7 }, (_, index) => store.addDays(monday, index)).map(day =>
      h('span', { class: `day ${store.sameDay(day, today) ? 'today' : ''}` },
        h('small', {}, weekdayShort[day.getDay()]), h('b', {}, day.getDate()),
        h('span', { class: 'marks' }, plan.workouts.map(workout => {
          const status = store.dayStatus(workout, day);
          return status && statusMark(workout, status);
        })))));
}

function progressRing(workout) {
  const total = store.totalCount(workout);
  const share = total ? store.doneCount(workout) / total : 0;
  const ring = extra => svg('circle', { cx: 22, cy: 22, r: 19.5, pathLength: 100, class: extra });
  const value = ring('value');
  value.style.strokeDasharray = `${share * 100} 100`;
  value.style.opacity = share ? 1 : 0;
  return h('span', { class: 'ring' }, svg('svg', { viewBox: '0 0 44 44', 'aria-hidden': 'true' }, ring('track'), value), icon(share === 1 ? 'check' : 'figure'));
}

const handle = (name, move) => h('button', {
  type: 'button', class: 'handle', 'aria-label': `${name} verschieben, Pfeiltasten hoch und runter`,
  onkeydown: event => { const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]; if (step) { event.preventDefault(); move(step); } },
}, icon('handle'));

/** Liste, deren Zeilen sich verschieben und im Bearbeiten-Modus löschen lassen. */
function editableRows(items, buildRow, onDelete, onMove = (from, to) => moveItem(items, from, to)) {
  const container = h('div', { class: `rows ${editing ? 'editing' : ''}` }, items.map((item, index) =>
    item.circuit?.id ? h('div', { class: 'row group', 'data-id': item.id }, buildRow(item, index)) : h('div', { class: 'row', 'data-id': item.id },
      editing && h('button', { type: 'button', class: 'delete', 'aria-label': `${item.name} löschen`, onclick: () => onDelete(item) }, icon('minus')),
      buildRow(item),
      editing && handle(item.name, step => {
        if (!items[index + step]) return;
        onMove(index, index + step);
        commit();
      }))));
  if (!store.isReadOnly()) sortable(container, (from, to) => { onMove(from, to); commit(); });
  return container;
}

function listView() {
  const readOnly = store.isReadOnly();
  const rows = editableRows(plan.workouts, workout =>
    h('button', { type: 'button', class: `row-main t-${workout.tint}`, onclick: () => open({ view: 'workout', workout: workout.id }) },
      progressRing(workout),
      h('span', { class: 'row-text' }, h('strong', {}, workout.name), h('span', { class: 'secondary' }, workoutStatus(workout)),
        store.nextTraining(workout) && h('span', { class: 'next' }, icon('calendar'), upcomingDay(store.nextTraining(workout)))),
      !editing && icon('next', 'chevron')), deleteWorkout);
  return h('main', { class: 'page' },
    h('div', { class: 'toolbar' },
      !readOnly && plan.workouts.length > 0 && h('button', { type: 'button', class: 'pill', onclick: () => { editing = !editing; render(); } }, editing ? 'Fertig' : 'Bearbeiten'),
      h('span', { class: 'spacer' }),
      iconButton('people', 'Pläne teilen', sharingSheet),
      !readOnly && iconButton('plus', 'Workout hinzufügen', () => workoutEditor(store.newWorkout(), true))),
    h('h1', { class: 'large' }, 'Workouts'),
    installHint() || shareHint(),
    plan.workouts.length > 0 && weekStrip(),
    plan.workouts.length ? h('div', { class: 'card' }, rows) : h('p', { class: 'empty' }, readOnly ? 'Im geteilten Plan gibt es noch keine Workouts.' : 'Tippe auf +, um ein Workout anzulegen.'),
    h('p', { class: 'footer', id: 'sync-status' }, syncText()));
}

async function deleteWorkout(workout) {
  if (!await confirmDialog(`„${workout.name}“ löschen?`, 'Alle Übungen und deine Videos in diesem Workout werden gelöscht.', 'Löschen')) return;
  plan.workouts = plan.workouts.filter(w => w.id !== workout.id);
  commit();
}

function syncText() {
  if (settings.role === 'off') return '';
  if (sync.status.problem) return `⚠️ ${sync.status.problem}`;
  if (sync.status.detail) return `${sync.status.detail} …`;
  const time = settings.lastSync ? `, aktualisiert ${pastDay(settings.lastSync)} um ${formatDate(settings.lastSync, { hour: '2-digit', minute: '2-digit' })}` : '';
  return (settings.role === 'publish' ? 'Wird geteilt' : 'Geteilter Plan') + time;
}

const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
function installHint() {
  if (isStandalone() || !/iPhone|iPad/.test(navigator.userAgent)) return null;
  return h('div', { class: 'hint' }, h('strong', {}, 'Als App installieren'),
    'Tippe in Safari auf „Teilen“, dann auf „Zum Home-Bildschirm“. Öffne Workouts danach immer über das neue Symbol, denn dort liegen deine Häkchen und Einstellungen.');
}

/** Ohne eingerichtetes Teilen kommt nichts auf anderen Geräten an. Das soll niemand übersehen. */
function shareHint() {
  if (settings.role !== 'off') return null;
  return h('div', { class: 'hint' }, h('strong', {}, 'Nur auf diesem Gerät'),
    'Deine Änderungen und Videos erscheinen noch nicht auf anderen Geräten.',
    h('button', { type: 'button', class: 'hint-action', onclick: sharingSheet }, 'Teilen einrichten'));
}

// MARK: Timer

function timerBar(workout) {
  const running = store.isRunning(workout);
  const active = rest.isTimerRunning();
  const custom = !rest.presets.includes(rest.timer.duration);
  const select = h('select', {
    'aria-label': 'Dauer des Pausentimers',
    onchange: event => {
      if (event.target.value === 'custom') { event.target.value = String(rest.timer.duration); customTimeSheet(); return; }
      rest.setDuration(Number(event.target.value));
      render();
    },
  }, custom && h('option', { value: String(rest.timer.duration) }, clockText(rest.timer.duration)),
  rest.presets.map(seconds => h('option', { value: String(seconds) }, clockText(seconds))), h('option', { value: 'custom' }, 'Eigene Zeit …'));
  select.value = String(rest.timer.duration);
  const circle = svg('circle', { cx: 23, cy: 23, r: 18.5, pathLength: 100, id: 'timer-ring' });
  return h('div', { class: 'timer-bar' },
    h('div', { class: 'clock' },
      h('div', { class: 'clock-text', role: 'timer' }, h('small', {}, 'Gesamtzeit'), h('span', { id: 'clock' })),
      iconButton(running ? 'pause' : 'play', running ? 'Workout anhalten' : 'Workout starten', () => {
        if (running) store.pauseClock(workout); else store.startClock(workout);
        render();
      }, 'prominent big')),
    h('div', { class: 'rest', id: 'rest' },
      h('label', { class: 'rest-time' }, h('span', { class: 'secondary' }, 'Pause'), h('span', { id: 'rest-time' }), rest.isTimerIdle() && icon('updown'), select),
      h('span', { class: 'spacer' }),
      !rest.isTimerIdle() && iconButton('reset', 'Pausentimer zurücksetzen', () => { rest.resetTimer(); render(); }, 'plain'),
      h('button', {
        type: 'button', class: 'rest-play', 'aria-label': active ? 'Pausentimer anhalten' : 'Pausentimer starten',
        onclick: () => {
          if (active) rest.pauseTimer(); else { rest.startTimer(); store.startClockIfNeeded(workout); }
          render();
        },
      }, svg('svg', { viewBox: '0 0 46 46', class: 'rest-ring', 'aria-hidden': 'true' }, circle), icon(active ? 'pause' : 'play'))));
}

function tick() {
  const finished = rest.checkTimer();
  if (finished) {
    if (!document.querySelector('dialog[open]')) render();
    document.getElementById('rest')?.classList.add('finished');
  }
  const workout = route.workout && store.workoutById(route.workout);
  const clock = document.getElementById('clock');
  if (workout && clock) {
    clock.textContent = elapsedText(store.elapsed(workout));
    document.getElementById('rest-time').textContent = clockText(rest.remaining());
    const ring = document.getElementById('timer-ring');
    ring.style.strokeDasharray = `${rest.remaining() / rest.timer.duration * 100} 100`;
    ring.style.opacity = rest.isTimerIdle() ? 0 : 1;
  }
  rest.keepAwake(rest.isTimerRunning() || plan.workouts.some(store.isRunning) || sync.status.detail !== null);
}
setInterval(tick, 200);

function customTimeSheet() {
  const wheel = (label, unit, value) => {
    const select = h('select', { 'aria-label': label }, Array.from({ length: 60 }, (_, n) => h('option', { value: String(n) }, `${n} ${unit}`)));
    select.value = String(value);
    return select;
  };
  const minutes = wheel('Minuten', 'Min.', Math.min(59, Math.floor(rest.timer.duration / 60)));
  const seconds = wheel('Sekunden', 'Sek.', rest.timer.duration % 60);
  const total = () => Number(minutes.value) * 60 + Number(seconds.value);
  sheet({ title: 'Eigene Zeit', tint: store.workoutById(route.workout)?.tint, small: true, canSave: () => total() > 0, onSave: () => { rest.setDuration(total()); render(); } },
    () => h('div', { class: 'card' }, field('Minuten', minutes), field('Sekunden', seconds)));
}

// MARK: Workout

function drawFigure(name) {
  const figure = figures[name];
  if (!figure) return h('span', { class: 'no-figure' }, icon('figure'));
  return svg('svg', { viewBox: '0 0 480 360', class: 'figure', 'aria-hidden': 'true' },
    ...figure.strokes.map(([role, points]) => svg('polyline', { points, class: role })),
    svg('circle', { cx: figure.head[0], cy: figure.head[1], r: 27 }));
}

/** Zeigt das eigene Video, sobald es auf dem Gerät liegt, sonst die Strichfigur. */
function media(exercise, isLarge) {
  const box = h('span', { class: isLarge ? 'media large' : 'media' }, drawFigure(figureOf(exercise)));
  if (exercise.video) {
    videos.videoUrl(exercise.video.id).then(url => {
      if (!url) { if (isLarge) box.append(h('span', { class: 'media-note' }, 'Video wird noch geladen')); return; }
      const video = h('video', { muted: true, playsinline: true, preload: 'auto' });
      video.muted = true;
      if (isLarge) { video.loop = true; video.autoplay = true; video.controls = true; }
      video.src = isLarge ? url : `${url}#t=0.1`;
      box.replaceChildren(video, ...(isLarge ? [] : [h('span', { class: 'play-badge' }, icon('play'))]));
      if (isLarge) video.play().catch(() => {});
    }).catch(console.error);
  }
  return box;
}

function checkButton(workout, exercise) {
  const done = store.isDone(workout, exercise);
  const circuit = store.circuitOf(workout, exercise);
  return h('button', {
    type: 'button', class: 'check', role: 'checkbox', 'aria-checked': String(done), 'aria-label': `${exercise.name}${circuit ? `, Runde ${store.roundOf(workout, circuit) + 1}` : ''} erledigt`,
    onclick: () => {
      store.toggleDone(workout, exercise);
      render();
      if (circuit && !done) setTimeout(() => finishRound(workout.id, circuit.id), 550);
    },
  }, h('span', {}, icon('check')));
}

/** Startet die nächste Runde, sobald alle Übungen des Zirkels abgehakt sind. Das letzte Häkchen bleibt kurz sichtbar. */
function finishRound(workoutId, circuitId) {
  const workout = store.workoutById(workoutId);
  const circuit = workout && store.circuitById(workout, circuitId);
  if (!circuit || !store.isRoundFull(workout, circuit)) return;
  const round = store.roundOf(workout, circuit);
  if (round + 1 >= circuit.rounds) return;
  store.setRound(workout, circuit, round + 1);
  if (route.view !== 'workout') return;
  render();
  document.querySelector(`[data-id="${CSS.escape(circuitId)}"] .rounds`)?.classList.add('next-round');
}

// MARK: Zirkel

function circuitBlock(workout, { circuit, exercises }, exerciseRow, onDelete, move) {
  const current = store.roundOf(workout, circuit);
  const full = store.isRoundFull(workout, circuit);
  return h('div', { class: 'circuit', role: 'group', 'aria-label': circuit.name },
    h('div', { class: 'circuit-head' }, icon('circuit'),
      h('span', { class: 'row-text' }, h('strong', {}, circuit.name), h('span', { class: 'secondary', role: 'status' }, full && current + 1 === circuit.rounds ? 'Alle Runden geschafft' : roundText(workout, circuit))),
      !store.isReadOnly() && iconButton('pencil', `${circuit.name} bearbeiten`, () => circuitEditor(workout, circuit), 'plain'),
      editing && handle(circuit.name, move)),
    !editing && h('div', { class: 'rounds' }, Array.from({ length: circuit.rounds }, (_, index) => {
      const done = index < current || (index === current && full);
      return h('button', {
        type: 'button', class: done ? 'done' : '', 'aria-label': `Runde ${index + 1}${done ? ', geschafft' : ''}`, 'aria-current': index === current && 'step',
        onclick: () => { store.setRound(workout, circuit, index); render(); },
      }, h('span', {}, done ? icon('check') : index + 1));
    })),
    editableRows(exercises, exerciseRow, onDelete, (from, to) => {
      const blocks = store.blocksOf(workout);
      moveItem(blocks.find(block => block.id === circuit.id).exercises, from, to);
      store.setBlocks(workout, blocks);
    }));
}

function nextCircuitName(workout) {
  const names = new Set(workout.circuits?.map(circuit => circuit.name));
  let number = 1;
  while (names.has(`Zirkel ${number}`)) number++;
  return `Zirkel ${number}`;
}

function circuitEditor(workout, circuit) {
  const draft = { name: circuit?.name ?? nextCircuitName(workout), rounds: circuit?.rounds ?? 3 };
  const chosen = new Set(circuit && store.membersOf(workout, circuit).map(exercise => exercise.id));
  // Der Plan kann sich beim Abgleich geändert haben, deshalb hier alles neu nachschlagen.
  const apply = change => {
    const target = store.workoutById(workout.id);
    if (!target) return;
    change(target);
    store.setBlocks(target);
    commit();
  };
  const save = () => apply(target => {
    target.circuits ??= [];
    let entry = circuit && store.circuitById(target, circuit.id);
    if (!entry) target.circuits.push(entry = { id: store.uid() });
    Object.assign(entry, { name: draft.name.trim(), rounds: draft.rounds });
    target.exercises.forEach(exercise => {
      if (chosen.has(exercise.id)) exercise.circuit = entry.id;
      else if (exercise.circuit === entry.id) exercise.circuit = null;
    });
  });
  const pick = exercise => {
    const other = store.circuitOf(workout, exercise);
    const button = h('button', { type: 'button', class: 'field pick', role: 'checkbox', 'aria-checked': String(chosen.has(exercise.id)), onclick: () => {
      if (!chosen.delete(exercise.id)) chosen.add(exercise.id);
      button.setAttribute('aria-checked', String(chosen.has(exercise.id)));
    } }, h('span', {}, exercise.name), other && other.id !== circuit?.id && h('small', { class: 'secondary' }, other.name), h('span', { class: 'check' }, h('span', {}, icon('check'))));
    return button;
  };
  sheet({
    title: circuit ? 'Zirkel bearbeiten' : 'Neuer Zirkel', tint: workout.tint, onSave: save,
    canSave: () => draft.name.trim() !== '' && chosen.size > 1,
  }, close => [
    section('Name', textInput(draft, 'name', 'Name des Zirkels')),
    section('Umfang', h('div', { class: 'amounts' }, numberRow('Runden', () => draft.rounds, value => { draft.rounds = clamp(value, store.MAX_ROUNDS); }, () => 1)), 'Eine Runde heißt: jede Übung einmal nacheinander.'),
    section('Übungen', workout.exercises.map(pick), 'Wähle mindestens zwei. Die Reihenfolge änderst du danach im Workout durch Halten und Ziehen.'),
    circuit && section(null, h('button', { type: 'button', class: 'action destructive', onclick: () => {
      apply(target => target.exercises.forEach(exercise => { if (exercise.circuit === circuit.id) exercise.circuit = null; }));
      close();
    } }, 'Zirkel auflösen'), 'Die Übungen bleiben im Workout.'),
  ]);
}

const navigationBar = (title, subtitle, trailing) => h('div', { class: 'toolbar nav' },
  iconButton('back', 'Zurück', () => history.back()),
  h('div', { class: 'nav-title' }, h('h1', {}, title), subtitle && h('small', {}, subtitle)),
  trailing || h('span', { class: 'round-space' }));

function workoutView() {
  const workout = store.workoutById(route.workout);
  const readOnly = store.isReadOnly();
  const more = iconButton('more', 'Mehr', event => menu(event.currentTarget, [
    !readOnly && { title: 'Reihenfolge ändern', icon: 'order', action: () => { editing = true; render(); } },
    !readOnly && { title: 'Workout bearbeiten', icon: 'pencil', action: () => workoutEditor(workout) },
    { title: 'Von vorn beginnen', icon: 'reset', disabled: !store.hasProgress(workout), action: () => { store.resetProgress(workout); rest.resetTimer(); render(); } },
  ]));
  const blocks = store.blocksOf(workout);
  const moveBlock = (from, to) => { moveItem(blocks, from, to); store.setBlocks(workout, blocks); };
  const exerciseRow = exercise => [
    h('button', { type: 'button', class: `row-main ${store.isDone(workout, exercise) ? 'done' : ''}`, onclick: () => open({ view: 'exercise', workout: workout.id, exercise: exercise.id }) },
      media(exercise),
      h('span', { class: 'row-text' }, h('strong', {}, exercise.name), h('span', { class: 'amount' }, amountText(exercise, store.circuitOf(workout, exercise))), exercise.note && h('span', { class: 'note' }, exercise.note))),
    !editing && checkButton(workout, exercise),
  ];
  const deleteExercise = async exercise => {
    if (!await confirmDialog(`„${exercise.name}“ löschen?`, exercise.video && 'Dein Video zu dieser Übung wird auch gelöscht.', 'Löschen')) return;
    workout.exercises = workout.exercises.filter(e => e.id !== exercise.id);
    store.setBlocks(workout);
    commit();
  };
  const rows = editableRows(blocks.map(block => block.circuit ? block : block.exercises[0]),
    (item, index) => store.circuitById(workout, item.id) ? circuitBlock(workout, item, exerciseRow, deleteExercise, step => {
      if (!blocks[index + step]) return;
      moveBlock(index, index + step);
      commit();
    }) : exerciseRow(item), deleteExercise, moveBlock);
  return h('main', { class: `page t-${workout.tint}` },
    h('div', { class: 'top' },
      navigationBar(workout.name, `${store.doneCount(workout)} von ${store.totalCount(workout)} erledigt`,
        editing ? iconButton('check', 'Fertig', () => { editing = false; render(); }, 'prominent') : more),
      timerBar(workout)),
    h('section', {}, h('h2', {}, 'Übungen'), h('div', { class: 'card' }, rows,
      !readOnly && h('button', { type: 'button', class: 'action', onclick: () => exerciseEditor(workout, store.newExercise(), true) }, icon('plus'), 'Übung hinzufügen'),
      !readOnly && workout.exercises.length > 1 && h('button', { type: 'button', class: 'action', onclick: () => circuitEditor(workout) }, icon('circuit'), 'Zirkel erstellen'))),
    h('button', { type: 'button', class: 'complete', disabled: !store.hasProgress(workout), onclick: () => { store.complete(workout); rest.resetTimer(); history.back(); } }, 'Workout abschließen'),
    [workout.info, workout.hints].filter(Boolean).map(text => h('p', { class: 'footer' }, text)));
}

// MARK: Übung

function numberRow(title, get, set, step, base) {
  const input = h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', 'aria-label': title, autocomplete: 'off' });
  const draw = () => { input.value = get() ?? ''; input.placeholder = '–'; };
  input.addEventListener('focus', () => { input.placeholder = String(get() ?? '–'); input.value = ''; });
  // Schon beim Tippen übernehmen, denn iOS verlässt das Feld beim Tippen auf eine Taste nicht immer.
  input.addEventListener('input', () => { if (/^\d+$/.test(input.value)) set(Number(input.value)); });
  input.addEventListener('blur', () => { draw(); redrawAmounts(input); });
  input.addEventListener('keydown', event => { if (event.key === 'Enter') input.blur(); });
  const change = direction => { set((get() ?? base?.() ?? 0) + direction * step()); redrawAmounts(input); };
  input.redraw = draw;
  draw();
  return h('div', { class: 'field' }, h('span', {}, title), input,
    h('span', { class: 'stepper' },
      h('button', { type: 'button', 'aria-label': `${title} verringern`, onclick: () => change(-1) }, icon('minus')),
      h('button', { type: 'button', 'aria-label': `${title} erhöhen`, onclick: () => change(1) }, icon('plus'))));
}
const redrawAmounts = input => input.closest('.amounts')?.querySelectorAll('input').forEach(other => other.redraw?.());

const clamp = (value, max) => Math.min(Math.max(value, 1), max);
function amountFields(exercise, onChange, circuit) {
  const step = () => exercise.unit === 'seconds' ? 5 : 1;
  return h('div', { class: 'amounts' },
    circuit
      ? numberRow('Runden', () => circuit.rounds, value => { circuit.rounds = clamp(value, store.MAX_ROUNDS); onChange(); }, () => 1)
      : numberRow('Sätze', () => exercise.sets, value => { exercise.sets = clamp(value, 99); onChange(); }, () => 1),
    numberRow(unitName(exercise), () => exercise.amount, value => {
      exercise.amount = clamp(value, 999);
      if (exercise.upper <= exercise.amount) exercise.upper = null;
      onChange();
    }, step),
    numberRow('Bis zu', () => exercise.upper, value => { exercise.upper = value > exercise.amount ? Math.min(value, 999) : null; onChange(); }, step, () => exercise.amount));
}

function exerciseView() {
  const workout = store.workoutById(route.workout);
  const exercise = store.exerciseById(workout, route.exercise);
  const circuit = store.circuitOf(workout, exercise);
  const readOnly = store.isReadOnly();
  const timerRow = h('button', { type: 'button', class: 'action', onclick: () => {
    rest.setDuration(exercise.upper ?? exercise.amount);
    rest.startTimer();
    store.startClockIfNeeded(workout);
    render();
  } });
  const drawTimerRow = () => timerRow.replaceChildren(icon('timer'), `Timer mit ${exercise.upper ?? exercise.amount} s starten`);
  drawTimerRow();
  return h('main', { class: `page t-${workout.tint}` },
    h('div', { class: 'top' },
      navigationBar(exercise.name, circuit && `${circuit.name}, ${roundText(workout, circuit)}`, !readOnly && iconButton('pencil', 'Übung bearbeiten', () => exerciseEditor(workout, exercise))),
      timerBar(workout)),
    h('div', { class: 'card media-card' }, media(exercise, true)),
    !readOnly && videoControls(exercise),
    (exercise.instructions || exercise.tip) && section('Ausführung', [
      exercise.instructions && h('p', { class: 'text' }, exercise.instructions), exercise.tip && h('p', { class: 'text secondary' }, exercise.tip)]),
    section('Umfang', readOnly
      ? [h('div', { class: 'field' }, h('span', {}, circuit ? 'Runden' : 'Sätze'), h('span', { class: 'secondary' }, circuit ? circuit.rounds : exercise.sets)),
        h('div', { class: 'field' }, h('span', {}, unitName(exercise)), h('span', { class: 'secondary' }, rangeText(exercise)))]
      : amountFields(exercise, () => { store.savePlan(); drawTimerRow(); }, circuit),
    [exercise.note, circuit && !readOnly && `Die Runden gelten für alle Übungen in „${circuit.name}“.`].filter(Boolean).join('\n')),
    exercise.unit === 'seconds' && h('div', { class: 'card' }, timerRow));
}

function videoStatus(video) {
  if (settings.role === 'off') return 'Nur auf diesem Gerät. Richte in der Übersicht das Teilen ein, damit andere Geräte das Video sehen.';
  if (sync.isShared(video)) return '✓ Übertragen. Andere Geräte laden das Video beim nächsten Öffnen.';
  if (sync.status.problem) return `⚠️ Noch nicht übertragen. ${sync.status.problem}`;
  return `${sync.status.detail ?? 'Video wird übertragen'} … Lass die App so lange geöffnet.`;
}

function videoControls(exercise) {
  const input = h('input', { type: 'file', accept: 'video/*', hidden: true, onchange: async event => {
    const file = event.target.files[0];
    if (!file) return;
    if (file.size > sync.MAX_VIDEO_SIZE) {
      confirmDialog('Video zu groß', 'Bitte kürze das Video auf höchstens etwa eine Minute.', null);
      return;
    }
    const video = sync.describeVideo(store.uid(), file);
    try {
      // Eine eigene Kopie anlegen, weil iOS die ausgewählte Datei später entfernt.
      await videos.putVideo(video.id, new Blob([await file.arrayBuffer()], { type: video.type }));
    } catch {
      confirmDialog('Video nicht gespeichert', 'Auf dem iPhone ist dafür vielleicht nicht genug Platz.', null);
      return;
    }
    const old = exercise.video;
    exercise.video = video;
    commit();
    if (old) videos.removeVideo(old.id);
  } });
  return section(null, [input,
    h('button', { type: 'button', class: 'action', onclick: () => input.click() }, icon('video'), exercise.video ? 'Video ersetzen' : 'Eigenes Video hinzufügen'),
    exercise.video && h('button', { type: 'button', class: 'action destructive', onclick: async () => {
      if (!await confirmDialog('Video entfernen?', 'Danach ist wieder die Zeichnung zu sehen.', 'Entfernen')) return;
      const { id } = exercise.video;
      exercise.video = null;
      commit();
      videos.removeVideo(id);
    } }, icon('trash'), 'Video entfernen')], exercise.video && h('span', { id: 'video-status', role: 'status' }, videoStatus(exercise.video)));
}

// MARK: Bearbeiten

const field = (title, control) => h('label', { class: 'field' }, h('span', {}, title), control);
function textInput(target, key, placeholder, multiline) {
  const grow = element => { if (multiline) { element.style.height = 'auto'; element.style.height = `${element.scrollHeight}px`; } };
  const input = h(multiline ? 'textarea' : 'input', { placeholder, 'aria-label': placeholder, autocomplete: 'off', oninput: () => { target[key] = input.value; grow(input); } });
  input.value = target[key];
  if (multiline) { input.rows = 1; requestAnimationFrame(() => grow(input)); }
  return input;
}

function weekdayPicker(workout, onChange, disabled) {
  return h('div', { class: `weekdays t-${workout.tint}` }, weekdayOrder.map(day => {
    const button = h('button', { type: 'button', disabled, 'aria-label': weekdayLong[day], 'aria-pressed': String(workout.weekdays.includes(day)), onclick: () => {
      workout.weekdays = workout.weekdays.includes(day) ? workout.weekdays.filter(d => d !== day) : [...workout.weekdays, day].sort();
      button.setAttribute('aria-pressed', String(workout.weekdays.includes(day)));
      onChange?.();
    } }, h('span', {}, weekdayShort[day]));
    return button;
  }));
}

function workoutEditor(workout, isNew) {
  const draft = structuredClone(workout);
  const days = h('div');
  const drawDays = () => days.replaceChildren(weekdayPicker(draft));
  drawDays();
  const color = h('select', { onchange: () => { draft.tint = color.value; drawDays(); } }, Object.entries(tints).map(([value, name]) => h('option', { value }, name)));
  color.value = draft.tint;
  sheet({
    title: isNew ? 'Neues Workout' : 'Workout bearbeiten', tint: workout.tint, canSave: () => draft.name.trim() !== '',
    onSave: () => {
      const { name, tint, weekdays, info, hints } = draft;

      const target = isNew ? draft : store.workoutById(workout.id);
      if (!target) return;
      Object.assign(target, { name: name.trim(), tint, weekdays, info, hints });
      store.tidyMoves(target);
      if (isNew) plan.workouts.push(draft);
      commit();
    },
  }, () => [
    section('Name', [textInput(draft, 'name', 'Name des Workouts'), field('Farbe', color)]),
    section('Trainingstage', days, 'Gilt jede Woche.'),
    section('Dauer und Pausen', textInput(draft, 'info', 'Optional', true)),
    section('Hinweise', textInput(draft, 'hints', 'Optional', true)),
  ]);
}

function exerciseEditor(workout, exercise, isNew) {
  const draft = structuredClone(exercise);
  const amounts = h('div');
  const circuits = structuredClone(workout.circuits ?? []);
  const circuitSelect = h('select', { onchange: () => { draft.circuit = circuitSelect.value || null; drawAmounts(); } },
    h('option', { value: '' }, 'Keiner'), circuits.map(circuit => h('option', { value: circuit.id }, circuit.name)));
  const drawAmounts = () => amounts.replaceChildren(amountFields(draft, () => {}, circuits.find(circuit => circuit.id === draft.circuit)));
  drawAmounts();
  const unit = h('select', { onchange: () => { draft.unit = unit.value; drawAmounts(); } }, h('option', { value: 'reps' }, 'Wiederholungen'), h('option', { value: 'seconds' }, 'Sekunden'));
  unit.value = draft.unit;
  circuitSelect.value = draft.circuit ?? '';
  const preview = h('div', { class: 'figure-preview' });
  const drawPreview = () => preview.replaceChildren(drawFigure(figureOf(draft)),
    ...(figureOf(draft) || !draft.name.trim() ? [] : [h('span', { class: 'secondary' }, 'Kein passendes Bild gefunden. Wähle oben eins aus.')]));
  const figureSelect = h('select', { onchange: () => { draft.picked = figureSelect.value || null; drawPreview(); } },
    h('option', { value: '' }, 'Passend zum Namen'), figureNames.map(([id, label]) => h('option', { value: id }, label)));
  figureSelect.value = draft.picked ?? '';
  const nameInput = textInput(draft, 'name', 'Name der Übung');
  nameInput.addEventListener('input', drawPreview);
  drawPreview();
  sheet({
    title: isNew ? 'Neue Übung' : 'Übung bearbeiten', tint: workout.tint, canSave: () => draft.name.trim() !== '',
    onSave: () => {
      const owner = store.workoutById(workout.id);
      if (!owner) return;
      const list = owner.exercises;
      const { name, unit, sets, amount, upper, note, instructions, tip, circuit = null, picked = null } = draft;
      const target = isNew ? draft : list.find(e => e.id === exercise.id);
      if (!target) return;
      Object.assign(target, { name: name.trim(), unit, sets, amount, upper, note, instructions, tip, circuit, picked });
      if (isNew) list.push(draft);
      const edited = circuits.find(entry => entry.id === circuit);
      if (edited && store.circuitById(owner, circuit)) store.circuitById(owner, circuit).rounds = edited.rounds;
      store.setBlocks(owner);
      commit();
    },
  }, () => [
    section('Name', nameInput),
    section('Piktogramm', [field('Bild', figureSelect), preview], 'Ein eigenes Video ersetzt das Piktogramm.'),
    section('Umfang', [circuits.length > 0 && field('Zirkel', circuitSelect), field('Einheit', unit), amounts, textInput(draft, 'note', 'Zusatz, z. B. je Seite')]),
    section('Ausführung', [textInput(draft, 'instructions', 'Beschreibung', true), textInput(draft, 'tip', 'Leichter oder schwerer', true)]),
  ]);
}

// MARK: Kalender

function calendarSheet() {
  let selected = new Date();
  let month = new Date(selected.getFullYear(), selected.getMonth(), 1);
  let moving = null;
  const grid = h('div', { class: 'card month' });
  const details = h('div');
  const days = h('div');
  const readOnly = store.isReadOnly();
  const dayText = date => formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' });
  const plannedOn = (workout, day) => store.dayStatus(workout, day) === 'planned';

  /** Fragt nach, ob der neue Tag immer oder nur dieses eine Mal gilt. */
  async function moveTo(target) {
    const { id, date } = moving;
    const origin = store.originOf(store.workoutById(id), date);
    const weekday = weekdayLong[target.getDay()];
    const back = store.sameDay(origin, target);
    const choice = back ? 'once' : await choiceDialog(`„${store.workoutById(id).name}“ verschieben?`, `Von ${dayText(date)} auf ${dayText(target)}.`, [
      origin.getDay() !== target.getDay() && { title: `Ab jetzt jeden ${weekday}`, value: 'always' },
      { title: 'Nur diesen Termin', value: 'once' },
    ].filter(Boolean));
    const workout = store.workoutById(id);
    if (!choice || !workout) return;
    if (choice === 'always') store.moveAlways(workout, date, target); else store.moveOnce(workout, date, target);
    moving = null;
    selected = target;
    commit();
    draw();
  }

  const draw = () => {
    const first = store.addDays(month, -((month.getDay() + 6) % 7));
    const weeks = Math.ceil((((month.getDay() + 6) % 7) + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7);
    const turn = step => { month = new Date(month.getFullYear(), month.getMonth() + step, 1); draw(); };
    grid.replaceChildren(
      h('div', { class: 'month-bar' }, h('strong', { 'aria-live': 'polite' }, formatDate(month, { month: 'long', year: 'numeric' })),
        iconButton('back', 'Voriger Monat', () => turn(-1), 'plain'), iconButton('next', 'Nächster Monat', () => turn(1), 'plain')),
      h('div', { class: 'month-grid' }, weekdayOrder.map(day => h('small', { 'aria-hidden': 'true' }, weekdayShort[day])),
        Array.from({ length: weeks * 7 }, (_, index) => store.addDays(first, index)).map(day => {
          if (day.getMonth() !== month.getMonth()) return h('span');
          const moved = moving && store.workoutById(moving.id);
          const blocked = moved && (store.daysBetween(new Date(), day) < 0 || plannedOn(moved, day));
          const entries = plan.workouts.map(workout => [workout, store.dayStatus(workout, day)]).filter(([, status]) => status);
          const label = [formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' }), ...entries.map(([w, s]) => `${w.name} ${s === 'done' ? 'erledigt' : 'geplant'}`)].join(', ');
          return h('button', {
            type: 'button', class: `date ${store.sameDay(day, new Date()) ? 'today' : ''}`, 'aria-label': label,
            'aria-pressed': String(store.sameDay(day, selected)), disabled: blocked, onclick: () => { if (moving) { moveTo(day); return; } selected = day; draw(); },
          }, h('b', {}, day.getDate()), h('span', { class: 'marks' }, entries.map(([w, s]) => statusMark(w, s))));
        })));
    const entries = plan.workouts.map(workout => [workout, store.dayStatus(workout, selected)]).filter(([, status]) => status);
    details.replaceChildren(moving
      ? section('Verschieben', [h('p', { class: 'text' }, `Tippe oben auf den neuen Tag für „${store.workoutById(moving.id)?.name}“.`),
        h('button', { type: 'button', class: 'action', onclick: () => { moving = null; draw(); } }, 'Abbrechen')])
      : section(dayText(selected), entries.length
        ? entries.map(([workout, status]) => {
          const origin = status === 'planned' && store.originOf(workout, selected);
          const isMoved = origin && !store.sameDay(origin, selected);
          return h('div', { class: 'field' }, statusMark(workout, status),
            h('span', {}, workout.name, isMoved && h('small', { class: 'moved' }, `Verschoben von ${dayText(origin)}`)),
            status === 'done' || readOnly ? h('span', { class: 'secondary' }, status === 'done' ? 'Erledigt' : 'Geplant')
              : h('button', { type: 'button', class: 'move', 'aria-label': `${workout.name} verschieben`, onclick: () => { moving = { id: workout.id, date: selected }; draw(); } }, 'Verschieben'));
        })
        : h('p', { class: 'text secondary' }, 'Kein Training')));
    days.replaceChildren(section('Trainingstage', plan.workouts.map(workout => h('div', { class: 'days-row' }, h('strong', {}, workout.name),
      weekdayPicker(workout, () => { store.tidyMoves(workout); commit(); draw(); }, readOnly))),
    readOnly ? 'Die Trainingstage legt die Person fest, die den Plan teilt.' : 'Gilt jede Woche, ohne Enddatum. Einzelne Termine verschiebst du, indem du oben auf den Tag tippst.'));
  };
  draw();
  sheet({ title: 'Kalender' }, () => [grid, details, days]);
}

// MARK: Teilen

const KEY_FORM = 'https://github.com/settings/personal-access-tokens/new?name=Workouts&description=Workouts-App&expires_in=366&contents=write';

function sharingSheet() {
  sheet({ title: 'Pläne teilen' }, close => {
    const box = h('div');
    const draw = () => box.replaceChildren(...(settings.role === 'off' ? setup() : overview()).filter(Boolean));

    const formButton = (title, action, error) => {
      const button = h('button', { type: 'button', class: 'action', onclick: async () => {
        button.disabled = true;
        error.textContent = 'Einen Moment …';
        try { await action(); draw(); render(); } catch (problem) { error.textContent = problem.message; }
        button.disabled = false;
      } }, title);
      return button;
    };
    const input = (placeholder, type = 'text') => h('input', { type, placeholder, 'aria-label': placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });

    const publishForm = title => {
      const token = input('GitHub-Schlüssel einfügen', 'password');
      const message = h('p', { class: 'footer', role: 'status' }, 'Wähle bei GitHub „Only select repositories“ und dann „workouts-daten“. Tippe auf „Generate token“, kopiere den Schlüssel und füge ihn hier ein. Er bleibt auf diesem Gerät.');
      const create = h('a', { class: 'action', href: KEY_FORM, target: '_blank', rel: 'noopener' }, icon('share'), 'Schlüssel bei GitHub erstellen');
      return h('section', {}, h('h2', {}, title), h('div', { class: 'card' }, create, token, formButton('Bearbeiten einschalten', async () => {
        if (!token.value.trim()) throw new Error('Füge zuerst den GitHub-Schlüssel ein.');
        await sync.startPublishing(token.value);
      }, message)), message);
    };
    const setup = () => {
      const link = input('Link einfügen');
      const message = h('p', { class: 'footer', role: 'status' }, 'Füge den Link ein, den du bekommen hast. Deine Workouts auf diesem Gerät werden durch den geteilten Plan ersetzt.');
      return [publishForm('Meine Workouts teilen'),
        h('section', {}, h('h2', {}, 'Workouts empfangen'), h('div', { class: 'card' }, link, formButton('Plan übernehmen', async () => {
          const key = sync.keyFrom(link.value);
          if (!key) throw new Error('Das ist kein gültiger Plan-Link.');
          await sync.startReceiving(key);
        }, message)), message)];
    };
    const overview = () => {
      const publishes = settings.role === 'publish';
      return [
        section(null, [
          h('div', { class: 'field' }, h('span', {}, 'Dieses Gerät'), h('span', { class: 'secondary' }, publishes ? 'bearbeitet und teilt' : 'empfängt')),
          h('button', { type: 'button', class: 'action', onclick: async () => { await sync.synchronize(); draw(); render(); } }, icon('reset'), 'Jetzt aktualisieren'),
        ], syncText()),
        publishes && section('Anderes iPhone', h('button', { type: 'button', class: 'action', onclick: shareLink }, icon('share'), 'Link senden'),
          'Wer diesen Link hat, sieht deinen Plan und deine Videos, kann aber nichts ändern. Schick ihn nur an Personen, die das dürfen.'),
        // Abgelaufene Schlüssel lassen sich hier direkt ersetzen.
        (!publishes || sync.status.problem) && publishForm(publishes ? 'Neuen Schlüssel einfügen' : 'Auf diesem Gerät bearbeiten'),
        section(null, h('button', { type: 'button', class: 'action destructive', onclick: async () => {
          if (!await confirmDialog(publishes ? 'Nicht mehr teilen?' : 'Nicht mehr empfangen?', publishes
            ? 'Speichere vorher den Link, sonst kommst du an den geteilten Plan nicht mehr heran. Deine Workouts bleiben auf diesem Gerät.'
            : 'Die Workouts bleiben als eigene Kopie auf diesem Gerät.', 'Beenden')) return;
          sync.stopSharing();
          draw();
          render();
        } }, publishes ? 'Nicht mehr teilen' : 'Nicht mehr empfangen'), 'Häkchen, Zeiten und Verlauf bleiben immer auf dem jeweiligen Gerät.'),
      ];
    };
    draw();
    return box;
  });
}

async function shareLink() {
  const url = sync.planLink();
  try {
    if (navigator.share) await navigator.share({ title: 'Workouts', url });
    else { await navigator.clipboard.writeText(url); confirmDialog('Link kopiert', 'Du kannst ihn jetzt einfügen und verschicken.', null); }
  } catch (error) {
    if (error.name !== 'AbortError') confirmDialog('Link', url, null);
  }
}

// MARK: Start

sync.onSync(kind => {
  const label = document.getElementById('sync-status');
  if (label) label.textContent = syncText();
  const videoLabel = document.getElementById('video-status');
  const video = videoLabel && store.exerciseById(store.workoutById(route.workout), route.exercise)?.video;
  if (video) videoLabel.textContent = videoStatus(video);
  // Neue Inhalte nicht unter einem offenen Formular austauschen.
  if (kind !== 'status') {
    const refresh = () => document.querySelector('dialog[open]') ? setTimeout(refresh, 1000) : render();
    refresh();
  }
});

async function openPlanLink() {
  const key = location.hash.startsWith('#k=') ? sync.keyFrom(location.hash) : null;
  if (!key || key === settings.key) return;
  if (settings.role !== 'off' && !await confirmDialog('Anderen Plan öffnen?', 'Dieser Link gehört zu einem anderen Plan. Er ersetzt die Workouts auf diesem Gerät.', 'Ersetzen')) return;
  if (settings.role === 'off' && plan.updatedAt && !await confirmDialog('Geteilten Plan öffnen?', 'Er ersetzt die Workouts auf diesem Gerät.', 'Ersetzen')) return;
  try { await sync.startReceiving(key); } catch (error) { confirmDialog('Plan nicht geladen', error.message, null); }
  render();
}

let lastRefresh = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { sync.flush(); return; }
  lastRefresh = Date.now();
  if (!document.querySelector('dialog[open]')) render();
  sync.synchronize();
  navigator.serviceWorker?.getRegistration().then(registration => registration?.update()).catch(() => {});
});
setInterval(() => {
  // Nach einem Fehler oder bei fehlenden Videos früher noch einmal versuchen.
  const pause = sync.status.problem || sync.isIncomplete ? 2 : 5;
  if (document.visibilityState !== 'visible' || Date.now() - lastRefresh < pause * 60000) return;
  lastRefresh = Date.now();
  sync.synchronize();
}, 15000);
addEventListener('online', () => sync.synchronize());
addEventListener('hashchange', openPlanLink);

const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!isLocal || location.search === '?offline')) {
  const hadVersion = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Neue Fassung sofort laden, aber niemanden mitten im Training oder Tippen unterbrechen.
    if (hadVersion && !plan.workouts.some(store.isRunning) && !document.querySelector('dialog[open]')) location.reload();
  });
  navigator.serviceWorker.register('sw.js').catch(console.error);
}
navigator.storage?.persist?.().catch(() => {});

const views = { list: listView, workout: workoutView, exercise: exerciseView };
render();
openPlanLink().then(() => sync.synchronize());
