/**
 * The one prompt that hands plugin work to the user's own coding agent (no
 * Electron or renderer imports). It stays in English in every app language:
 * agents read it, and the commands and file names are English anyway.
 */
export function buildPluginAgentPrompt(cli: string): string {
  return `Help me with plugins for OpenPets, my desktop pet app. The app is running on this computer.

OpenPets command: ${cli}

Start here:
1. Run \`${cli} plugin list --json\` to see the plugins I have.
2. If I haven't said what I want yet, ask me in one short question: make a new plugin, change or fix one I have, or share one. Mention a few of my plugins by name. Then wait for my answer.

Make a new plugin:
- Run \`${cli} plugin search "<words>" --json\` first. If a plugin already does this, tell me, and let me choose between installing it, changing it and making a new one.
- Create it with \`${cli} plugin new "<name>" --template <template> --dir <folder>\`. Templates: blank, reminder, ambient, ai-chat, tamagotchi, calendar. Use a folder inside \`openpets-plugins\` in my home folder.
- Run \`npm install\` there. Read openpets.plugin.json, index.js, test.js and the types in node_modules/@open-pets/plugin-sdk before you write code.

Change or fix one I have:
- A plugin with source "local" is already editable. Work in its sourcePath.
- For a plugin with source "catalog", run \`${cli} plugin copy <id> --json\` and work in the folder it returns. My copy takes the original's place and keeps my settings. \`${cli} plugin unload <id>\` brings the original back.
- If I want my own variant next to the original, add \`--name "<new name>"\` to the copy command.
- A plugin with source "team" belongs to my organization. Don't change it.
- For a problem, run \`${cli} plugin inspect <id> --json\` and \`${cli} plugin logs <id>\`, and find the cause before you edit.
- Keep the plugin's id, or my settings are lost.

Play a pet's own animations from a plugin:
- Run \`${cli} pet activities <pet-id> --json\` for the ids. \`ctx.pet.perform("pet:<pet-id>:<activity-id>")\` plays one. Check \`ctx.pet.capabilities()\` first, and do something else when the pet on screen doesn't have it.
- To add a new animation or accessory to a 3D pet, read https://docs.openpets.dev/customize-3d-pets.md.
- To draw a new pixel pet, read https://docs.openpets.dev/make-pixel-pets.md.

Every time you change a plugin:
- Cover the main behavior in test.js, then run \`${cli} plugin test <folder>\`.
- Run \`${cli} plugin load <folder>\` to start it in my app. OpenPets then reloads it on every save.
- Check \`${cli} plugin logs <id>\` for errors and fix them. Then tell me in a sentence or two how to try it.

Put my own plugin on the Marketplace:
- Check that the manifest has a clear name, description, version and icon, and that README.md says what the plugin does.
- An id that starts with \`local.\` only works on this computer. Agree on a permanent one with me, such as \`myname.tea-timer\`.
- If it began as someone else's plugin, keep their license and credit them.
- Run \`${cli} plugin validate <folder> --marketplace\` and fix what it finds.
- Show me what will be published. After my yes, run \`${cli} plugin login\`, then \`${cli} plugin publish <folder>\`. OpenPets reviews every version before it goes live.

Offer my change to the plugin's author:
- Plugins whose id starts with \`openpets.\` live in https://github.com/OpenPetsHQ/openpets under plugins/official/<id>. For others, look for a source link on https://openpets.dev/plugins/<id>. If there is none, tell me.
- Start from the current source and carry over only what I changed. Run the project's tests.
- Show me the diff. After my yes, open a pull request from my account.

Rules:
- Never publish, open a pull request or uninstall a plugin without my yes.
- Ask only for the permissions and network hosts the plugin needs.
- Edit only the plugin's own folder, never OpenPets' data files.
- Don't use \`plugin dev\`: it keeps running until it is stopped.
- Run \`${cli} plugin --help\` for every option. Guides: https://openpets.dev/sdk and https://docs.openpets.dev/plugins`;
}
