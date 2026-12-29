import assert from "node:assert/strict";

import { calculatePetInteractiveShape, compactComposerGeometry, getBubbleMaxHeight, getEffectiveBubbleScale, getPetWindowPinnedLift, getPetWindowSpriteBottomInset, isRectangleContained } from "../../src/pets/pet-window-shape.js";
import { defaultPetWindowSize } from "../../src/platform/display.js";
import { calculateChatPanelBottom, defaultPetChatPanelLayout, expandedPetWindowSize } from "../../src/pets/default-pet-chat-geometry.js";

assert.equal(getPetWindowPinnedLift(false, 1.25), 0);
assert.equal(getPetWindowPinnedLift(true, 1.25), 70);
assert.equal(getPetWindowSpriteBottomInset(true, 1.25), 98);

// --- Collapsed Pet Interactive Shape ---

{
  const shapeInfo = calculatePetInteractiveShape({
    windowWidth: defaultPetWindowSize.width,
    windowHeight: defaultPetWindowSize.height,
    spriteWidth: 32,
    spriteHeight: 32,
    scale: 3,
    hasBubble: false,
    isExpanded: false,
  });

  assert.equal(shapeInfo.shape.length, 1);
  assert.equal(shapeInfo.chatPanel, undefined);
  assert.ok(shapeInfo.petHitbox.width > 0);
  assert.ok(shapeInfo.petHitbox.height > 0);
  assert.ok(isRectangleContained(shapeInfo.companionLauncher, shapeInfo.petHitbox));
}

// --- Collapsed Pet with Bubble ---

{
  const shapeWithBubble = calculatePetInteractiveShape({
    windowWidth: defaultPetWindowSize.width,
    windowHeight: defaultPetWindowSize.height,
    spriteWidth: 32,
    spriteHeight: 32,
    scale: 3,
    hasBubble: true,
    isExpanded: false,
  });

  assert.equal(shapeWithBubble.shape.length, 2);
  assert.equal(shapeWithBubble.chatPanel, undefined);
}

// --- Expanded Pet Interactive Shape (with In-Pet Attached Chat Panel) ---

{
  const expandedShapeInfo = calculatePetInteractiveShape({
    windowWidth: expandedPetWindowSize.width,
    windowHeight: expandedPetWindowSize.height,
    spriteWidth: 32,
    spriteHeight: 32,
    scale: 3,
    hasBubble: false,
    isExpanded: true,
    panelWidth: defaultPetChatPanelLayout.width,
    panelHeight: defaultPetChatPanelLayout.height,
    panelTop: defaultPetChatPanelLayout.top,
  });

  // Should include both pet hitbox and chat panel
  assert.equal(expandedShapeInfo.shape.length, 2);
  assert.notEqual(expandedShapeInfo.chatPanel, undefined);
  assert.equal(expandedShapeInfo.chatPanel?.width, defaultPetChatPanelLayout.width);
  assert.equal(expandedShapeInfo.chatPanel?.height, defaultPetChatPanelLayout.height);
  assert.equal(expandedShapeInfo.chatPanel?.y, defaultPetChatPanelLayout.top);

  // Chat panel should be centered in the expanded window
  const expectedPanelX = Math.round((expandedPetWindowSize.width - defaultPetChatPanelLayout.width) / 2);
  assert.equal(expandedShapeInfo.chatPanel?.x, expectedPanelX);

  // Pet hitbox remains anchored at the bottom
  assert.ok(expandedShapeInfo.petHitbox.y > (expandedShapeInfo.chatPanel?.y ?? 0));
}

// --- Expanded Pet Interactive Shape (Bottom-Anchored Upward Growth) ---

{
  const scaledHeight = 32 * 3; // 96px
  const petBottom = 22;
  const expectedPanelBottom = calculateChatPanelBottom(scaledHeight, petBottom, defaultPetChatPanelLayout.gap);

  for (const panelHeight of [defaultPetChatPanelLayout.minHeight, 350, defaultPetChatPanelLayout.maxHeight]) {
    const shapeInfo = calculatePetInteractiveShape({
      windowWidth: expandedPetWindowSize.width,
      windowHeight: expandedPetWindowSize.height,
      spriteWidth: 32,
      spriteHeight: 32,
      scale: 3,
      hasBubble: true, // Should be suppressed when isExpanded: true
      isExpanded: true,
      panelWidth: defaultPetChatPanelLayout.width,
      panelHeight,
    });

    assert.equal(shapeInfo.shape.length, 2, "shape must contain pet hitbox and chat panel only (no bubble)");
    assert.notEqual(shapeInfo.chatPanel, undefined);
    assert.equal(shapeInfo.chatPanel?.width, defaultPetChatPanelLayout.width);
    assert.equal(shapeInfo.chatPanel?.height, panelHeight);

    // Invariant: The panel bottom edge is anchored exactly above the pet sprite
    assert.equal(shapeInfo.chatPanel!.y + shapeInfo.chatPanel!.height, expandedPetWindowSize.height - expectedPanelBottom);

    // Gap between top of pet sprite and bottom of chat panel is exactly 10px
    const petSpriteTop = expandedPetWindowSize.height - petBottom - scaledHeight;
    const panelBottomEdge = shapeInfo.chatPanel!.y + shapeInfo.chatPanel!.height;
    assert.equal(petSpriteTop - panelBottomEdge, defaultPetChatPanelLayout.gap);
  }
}

// --- Compact composer input shape ---

{
  const compactShapeInfo = calculatePetInteractiveShape({
    windowWidth: defaultPetWindowSize.width,
    windowHeight: defaultPetWindowSize.height,
    spriteWidth: 32,
    spriteHeight: 32,
    scale: 3,
    hasBubble: false,
    isExpanded: false,
    isCompactOpen: true,
  });

  assert.equal(compactShapeInfo.shape.length, 2, "open compact chat adds a second input region");
  assert.notEqual(compactShapeInfo.compactComposer, undefined);
  const composer = compactShapeInfo.compactComposer!;
  assert.equal(composer.width, compactComposerGeometry.maxWidth);
  assert.equal(composer.height, compactComposerGeometry.maxHeight);
  const expectedComposerY = defaultPetWindowSize.height - Math.ceil(22 + 32 * 3 + compactComposerGeometry.bottomGap) - compactComposerGeometry.maxHeight;
  assert.equal(composer.y, expectedComposerY, "the input mask follows the composer's absolute bottom anchor");

  const contentX = composer.x + compactComposerGeometry.borderWidth;
  const contentWidth = composer.width - compactComposerGeometry.borderWidth * 2;
  const header = {
    x: contentX,
    y: composer.y + compactComposerGeometry.borderWidth,
    width: contentWidth,
    height: compactComposerGeometry.headerHeight,
  };
  const error = {
    x: contentX,
    y: header.y + header.height + compactComposerGeometry.gap,
    width: contentWidth,
    height: compactComposerGeometry.errorMaxHeight,
  };
  const form = {
    x: contentX,
    y: error.y + error.height + compactComposerGeometry.gap,
    width: contentWidth,
    height: compactComposerGeometry.textareaMaxHeight,
  };
  const textarea = { ...form, width: form.width - compactComposerGeometry.controlHeight - 5 };
  const controls = {
    x: textarea.x + textarea.width + 5,
    y: form.y + form.height - compactComposerGeometry.controlHeight,
    width: compactComposerGeometry.controlHeight,
    height: compactComposerGeometry.controlHeight,
  };

  for (const [name, part] of Object.entries({ header, error, textarea, controls })) {
    assert.ok(isRectangleContained(part, composer), `${name} must remain clickable inside the compact shape`);
  }
}

// --- Collapsed Pet with Pinned HUD ---

{
  const shapeWithPinned = calculatePetInteractiveShape({
    windowWidth: defaultPetWindowSize.width,
    windowHeight: defaultPetWindowSize.height,
    spriteWidth: 32,
    spriteHeight: 32,
    scale: 1,
    hasBubble: false,
    hasPinned: true,
    hudScale: 1.4,
    isExpanded: false,
  });

  assert.equal(shapeWithPinned.shape.length, 2, "pinned HUD adds an interactive HUD region");
  const hudRect = shapeWithPinned.shape[1];
  assert.ok(hudRect.width > 0 && hudRect.width <= defaultPetWindowSize.width);
  assert.ok(hudRect.height > 0);
  assert.equal(hudRect.y + hudRect.height, defaultPetWindowSize.height);
}

// --- Speech bubble scale ---
// Contract: a larger bubble never spills outside the pet window, never ends up
// smaller than the default, and the Linux input shape grows with it so the
// bubble stays clickable.
{
  const { width, height } = defaultPetWindowSize;
  assert.equal(getEffectiveBubbleScale(0.85, width, height, 200), 0.85, "smaller sizes are honored as-is");
  assert.equal(getEffectiveBubbleScale(1.2, width, height, 186), 1.2, "room above a medium pet allows Large");
  assert.equal(getEffectiveBubbleScale(1.4, width, height, 240), 1.15, "a taller pet caps Huge to what fits above it");
  assert.equal(getEffectiveBubbleScale(1.4, width, height, 400), 1, "no room keeps the default size");

  const shapeFor = (bubbleScale: number) => calculatePetInteractiveShape({
    windowWidth: width,
    windowHeight: height,
    spriteWidth: 192,
    spriteHeight: 208,
    scale: 0.75,
    hasBubble: true,
    bubbleScale,
  }).shape.at(-1)!;
  const normal = shapeFor(1);
  const large = shapeFor(1.2);
  assert.ok(large.height > normal.height, "a larger bubble gets a larger input region");
  assert.ok(large.y >= 0, "the bubble region stays inside the window");
  assert.equal(large.y + large.height, normal.y + normal.height, "the bubble grows upward from the same anchor");

  // Media previews use a taller box (`.bubble.has-media`, up to 224px), so
  // Huge must be capped harder for them or the preview is cut off.
  const mediaBubbleHeight = 224;
  const bubbleBottom = 186;
  // Larger text gets a taller bubble; its top must stay clickable on Linux.
  const largeText = calculatePetInteractiveShape({
    windowWidth: width,
    windowHeight: height,
    spriteWidth: 96,
    spriteHeight: 96,
    scale: 1,
    hasBubble: true,
    hasPinned: false,
    hudScale: 1,
    bubbleScale: 1,
    bubbleTextScale: 1.3,
  });
  assert.ok(largeText.shape.some((rect) => rect.height >= getBubbleMaxHeight(false, 1.3)), "the hit shape covers the tallest large-text bubble");
  assert.equal(getEffectiveBubbleScale(1.4, width, height, 240, false, 1.3), 1, "large text takes the room a larger bubble would need");

  const mediaScale = getEffectiveBubbleScale(1.4, width, height, bubbleBottom, true);
  assert.ok(mediaScale * mediaBubbleHeight <= height - bubbleBottom, "an enlarged media bubble still fits above the pet");
  const mediaShape = calculatePetInteractiveShape({
    windowWidth: width,
    windowHeight: height,
    spriteWidth: 192,
    spriteHeight: 208,
    scale: 0.75,
    hasBubble: true,
    bubbleScale: 1,
    bubbleHasMedia: true,
  }).shape.at(-1)!;
  assert.ok(mediaShape.height >= mediaBubbleHeight, "the whole media bubble stays clickable");
  const reviewableShape = calculatePetInteractiveShape({
    windowWidth: width, windowHeight: height, spriteWidth: 192, spriteHeight: 208,
    scale: 0.75, hasBubble: true, bubbleIsReviewable: true,
  }).shape.at(-1)!;
  assert.ok(reviewableShape.height > normal.height, "reviewable prompts get a taller input region");
  assert.ok(reviewableShape.y >= 0 && reviewableShape.y + reviewableShape.height <= height, "the input region stays inside the window");
}

// Measured pinned HUD lift moves the Linux pet hitbox and expands the HUD click region.
{
  const basePinned = calculatePetInteractiveShape({
    windowWidth: defaultPetWindowSize.width,
    windowHeight: defaultPetWindowSize.height,
    spriteWidth: 32,
    spriteHeight: 32,
    scale: 3,
    hasBubble: false,
    hasPinned: true,
    hudScale: 1,
  });
  const tallPinned = calculatePetInteractiveShape({
    windowWidth: defaultPetWindowSize.width,
    windowHeight: defaultPetWindowSize.height,
    spriteWidth: 32,
    spriteHeight: 32,
    scale: 3,
    hasBubble: false,
    hasPinned: true,
    hudScale: 1,
    measuredPinnedLift: 110,
    measuredPinnedHudHeight: 104,
  });
  assert.ok(tallPinned.petHitbox.y < basePinned.petHitbox.y, "measured HUD lift raises the Linux pet hitbox");
  const tallHudRect = tallPinned.shape[1]!;
  assert.ok(tallHudRect.height >= 104, "measured HUD height keeps the taller pinned HUD clickable");
}

// Linux clips everything outside the shape, so signs above the pet need room while they show.
{
  const pet = {
    windowWidth: defaultPetWindowSize.width,
    windowHeight: defaultPetWindowSize.height,
    spriteWidth: 192,
    spriteHeight: 208,
    scale: 0.75,
    hasBubble: false,
  };
  const calm = calculatePetInteractiveShape(pet);
  assert.equal(calm.shape.length, 1, "a calm pet does not block clicks around it");
  // Next to a speech bubble, signs draw beside the pet, outside its own box.
  const signArea = { x: 20, y: 60, width: 300, height: 260 };
  const loved = calculatePetInteractiveShape({ ...pet, signArea });
  assert.ok(loved.shape.some((rect) => isRectangleContained(signArea, rect)));
  const oversized = calculatePetInteractiveShape({ ...pet, signArea: { x: -500, y: -500, width: 5_000, height: 5_000 } });
  const window = { x: 0, y: 0, width: pet.windowWidth, height: pet.windowHeight };
  assert.ok(oversized.shape.every((rect) => isRectangleContained(rect, window)), "the region stays inside the window");
}

// The renderer rests bubbles and chats on the pet's head, so the clickable region must follow them.
{
  const pet = {
    windowWidth: defaultPetWindowSize.width,
    windowHeight: defaultPetWindowSize.height,
    spriteWidth: 192,
    spriteHeight: 208,
    scale: 0.5,
    hasBubble: false,
  };
  const measuredOverlayBottom = 60;
  for (const open of [{ hasBubble: true }, { isCompactOpen: true }, { isExpanded: true, panelHeight: 300 }]) {
    const overlay = calculatePetInteractiveShape({ ...pet, ...open, measuredOverlayBottom }).shape.at(-1)!;
    assert.equal(overlay.y + overlay.height, pet.windowHeight - measuredOverlayBottom);
  }
  const bubble = calculatePetInteractiveShape({ ...pet, hasBubble: true, measuredOverlayBottom }).shape.at(-1)!;
  assert.equal(bubble.height, getBubbleMaxHeight(false), "the tallest bubble stays clickable");
}

console.log("pet-window-shape tests passed.");
