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
let stepMs = 1000 / 24;

/** animations we paused, and whether they are spinners */
const held = new Map<Animation, boolean>();
let moving = document.hasFocus();
let timer: ReturnType<typeof setInterval> | undefined;
let last = 0;

const inUse = () => moving && document.visibilityState === "visible";

const spins = (effect: KeyframeEffect) =>
  effect.getKeyframes().some((frame) => /rotate/.test(`${frame.transform ?? ""}`) || (frame.rotate ?? "none") !== "none");

// Paused effects do not need a new currentTime when they are off screen.
// Observe each target once even when several effects share it.
const counts = new Map<Element, number>();
const visible = new Set<Element>();
const visibility = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting && counts.has(target)) visible.add(target);
    else visible.delete(target);
  }
  if (visible.size && inUse() && !timer) {
    last = performance.now();
    timer = setInterval(step, stepMs);
  }
}, { rootMargin: "48px" });
const targets = new Map<Animation, Element>();
function release(animation: Animation) {
  held.delete(animation);
  const target = targets.get(animation);
  if (!target) return;
  targets.delete(animation);
  const left = (counts.get(target) ?? 1) - 1;
  if (left) counts.set(target, left);
  else {
    counts.delete(target);
    visibility.unobserve(target);
    visible.delete(target);
  }
}

function take(animation: Animation) {
  if (held.has(animation) || animation.playState !== "running") return;
  const effect = animation.effect;
  if (!(effect instanceof KeyframeEffect) || effect.getTiming().iterations !== Infinity) return;
  const spinner = spins(effect);
  if (spinner && inUse()) return;
  animation.pause();
  held.set(animation, spinner);
  if (effect.target) {
    const target = effect.target;
    targets.set(animation, target);
    if (!counts.has(target)) visibility.observe(target);
    counts.set(target, (counts.get(target) ?? 0) + 1);
  }
}

function step() {
  const now = performance.now();
  const passed = now - last;
  last = now;
  for (const [animation, spinner] of held) {
    const target = (animation.effect as KeyframeEffect | null)?.target;
    // removed from the page, or the page took control of it again
    if (!target?.isConnected || animation.playState !== "paused") {
      release(animation);
    } else if (!spinner && visible.has(target) && typeof animation.currentTime === "number") {
      animation.currentTime += passed * animation.playbackRate;
    }
  }
  if (!held.size || !visible.size) stop();
}

function stop() {
  clearInterval(timer);
  timer = undefined;
}

/** let go of animations whose element left the page, or they keep it in memory */
function prune() {
  for (const animation of held.keys()) {
    if (animation.playState === "idle" || !(animation.effect as KeyframeEffect | null)?.target?.isConnected) release(animation);
  }
}

function sweep() {
  prune();
  for (const animation of document.getAnimations()) take(animation);
  if (!inUse()) return stop();
  for (const [animation, spinner] of held) {
    if (!spinner) continue;
    release(animation);
    if (animation.playState === "paused") animation.play();
  }
  if (visible.size && !timer) {
    last = performance.now();
    timer = setInterval(step, stepMs);
  }
}

// several animations often start together (a list of names): look once
let queued = false;
function onStart(event: AnimationEvent) {
  // Avoid rescanning every animation on the page on each new emoji.
  if (event.target instanceof Element && !event.pseudoElement) {
    for (const animation of event.target.getAnimations()) take(animation);
    if (timer || !inUse() || !held.size) return;
  }
  if (queued) return;
  queued = true;
  setTimeout(() => {
    queued = false;
    sweep();
  }, 0);
}

if (location.protocol.startsWith("http")) {
  function setMode() {
    const mode = document.documentElement.dataset.resourceMode ?? "balanced";
    stepMs = 1000 / (mode === "eco" ? 6 : mode === "gaming" ? 12 : 24);
    ipcRenderer.send("gangio:mode", mode);
    stop();
    sweep();
  }
  window.addEventListener("DOMContentLoaded", () => {
    new MutationObserver(setMode).observe(document.documentElement, {
      attributes: true, attributeFilter: ["data-resource-mode"],
    });
    setMode();
  }, { once: true });
  window.addEventListener("gangio:sample", () => ipcRenderer.send("gangio:resources"));
  ipcRenderer.on("gangio:resources", (_, memory: number, cpu: number) => {
    window.dispatchEvent(new CustomEvent("gangio:metrics", { detail: [memory, cpu] }));
  });
  ipcRenderer.on("gangio:trim", () => {
    prune();
    window.dispatchEvent(new Event("gangio:trim"));
  });
  let prunePending = false;
  document.addEventListener("animationcancel", () => {
    if (prunePending) return;
    prunePending = true;
    queueMicrotask(() => { prunePending = false; prune(); });
  }, true);
  window.addEventListener("gangio:sharing", () => ipcRenderer.send("gangio:sharing", true));
  window.addEventListener("gangio:share-ended", () => ipcRenderer.send("gangio:sharing", false));
  document.addEventListener("animationstart", onStart, true);
  document.addEventListener("visibilitychange", sweep);
  ipcRenderer.on("gangio:animate", (_event, on: unknown) => {
    moving = on === true;
    sweep();
  });
}
