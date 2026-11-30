"use strict";

const transforms = {
  hop: { duration: 360, frames: [
    { scale: "1", translate: "0 0" },
    { scale: "1.08 0.9", translate: "0 0", offset: 0.18 },
    { scale: "0.97 1.04", translate: "0 -12%", offset: 0.52 },
    { scale: "1.05 0.94", translate: "0 0", offset: 0.84 },
    { scale: "1", translate: "0 0" },
  ] },
  squash: { duration: 290, frames: [
    { scale: "1" },
    { scale: "1.12 0.87", offset: 0.34 },
    { scale: "0.97 1.04", offset: 0.74 },
    { scale: "1" },
  ] },
  wiggle: { duration: 320, frames: [
    { rotate: "0deg" }, { rotate: "-6deg" }, { rotate: "5deg" },
    { rotate: "-3deg" }, { rotate: "0deg" },
  ] },
  lean: { duration: 990, frames: [
    { rotate: "0deg" }, { rotate: "8deg", offset: 0.24 },
    { rotate: "8deg", offset: 0.58 }, { rotate: "-5deg", offset: 0.76 },
    { rotate: "4deg", offset: 0.91 }, { rotate: "0deg" },
  ] },
};

const bite = { duration: 760, frames: [
  { translate: "0 -25px", scale: "1", opacity: 0 },
  { translate: "0 0", scale: "1", opacity: 1, offset: 0.24 },
  { translate: "0 0", scale: "1", opacity: 1, offset: 0.42 },
  { translate: "0 0", scale: "0.72", opacity: 1, offset: 0.48 },
  { translate: "0 0", scale: "0.72", opacity: 1, offset: 0.63 },
  { translate: "0 0", scale: "0.42", opacity: 1, offset: 0.69 },
  { translate: "0 0", scale: "0.42", opacity: 1, offset: 0.85 },
  { translate: "0 0", scale: "0.15", opacity: 0 },
] };

const sprinkle = { duration: 580, delay: 440, frames: [
  { opacity: 0, translate: "0 6px", scale: "0.65" },
  { opacity: 1, translate: "0 0", scale: "1", offset: 0.24 },
  { opacity: 0, translate: "3px 12px", scale: "0.7" },
] };

function floatHeart(x, delay) {
  return { duration: 820, delay, frames: [
    { opacity: 0, translate: "0 4px", scale: "0.65" },
    { opacity: 1, translate: `${x / 2}px -5px`, scale: "1.15", offset: 0.24 },
    { opacity: 0, translate: `${x}px -22px`, scale: "0.9" },
  ] };
}

const overlays = {
  treat: { x: 0.81, y: 0.84, mirror: true, glyphs: [{ text: "🍪", motion: bite }] },
  berry: { x: 0.81, y: 0.84, mirror: true, glyphs: [{ text: "🍓", motion: bite }] },
  gift: { x: 0.81, y: 0.84, mirror: true, glyphs: [{ text: "🧁", motion: bite }] },
  water: { x: 0.81, y: 0.84, mirror: true, glyphs: [{ text: "💧", motion: bite }] },
  crumbs: { x: 0.81, y: 0.82, mirror: true, glyphs: [{ text: "· ✦ ·", motion: sprinkle }] },
  hearts: { x: 0.5, y: 0.27, glyphs: [
    { text: "♥", x: -9, y: 4, motion: floatHeart(-15, 55) },
    { text: "♥", x: 0, y: -4, motion: floatHeart(1, 0) },
    { text: "♥", x: 9, y: 1, motion: floatHeart(15, 120) },
  ] },
  sleep: { x: 0.76, y: 0.23, glyphs: [{ text: "z z z" }] },
  bandana: { x: 0.51, y: 0.62, glyphs: [{ text: "🔻" }] },
};

function createPetEffectView(document, reducedMotion, now) {
  let effect = null;
  let startedAt = 0;
  let shell = null;
  let layer = null;
  let accessory = null;
  let accessoryLayer = null;
  const animations = [];

  function clear() {
    for (const animation of animations.splice(0)) animation.cancel();
    layer?.remove();
    layer = null;
    if (shell) delete shell.dataset.effectDim;
    shell = null;
  }

  function drawGlyph(anchor, glyph, elapsed) {
    const node = document.createElement("span");
    node.textContent = glyph.text;
    if (glyph.x !== undefined) node.style.left = `${glyph.x}px`;
    if (glyph.y !== undefined) node.style.top = `${glyph.y}px`;
    anchor.appendChild(node);
    const { motion } = glyph;
    if (!motion) return;
    const delay = motion.delay ?? 0;
    const duration = Math.min(effect.durationMs - delay, motion.duration);
    if (duration <= 0 || elapsed >= delay + duration) {
      node.hidden = true;
      return;
    }
    const frames = reducedMotion.matches ? [
      { opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 },
    ] : motion.frames;
    node.style.opacity = "0";
    animations.push(node.animate(frames, {
      duration,
      delay: delay - elapsed,
      fill: "forwards",
      easing: "linear",
    }));
  }

  function refresh() {
    const nextShell = document.querySelector(".pet-shell");
    if (accessoryLayer?.parentElement !== nextShell) {
      accessoryLayer?.remove();
      accessoryLayer = null;
    }
    if (accessory === "heart-bandana" && nextShell && !accessoryLayer) {
      accessoryLayer = document.createElement("span");
      accessoryLayer.className = "pet-heart-bandana";
      accessoryLayer.setAttribute("aria-hidden", "true");
      const heart = document.createElement("span");
      heart.textContent = "♥";
      accessoryLayer.appendChild(heart);
      nextShell.appendChild(accessoryLayer);
    }
    if (nextShell === shell) return;
    clear();
    if (!effect || !nextShell) return;
    const elapsed = Math.max(0, now() - startedAt);
    if (elapsed >= effect.durationMs) return;
    shell = nextShell;
    if (effect.transform === "dim") shell.dataset.effectDim = "true";
    const flipped = document.documentElement.dataset.flipX === "true";
    const transform = Object.hasOwn(transforms, effect.transform) ? transforms[effect.transform] : null;
    if (transform && !reducedMotion.matches) {
      const duration = Math.min(effect.durationMs, transform.duration);
      if (elapsed < duration) {
        const frames = effect.transform === "lean" && flipped
          ? transform.frames.map((frame) => ({ ...frame, rotate: `${-parseFloat(frame.rotate)}deg` }))
          : transform.frames;
        animations.push(shell.animate(frames, { duration, easing: "ease-in-out", delay: -elapsed }));
      }
    }
    if (!effect.overlays?.length) return;
    layer = document.createElement("div");
    layer.className = "pet-effect-overlays";
    layer.setAttribute("aria-hidden", "true");
    for (const item of effect.overlays) {
      if (!Object.hasOwn(overlays, item.kind)) continue;
      const overlay = overlays[item.kind];
      const anchor = item.anchor ?? (flipped && overlay.mirror ? { x: 1 - overlay.x, y: overlay.y } : overlay);
      const node = document.createElement("span");
      node.dataset.effectOverlay = item.kind;
      node.style.left = `${anchor.x * 100}%`;
      node.style.top = `${anchor.y * 100}%`;
      for (const glyph of overlay.glyphs) drawGlyph(node, glyph, elapsed);
      layer.appendChild(node);
    }
    shell.appendChild(layer);
  }

  return {
    refresh,
    setAccessory(next) {
      if (next === accessory) return;
      accessory = next;
      accessoryLayer?.remove();
      accessoryLayer = null;
      refresh();
    },
    show(next) {
      clear();
      effect = next;
      startedAt = now();
      refresh();
    },
    motionPreferenceChanged() {
      clear();
      refresh();
    },
  };
}

module.exports = { createPetEffectView };
