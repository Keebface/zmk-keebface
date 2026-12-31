// Live typing speed from real keystrokes. Pure: no timers, no clock; time is passed in (ms).

/**
 * Creates a words-per-minute meter over a trailing time window.
 *
 * @param {{window?:number, now?:() => number}} [options]
 *   window: length of the trailing window in milliseconds (default 5000);
 *   now: optional clock used when a method is called without a time.
 * @returns {{press:(time?:number) => void, wpm:(time?:number) => number, idle:(time?:number) => boolean}}
 *   press(time): records one counted key press at `time`.
 *   wpm(time): rounded words per minute at `time`, counting presses in (time - window, time] at
 *     5 characters per word and always dividing by the full window. Right after typing starts
 *     the number therefore ramps up over one window instead of spiking, and it falls back to 0
 *     once a whole window passes without a press.
 *   idle(time): true when no press falls in (time - window, time].
 * Times must not decrease between calls.
 */
export function typingMeter({window = 5000, now} = {}) {
  const presses = []
  const at = time => time ?? now()
  const recent = time => presses.filter(p => p > time - window && p <= time).length

  return {
    press(time) {
      const t = at(time)
      while (presses.length && presses[0] <= t - window) presses.shift()
      presses.push(t)
    },
    wpm: time => Math.round(recent(at(time)) / 5 * 60000 / window),
    idle: time => recent(at(time)) === 0,
  }
}

/**
 * Decides whether a key press counts as a typed character for the meter.
 *
 * @param {{key:string, repeat?:boolean, ctrlKey?:boolean, metaKey?:boolean, altKey?:boolean}} event
 *   a KeyboardEvent or an object with the same fields.
 * @returns {boolean} true for a single printable character (space included), Backspace and
 *   Enter. False for auto-repeat, keys that are not characters (modifiers alone, arrows, Tab,
 *   F-keys, dead keys) and shortcut chords: any key with Meta, with Ctrl alone or with Alt alone.
 *   Ctrl and Alt together count, because AltGr reports both on Windows and Linux.
 */
export function counts({key, repeat, ctrlKey, metaKey, altKey}) {
  if (repeat || metaKey || Boolean(ctrlKey) !== Boolean(altKey)) return false
  return [...key].length === 1 || key === 'Backspace' || key === 'Enter'
}

/**
 * The Modifiers widget's bit mask for the modifiers held in an event.
 *
 * @param {{ctrlKey?:boolean, shiftKey?:boolean, altKey?:boolean, metaKey?:boolean}} event
 * @returns {number} Ctrl = 1, Shift = 2, Alt = 4, GUI/Meta = 8, or-ed together.
 */
export const modifierBits = ({ctrlKey, shiftKey, altKey, metaKey}) =>
  (ctrlKey ? 1 : 0) | (shiftKey ? 2 : 0) | (altKey ? 4 : 0) | (metaKey ? 8 : 0)
