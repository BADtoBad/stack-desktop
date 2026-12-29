# Stack Studio

A local sound library for macOS. Find a transition, listen from any point in the waveform, and drag the sound into your timeline. Organize the same file in several collections without moving it on disk.

**1.0.47** · macOS 13 or later · Apple silicon and Intel · [macOS releases](https://github.com/BADtoBad/stack-desktop/releases) · [Build from source](#build-from-source) · [MCP setup](#connect-an-mcp-client)

![All sounds in light and dark themes, split diagonally across the orange playback waveform](docs/screenshots/all-sounds.jpg)

*The screenshots pair the light and dark themes with an orange accent. Select your theme in Settings.*

## Explore Studio Sounds

The release contains only the standard app. The screenshots show a sample library you can [build locally](#build-from-source). The **Demo** build starts in English on a fresh profile and adds 96 original stereo WAVs across 12 illustrated packs. The **Standard** build starts empty. Both builds use the same local library. The demo skips automatic import when folders, sounds or collections already exist.

![Stack Studio pack browser in light and dark themes with orange accents](docs/screenshots/packs.jpg)

1. Open **Packs** and choose **Aperture** to hear eight air sweeps and transitions.
2. Select **Film & Motion** to browse 32 sounds from two collections. Type `motion` and select **Motion** and **Whoosh** to narrow the list to eight sounds.
3. Clear the filters, choose **All sounds** and select **Loop**. Preview a Night Shift loop, then choose **Edit** to experiment with its tempo.

Already have a library? Generate **Studio Sounds** using the instructions below and select the generated directory with **Add folder**. This imports audio and covers. Automatic tags and nested collections are part of the fresh demo setup only.

## Preview before you place a sound

Click anywhere on a waveform to play from that point. Click again to jump without pausing. Use the play button to pause and resume. Click the filename to view details without changing playback. Switch between 64 one-shots and 32 loops in the demo, or narrow your own library by instrument, genre and tags.

![One Shot filter with 64 results and Deep Rush playing in orange](docs/screenshots/browser.jpg)

## Search a collection or the whole library

The first chip shows the search scope. Remove it to search across the library. Pick more than one suggested keyword to require all selected tags. Folder and collection names open their contents. The arrow beside each name expands the tree.

![Film and Motion search scope with Motion selected and related tags including Airy, Sweep and Whoosh](docs/screenshots/search.jpg)

Change the interface language under **Settings → Appearance → Interface language**. Names and tags keep their original spelling. Built-in English and Chinese search aliases help find sounds without renaming them.

## Edit a copy

Adjust tempo, pitch, gain and filters in the sample editor. Select a region to loop it, reverse the sound or normalize its level. Drag the edit into your DAW while keeping the original file intact.

![Night Shift percussion loop in the waveform editor with tempo, pitch, filter and gain controls](docs/screenshots/editor.jpg)

## Install on macOS

Extract the application archive and move **Stack Studio.app** to Applications. The local builds are ad hoc signed and have not been notarized by Apple. Check the source and the release checksums before opening a download.

To upgrade, quit the app and replace the application bundle. The local database lives in `~/Library/Application Support/studio.local.stackstudio/`. Back up this directory and your original audio files separately. Browser access is off by default.

## Connect an MCP client

The desktop bundle includes a local stdio server. This example enables search, metadata, collections and organization tools.

```toml
[mcp_servers.stack-studio]
command = "/Applications/Stack Studio.app/Contents/MacOS/stack-studio-mcp"
args = []
```

Add `--allow-audio` to the arguments only when you want the client to receive short audio previews. Use `organize_assets` with `preview=true` to inspect changes before applying a batch. Use `undo_batch` with the returned batch ID to undo its additions.

## Build from source

Use a Mac with Xcode Command Line Tools, Node.js 20 or later, npm, Python 3 and stable Rust.

```sh
npm ci
rustup target add aarch64-apple-darwin x86_64-apple-darwin
UNIVERSAL=1 bash scripts/package-studio.sh "$PWD/release/standard"
UNIVERSAL=1 WITH_DEMO=1 bash scripts/package-studio.sh "$PWD/release/demo"
```

Generate just the 12 packs, original artwork and catalog with `python3 scripts/studio-library.py "$PWD/release/Studio Sounds"`. The generator runs offline. Test a clean installation and a demo upgrade with the following command.

```sh
python3 scripts/test-clean-install.py "release/standard/Stack Studio.app" "release/demo/Stack Studio.app"
```

[Technical guide in Chinese](STUDIO.md) · [Release notes](RELEASE.md) · [MIT license](LICENSE)

Stack Studio is a macOS fork of [Stack Desktop 1.0.38](https://github.com/swendlcode/stack-desktop/tree/10c53399d3d60f0eb67eded0257b7421d07911ca) by swendlcode. It uses Tauri, React, Rust and SQLite. The screenshots use only sounds and cover art generated by this project.
