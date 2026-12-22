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
  unit: 'reps', note: '', figure: null, video: null,
});
export const newWorkout = () => ({
  id: uid(), name: '', tint: 'orange', weekdays: [], info: '', hints: '', exercises: [],
});

// MARK: Fortschritt

export function progressOf(workout) {
  return progress[workout.id] ??= { done: [], elapsed: 0, runningSince: null, lastDuration: null, completions: [] };
}
export const isDone = (workout, exercise) => progressOf(workout).done.includes(exercise.id);
export const doneCount = workout => workout.exercises.filter(exercise => isDone(workout, exercise)).length;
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
  Object.assign(progressOf(workout), { done: [], elapsed: 0, runningSince: null });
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

/** Erledigtes zählt an jedem Tag, Geplantes nur ab heute. */
export function dayStatus(workout, date, today = new Date()) {
  if (progressOf(workout).completions.some(time => sameDay(new Date(time), date))) return 'done';
  return startOfDay(date) >= startOfDay(today) && workout.weekdays.includes(date.getDay()) ? 'planned' : null;
}

export function nextTraining(workout, today = new Date()) {
  for (let offset = 0; offset <= 7; offset++) {
    const day = addDays(today, offset);
    if (dayStatus(workout, day, today) === 'planned') return day;
  }
  return null;
}
