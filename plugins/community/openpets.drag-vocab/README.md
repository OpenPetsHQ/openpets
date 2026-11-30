# OpenPets Drag Vocab

An [OpenPets](https://github.com/open-pets/openpets) plugin that provides instant dictionary definitions and translations when you drag and drop text onto your pet!

## Features

- **Instant Translation & Definition:** Select any text on your screen, drag it, and drop it on your pet to get a quick definition and translation.
- **Anki Integration:** Optionally connect to your local Anki application (via AnkiConnect) to easily save translated words directly to an Anki deck for flashcard review.
- **Debounced Drops:** Smart coalescing ensures that even if your OS fires multiple drop events, you only get one clean result bubble.
- **Configurable Language:** Set your preferred target translation language directly from the OpenPets plugin settings UI.

## Installation

1. Open the OpenPets Desktop App.
2. Go to the Community Plugins list and install **Vocabulary Drag & Drop**.
3. Enable the plugin in the settings.
4. (Optional) Configure your preferred target language in the plugin's configuration page.
5. (Optional) Select `anki` as your integration provider and provide a deck name to save cards to Anki.

## Usage

Highlight text in an application and drag it over a companion. The plugin shows
the first word's translation and definition in a bubble, without requiring an AI
provider. If connected to Anki, **Add to Anki** saves the flashcard. The local
v2 source requires OpenPets v5 and SDK4; no coding-reaction artwork is required.

## Required Permissions

This plugin requires the following permissions to function:
- `pet:speak` - To notify you of any errors.
- `pet:drop` - To read the text you drag and drop onto the pet.
- `network` - To fetch definitions (DictionaryAPI) and translations (Google Translate).
- `network:local` - To communicate with your local Anki instance.
- `network:write` - To create flashcards in Anki.
- `events` - To listen to the drop events.
- `pet:interact` - To allow dismissing the bubble via the "Close" button.

## License

MIT
