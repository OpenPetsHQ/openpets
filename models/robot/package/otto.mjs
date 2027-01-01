/** Everything about Otto that is a choice rather than a calculation. */

export const description = "A wind-up tin robot with a brass key in his back. Polite, curious, and out of breath by the end of the hour.";

/** Sizes are in logical pixels, at the pet's normal size on the desktop. */
export const framing = {
  width: 300,
  height: 276,
  foot: { x: 146, y: 232 },
  /** Logical pixels for one unit of the model. */
  scale: 146,
  ballRadius: 0.068,
  /** Where the ball lies in the model when he takes it and after he gives it. */
  pickup: [-0.203, 0.068, 0.274],
  release: [-0.203, 0.068, 0.434],
};

/** Resolution of the still pictures for each logical pixel. */
export const pixelsPerUnit = 3;

/** Degrees he turns to his left. Three quarters is his resting side: it shows both his face and his key. */
export const turned = { rest: -26, left: -62, right: 62 };

export const walks = ["walk", "carry"];

export const idle = [
  { name: "idle", weight: 6 },
  { name: "idle-look", weight: 2 },
  { name: "idle-dial", weight: 2 },
  { name: "idle-twitch", weight: 2 },
];

export const actions = {
  greet: { clip: "greet" },
  acknowledge: { clip: "nod" },
  celebrate: { clip: "celebrate" },
  error: { clip: "oops" },
  eat: { clip: "eat" },
  petted: { clip: "petted" },
  pickup: { clip: "ball-take" },
  release: { clip: "ball-give" },
};

export const activities = [
  { id: "robot-dance", displayName: "Robot dance" },
  { id: "head-spin", displayName: "Spin head" },
  { id: "march", displayName: "March" },
  { id: "polish", displayName: "Polish the dial" },
  { id: "topple", displayName: "Tip over" },
  { id: "scan", displayName: "Look for signals" },
  { id: "sit", displayName: "Sit and sing" },
  { id: "pirouette", displayName: "Pirouette" },
];

export const accessories = [
  { id: "headlamp", displayName: "Headlamp", parts: ["lamp", "lamp-light"], bones: ["lamp"], during: ["focusing"] },
  { id: "nightcap", displayName: "Nightcap", parts: ["cap"], bones: ["cap"], during: ["resting"] },
  { id: "bow-tie", displayName: "Bow tie", parts: ["bow"], bones: ["bow"] },
];

/** The moment of each animation that says best what it is, and what he wears in it. */
export const pictures = {
  idle: { at: 0.02 },
  "idle-look": { at: 0.3 },
  "idle-dial": { at: 0.35 },
  greet: { at: 0.3 },
  nod: { at: 0.35 },
  celebrate: { at: 0.27 },
  eat: { at: 0.72 },
  focus: { at: 0.5, wear: ["headlamp"] },
  sleep: { at: 0, wear: ["nightcap"] },
  "sleep-in": { at: 0.98, wear: ["nightcap"] },
  speak: { at: 0.28 },
  walk: { at: 0.25 },
  "walk-in": { at: 0.6 },
  "walk-out": { at: 0.95 },
  "ball-take": { at: 0.85 },
  "ball-give": { at: 0.7 },
  "robot-dance": { at: 0.15 },
  "head-spin": { at: 0.3 },
  march: { at: 0.28 },
  polish: { at: 0.3 },
  topple: { at: 0.42 },
  pirouette: { at: 0.52 },
};

/** What people can watch in the catalog before they install him. */
export const previews = {
  fps: 25,
  pixelsPerUnit: 2,
  clips: [
    { id: "idle", label: "Idle", group: "idle", animation: "idle" },
    { id: "wind-up", label: "Wind up", group: "actions", animation: "wind-up" },
    { id: "walk", label: "Walk", group: "movement", animation: "walk", yaw: turned.right },
    { id: "held", label: "Held", group: "movement", animation: "held" },
    { id: "greet", label: "Greet", group: "actions", animation: "greet" },
    { id: "focusing", label: "Focus", group: "actions", animation: "focus", wear: ["headlamp"] },
    { id: "petted", label: "Petted", group: "actions", animation: "petted" },
    { id: "celebrate", label: "Celebrate", group: "actions", animation: "celebrate" },
    { id: "resting", label: "Sleep", group: "actions", animation: "sleep", wear: ["nightcap"] },
    ...activities.map(({ id, displayName }) => ({ id, label: displayName, group: "tricks", animation: id })),
  ],
};
