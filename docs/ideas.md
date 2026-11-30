# Future Ideas

A parking lot for product ideas we want to come back to. Nothing here is
committed, scheduled, or designed in detail. When an idea is picked up, give it a
real spec (or a section in the owning doc) and remove it from this page.

## Priorities: what is worth building

The north star: **OpenPets is a companion that lives with you while you work.**
An idea earns its place if it makes the pet feel more alive, more personal, or
more trustworthy on your desktop. Ideas that turn OpenPets into a productivity
suite, a game platform, or a per-OS gadget collection dilute that and cost a lot
to maintain.

**Build next** (high value, fits the core, realistic scope):

- **Care, rebuilt**: hearts, the reunion, petting, click-to-feed, and the
  journal. This is the emotional core. Full plan in [care.md](care.md).
- **Quiet and presence**: pets rest while the screen is locked or off, and
  bubbles hold in full-screen apps. Cheap, and it is what makes an always-on pet
  acceptable to keep running.
- **Pet trash**: restorable deletion that keeps hearts and care data. Small,
  and required once bond means something.
- **Animated GIF/WebP import**: the shortest path from "I like this" to "my own
  pet". Motion already uses animated WebP.
- **Published performance numbers**: cheap trust signal; people's first worry
  about a desktop pet is battery and CPU.

**Build later** (good, but after the core or blocked on platform work):

- **Self-care and agent links** in care: needs the cross-plugin event decision
  (see [care.md](care.md)).
- **A global quick-add shortcut** for reminders: real value, small. The rest of
  the "Today" view waits until the plugins it would aggregate are solid.
- **Drag upward to dangle / jump**: cheap delight, after care's interaction
  primitives land.
- **Microsoft Store listing** and **SEO content**: distribution, independent of
  product work; do when there is time.
- **Walking on the taskbar / Dock**: the classic desktop-pet fantasy, but the
  Dock's geometry isn't exposed and each OS differs. Prove the bottom-of-screen
  walk first.
- **Call detection** for quiet mode: valuable, but reliable detection per OS is
  hard. Lock and full-screen come first.

**Not now** (parked, revisit only with a strong reason):

- **Quest, the idle RPG**: a whole second product (content, balance, a separate
  window). It competes with care for the same attention. Its one great idea,
  hats on your pet, is delivered by care's accessories.
- **Habit tracker and "time left"**: generic productivity widgets other apps do
  better; they don't need a pet.
- **macOS notch and Windows tray glance surfaces**: platform-specific UI to
  maintain for a "Today" view that doesn't exist yet.
- **Paid licence model**: a business decision that depends on what the open
  project wants to be. Don't let it shape features now.
- **Pinch to resize**: the Size menu already covers it.

## Care, rebuilt

Moved to its own plan: [care.md](care.md).

## Quest: an idle RPG starring your pets

- Pets level up while you work. Fights play themselves; no active play required.
- A chain of themed regions with a boss at the end of each, and an endless mode
  after the last one. Example region set: Mushroom Meadow, Foxfire Wood, Bone
  Crypt, Tusk Warcamp, Frozen Halls, Mossy Mire, Pumpkin Hollow, Ember Pit,
  Sunken Reef, Dune Ruins, Sky Isles, Starfall Void.
- Gold accumulates while you work. Pets can occasionally hold up a coin on the
  desktop to show their savings.
- **Every boss drops a hat** that the pet wears on the desktop. Outfits are
  creator-owned per pet, so hats would use the same accessory overlay as care's
  10-heart reward (see [care.md](care.md)).
- Runs in its own window and costs almost nothing when that window is covered or
  closed.
- Open questions: what gold buys (treats, toys, outfits?), whether care or bond
  affects Quest, and whether agent-task completion should grant progress.

## Today: a light daily toolkit

- A "Today" view combining focus timer, water tracking, tasks, reminders, and
  routines. Several of these already exist as separate plugins (Focus Buddy,
  Water Reminder, Quick Reminders, Day Routine); the idea is one glanceable
  surface over them.
- A global shortcut to add a task or reminder from any app.
- **Habit tracker**: each completed day is a bead on a pegboard, and the pet's
  portrait fills in as the streak grows. Pets cheer when you hit a streak.
- **Time left**: how far through the day, week, month, and year you are.

## Glance surfaces

- **macOS notch**: hovering the notch drops down the Today view. Pets can nap in
  the notch area and react to things like charging starting, a call starting, or
  the Mac running hot.
- **Windows tray**: a tray icon opens the same compact Today glance.

## Quiet and presence modes

- Speech bubbles and chimes hold automatically during calls.
- Explicit Do Not Disturb, Away, and Focusing modes. During focus, pets stop
  wandering and stay calm.
- Pets rest while the screen is off, locked, or showing the screen saver, then
  carry on where they were.

## Pet behaviour and polish

- **Walking surfaces**: on macOS pets walk the Dock and the menu bar. On Windows
  they walk the taskbar. On Linux, the bottom of the screen.
- **Richer direct interactions**: click, drag, hover, right-click, pinch to
  resize, and drag upward to make the pet jump or dangle.
- **Animated GIF and WebP pets** imported directly, alongside Codex packages.
- **Pet trash**: deleted pets go to a restorable trash, including their care and
  bond data.
- Publish clear performance numbers (CPU use with N idle or walking pets) as a
  trust signal.

## Distribution and business ideas

- A Microsoft Store listing in addition to the direct installer.
- A paid licence model to consider: a free trial with everything included and
  no account, then a one-time purchase, a few machines per licence, updates
  included.
- SEO/blog content: best desktop pets per OS, making your own pet, "are desktop
  pets safe", "do desktop pets slow your computer", Linux desktop pets.
