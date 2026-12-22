import { ipcRenderer } from "electron";

/**
 * Keeps endless decorative animations (name effects, role shimmer, bouncing
 * emoji) cheap. Left alone they redraw on every screen refresh, 144 times a
 * second on a 144 Hz monitor, all day long.
 *
 * - Window in use: they all advance together, 24 times a second, so they
 *   share the same frames.
 * - In the background or nobody at the computer (native/animations.ts): they
 *   stand still.
 *
 * Animations that end (dialogs, messages sliding in) are never touched, so
 * nothing can get stuck half visible. Spinners keep turning smoothly while
 * the window is in use.
 */
const STEP_MS = 1000 / 24;

/** animations we paused, and whether they are spinners */
const held = new Map<Animation, boolean>();
let moving = document.hasFocus();
let timer: ReturnType<typeof setInterval> | undefined;
let last = 0;

const inUse = () => moving && document.visibilityState === "visible";

const spins = (effect: KeyframeEffect) =>
  effect.getKeyframes().some((frame) => /rotate/.test(`${frame.transform ?? ""}`) || (frame.rotate ?? "none") !== "none");

function take(animation: Animation) {
  if (held.has(animation) || animation.playState !== "running") return;
  const effect = animation.effect;
  if (!(effect instanceof KeyframeEffect) || effect.getTiming().iterations !== Infinity) return;
  const spinner = spins(effect);
  if (spinner && inUse()) return;
  animation.pause();
  held.set(animation, spinner);
}

function step() {
  const now = performance.now();
  const passed = now - last;
  last = now;
  for (const [animation, spinner] of held) {
    const target = (animation.effect as KeyframeEffect | null)?.target;
    // removed from the page, or the page took control of it again
    if (!target?.isConnected || animation.playState !== "paused") {
      held.delete(animation);
    } else if (!spinner && typeof animation.currentTime === "number") {
      animation.currentTime += passed * animation.playbackRate;
    }
  }
  if (!held.size) stop();
}

function stop() {
  clearInterval(timer);
  timer = undefined;
}

/** let go of animations whose element left the page, or they keep it in memory */
function prune() {
  for (const animation of held.keys()) {
    if (!(animation.effect as KeyframeEffect | null)?.target?.isConnected) held.delete(animation);
  }
}

function sweep() {
  prune();
  for (const animation of document.getAnimations()) take(animation);
  if (!inUse()) return stop();
  for (const [animation, spinner] of held) {
    if (!spinner) continue;
    held.delete(animation);
    if (animation.playState === "paused") animation.play();
  }
  if (held.size && !timer) {
    last = performance.now();
    timer = setInterval(step, STEP_MS);
  }
}

// several animations often start together (a list of names): look once
let queued = false;
function onStart() {
  if (queued) return;
  queued = true;
  setTimeout(() => {
    queued = false;
    sweep();
  }, 0);
}

if (location.protocol.startsWith("http")) {
  document.addEventListener("animationstart", onStart, true);
  document.addEventListener("visibilitychange", sweep);
  ipcRenderer.on("gangio:animate", (_event, on: unknown) => {
    moving = on === true;
    sweep();
  });
}
