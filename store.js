// Plan (wird geteilt) und Fortschritt (bleibt auf diesem Gerät) liegen getrennt im Speicher.
import { samples } from './data.js';

const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

export const uid = () => crypto.randomUUID();
export const settings = read('settings', { role: 'off', key: null, token: null, lastSync: null });
export const plan = read('plan', { updatedAt: 0, workouts: structuredClone(samples) });
const progress = read('progress', {});

const listeners = new Set();
export const onPlanEdit = listener => listeners.add(listener);

export const saveSettings = () => write('settings', settings);
export const saveProgress = () => write('progress', progress);

/** Nach jeder eigenen Änderung am Plan aufrufen. */
export function savePlan() {
  plan.updatedAt = Math.max(Date.now(), plan.updatedAt + 1);
  write('plan', plan);
  listeners.forEach(listener => listener());
}

/** Übernimmt einen empfangenen Plan. Häkchen und Verlauf bleiben, weil sie an der ID hängen. */
export function replacePlan(next) {
  plan.updatedAt = next.updatedAt;
  plan.workouts = next.workouts;
  write('plan', plan);
}

export const isReadOnly = () => settings.role === 'receive';
export const workoutById = id => plan.workouts.find(workout => workout.id === id);
export const exerciseById = (workout, id) => workout?.exercises.find(exercise => exercise.id === id);
export const videoList = () => plan.workouts.flatMap(w => w.exercises).map(e => e.video).filter(Boolean);

export const newExercise = () => ({
  id: uid(), name: '', instructions: '', tip: '', sets: 3, amount: 10, upper: null,
  unit: 'reps', note: '', figure: null, video: null, circuit: null,
});
export const newWorkout = () => ({
  id: uid(), name: '', tint: 'orange', weekdays: [], info: '', hints: '', exercises: [], circuits: [], moves: [],
});

// MARK: Zirkel. Die Übungen bleiben eine einfache Liste und verweisen mit `circuit` auf ihren Zirkel.

export const MAX_ROUNDS = 10;
export const circuitById = (workout, id) => (id && workout.circuits?.find(circuit => circuit.id === id)) || null;
export const circuitOf = (workout, exercise) => circuitById(workout, exercise.circuit);
export const membersOf = (workout, circuit) => workout.exercises.filter(exercise => exercise.circuit === circuit.id);

/** Einzelne Übungen und ganze Zirkel in der Reihenfolge des Workouts. */
export function blocksOf(workout) {
  const seen = new Set();
  return workout.exercises.flatMap(exercise => {
    const circuit = circuitOf(workout, exercise);
    if (!circuit) return [{ id: exercise.id, exercises: [exercise] }];
    if (seen.has(circuit.id)) return [];
    seen.add(circuit.id);
    return [{ id: circuit.id, circuit, exercises: membersOf(workout, circuit) }];
  });
}
/** Übernimmt die Blöcke als neue Reihenfolge. Leere Zirkel fallen dabei weg. */
export function setBlocks(workout, blocks = blocksOf(workout)) {
  workout.exercises = blocks.flatMap(block => block.exercises);
  workout.circuits = blocks.filter(block => block.circuit && block.exercises.length).map(block => block.circuit);
  workout.exercises.forEach(exercise => { if (!circuitOf(workout, exercise)) exercise.circuit = null; });
}

// MARK: Fortschritt

export function progressOf(workout) {
  return progress[workout.id] ??= { done: [], elapsed: 0, runningSince: null, lastDuration: null, completions: [] };
}
export const isDone = (workout, exercise) => progressOf(workout).done.includes(exercise.id);
/** Im Zirkel zählt jede Runde einzeln. */
export const totalCount = workout => workout.exercises.reduce((sum, exercise) => sum + (circuitOf(workout, exercise)?.rounds ?? 1), 0);
export const doneCount = workout => workout.exercises.reduce((sum, exercise) => {
  const circuit = circuitOf(workout, exercise);
  return sum + (circuit ? roundOf(workout, circuit) : 0) + (isDone(workout, exercise) ? 1 : 0);
}, 0);

/** Laufende Runde ab 0. Die Häkchen im Zirkel gelten immer für diese Runde. */
export const roundOf = (workout, circuit) => Math.min(progressOf(workout).rounds?.[circuit.id] ?? 0, circuit.rounds - 1);
export const isRoundFull = (workout, circuit) => membersOf(workout, circuit).every(exercise => isDone(workout, exercise));

/** Beim Zurückgehen sind alle Häkchen der Runde gesetzt, beim Weitergehen keins. */
export function setRound(workout, circuit, round) {
  const p = progressOf(workout);
  const current = roundOf(workout, circuit);
  if (round === current) return;
  const ids = membersOf(workout, circuit).map(exercise => exercise.id);
  p.done = p.done.filter(id => !ids.includes(id)).concat(round < current ? ids : []);
  p.rounds = { ...p.rounds, [circuit.id]: round };
  saveProgress();
}
export const isRunning = workout => progressOf(workout).runningSince !== null;
export const hasStarted = workout => isRunning(workout) || progressOf(workout).elapsed > 0;
export const hasProgress = workout => hasStarted(workout) || doneCount(workout) > 0;

export function elapsed(workout, now = Date.now()) {
  const p = progressOf(workout);
  return p.elapsed + (p.runningSince === null ? 0 : Math.max(0, now - p.runningSince) / 1000);
}

export function pauseClock(workout) {
  const p = progressOf(workout);
  p.elapsed = elapsed(workout);
  p.runningSince = null;
  saveProgress();
}

/** Es läuft immer nur ein Workout gleichzeitig. */
export function startClock(workout) {
  plan.workouts.filter(w => w.id !== workout.id && isRunning(w)).forEach(pauseClock);
  progressOf(workout).runningSince ??= Date.now();
  saveProgress();
}

export const startClockIfNeeded = workout => { if (!hasStarted(workout)) startClock(workout); };

export function toggleDone(workout, exercise) {
  const p = progressOf(workout);
  p.done = p.done.includes(exercise.id) ? p.done.filter(id => id !== exercise.id) : [...p.done, exercise.id];
  saveProgress();
  startClockIfNeeded(workout);
}

export function resetProgress(workout) {
  Object.assign(progressOf(workout), { done: [], rounds: {}, elapsed: 0, runningSince: null });
  saveProgress();
}

export function complete(workout) {
  const p = progressOf(workout);
  p.lastDuration = hasStarted(workout) ? elapsed(workout) : null;
  p.completions.push(Date.now());
  resetProgress(workout);
}

// MARK: Kalender

export const startOfDay = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
export const sameDay = (a, b) => startOfDay(a).getTime() === startOfDay(b).getTime();
export const daysBetween = (from, to) => Math.round((startOfDay(to) - startOfDay(from)) / 86400000);

// Trainingstage gelten jede Woche ohne Ende. `moves` hält einzelne Ausnahmen fest:
// Der Termin vom Tag `from` findet am Tag `to` statt. Ohne `to` entfällt er.
const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const fromKey = key => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day); };
const movesOf = workout => workout.moves ?? [];
const mondayOf = date => addDays(date, -((date.getDay() + 6) % 7));
const inWeekOf = (date, weekday) => addDays(mondayOf(date), (weekday + 6) % 7);

/** Der regelmäßige Tag hinter dem Termin an diesem Datum, sonst `null`. */
export function originOf(workout, date) {
  const key = dateKey(date);
  const move = movesOf(workout).find(entry => entry.to === key);
  if (move) return fromKey(move.from);
  return workout.weekdays.includes(date.getDay()) && !movesOf(workout).some(entry => entry.from === key) ? startOfDay(date) : null;
}

/** Entfernt Ausnahmen, die vorbei sind oder zu keinem Trainingstag mehr gehören. */
export function tidyMoves(workout, today = new Date()) {
  const now = dateKey(today);
  workout.moves = movesOf(workout).filter(({ from, to }) =>
    from !== to && workout.weekdays.includes(fromKey(from).getDay()) && (from >= now || (to && to >= now)));
}

/** Verschiebt nur diesen einen Termin. */
export function moveOnce(workout, date, target) {
  const from = dateKey(originOf(workout, date));
  workout.moves = [...movesOf(workout).filter(entry => entry.from !== from), { from, to: dateKey(target) }];
  tidyMoves(workout);
}

/** Verschiebt den Wochentag für alle kommenden Wochen. Einzeln verschobene Termine bleiben, wo sie sind. */
export function moveAlways(workout, date, target, today = new Date()) {
  const origin = originOf(workout, date);
  const [before, after] = [origin.getDay(), target.getDay()];
  const others = movesOf(workout).filter(entry => entry.from !== dateKey(origin));
  if (before !== after) {
    const [oldDay, newDay] = [inWeekOf(today, before), inWeekOf(today, after)];
    const [oldKey, newKey, now] = [dateKey(oldDay), dateKey(newDay), dateKey(today)];
    if (!others.some(entry => entry.from === oldKey) && oldKey !== dateKey(origin)) {
      // Diese Woche: Ein noch offener Termin darf nicht in die Vergangenheit rutschen, ein vergangener nicht noch einmal kommen.
      if (oldKey >= now && newKey < now) others.push({ from: oldKey, to: oldKey });
      if (oldKey < now && newKey >= now) others.push({ from: oldKey, to: null });
    }
    workout.weekdays = [...new Set([...workout.weekdays.filter(day => day !== before), after])].sort();
    workout.moves = others.map(entry => fromKey(entry.from).getDay() === before
      ? { ...entry, from: dateKey(inWeekOf(fromKey(entry.from), after)) } : entry);
  } else workout.moves = others;
  tidyMoves(workout);
}

/** Erledigtes zählt an jedem Tag, Geplantes nur ab heute. */
export function dayStatus(workout, date, today = new Date()) {
  if (progressOf(workout).completions.some(time => sameDay(new Date(time), date))) return 'done';
  return startOfDay(date) >= startOfDay(today) && originOf(workout, date) ? 'planned' : null;
}

export function nextTraining(workout, today = new Date()) {
  if (!workout.weekdays.length) return null;
  for (let offset = 0; offset <= 370; offset++) {
    const day = addDays(today, offset);
    if (dayStatus(workout, day, today) === 'planned') return day;
  }
  return null;
}
