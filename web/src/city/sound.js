// Short tones made in the browser, so there are no sound files to load.
let audio;
let ringing;

/** Browsers only allow sound after a press, so every press that leads to sound calls this.
 *  A browser without sound still searches; it is just silent. */
export function wakeSound() {
  if (!window.AudioContext) return;
  audio ??= new AudioContext();
  void audio.resume();
}

export function beep(frequency, seconds = 0.16, after = 0, volume = 0.07) {
  if (!audio) return;
  const tone = audio.createOscillator();
  const level = audio.createGain();
  const at = audio.currentTime + after;
  tone.frequency.value = frequency;
  tone.type = "triangle";
  level.gain.setValueAtTime(0, at);
  level.gain.linearRampToValueAtTime(volume, at + 0.015);
  level.gain.exponentialRampToValueAtTime(0.0005, at + seconds);
  tone.connect(level).connect(audio.destination);
  tone.start(at);
  tone.stop(at + seconds + 0.02);
}

export function stopRinging() {
  clearInterval(ringing);
}

export function ring(tones, everyMs) {
  stopRinging();
  tones();
  ringing = setInterval(tones, everyMs);
}
