# Pinned Tabs & Groups

[日本語](README.ja.md)

Arc- and Dia-style pinned tabs for Chrome. Turn the sites you use every day into pins, and they get a reserved seat in your browser, apart from your temporary tabs. They stay put like bookmarks, even when you close them, and you work in them like tabs.

- Close a pin with `Cmd+W` and it stays in the same place, suspended. Select it to open the page again
- Pins you haven't used for 30 minutes are suspended automatically to free up memory. Text you were typing and the scroll position come back when you select them
- When Chrome starts, pins stay suspended and load nothing until you select them
- The extension never connects to the network

Requires Chrome 150 or later. Tested with Chrome 159. Nothing in it depends on the operating system, so it is meant to work in Chrome on macOS, Windows, and Linux, but it has not been tested on Windows.

The extension is in Japanese if Chrome is set to Japanese, and in English otherwise.

Shortcuts in this document are for macOS. On Windows and Linux, use `Ctrl` instead of `Cmd`.

## Installation

1. Open the [Chrome Web Store](https://chromewebstore.google.com/detail/pinned-tabs-groups/mfmphflpfellblbjengclbbmpdlmendc) and click "Add to Chrome"
2. Click the puzzle piece in the toolbar, find "Pinned Tabs & Groups", and pin it
3. Open `chrome://settings/onStartup` and choose "Continue where you left off"

Other startup settings work too, but each time Chrome starts, another copy of the same group is added to Chrome's saved tab groups.

Tabs that are already pinned in Chrome when you install the extension become pins automatically.

Chrome installs new versions automatically.

### Loading from source

Use this to try changes that are not in the store yet, or to make your own.

1. Put this repository somewhere you won't move it
2. Open `chrome://extensions` and turn on "Developer mode" in the top right corner. Leave it on. If you turn it off, the extension will be disabled the next time it is reloaded
3. Choose "Load unpacked" and select the `extension` folder

After you update the repository, click the reload button of "Pinned Tabs & Groups" on the same page. Your pins stay as they are, including the ones that are open.

Chrome treats this as a different extension from the one in the store, so your pins don't carry over. To switch, remove the old one by following "[Before you disable or remove the extension](#before-you-disable-or-remove-the-extension)", then import your pins into the new one and choose "Replace current". With "Add to current", the names you gave to pinned tabs and your settings are not carried over. Groups that were open in the old one stay below the "────" tab, so close them if you don't need them. Don't use both extensions at the same time.

## Usage

There are three places for pins. All of them are at the start of the tab strip, and a divider tab named "────" follows the last pin. Everything after the divider is a regular tab.

| Place | To add | To remove |
|---|---|---|
| Pinned tabs | Right-click a tab and choose Chrome's "Pin" | "Unpin" |
| Pinned groups | Click the toolbar icon and choose "New pinned group from this tab", or "Pin group" for a group you already have. After that, drag tabs into the group | Drag the tab past the divider, or choose "Remove from pins" from `⋯` in the toolbar popup |
| Ungrouped | Drag a tab before the divider, or click the toolbar icon and choose "Add this tab to pins" | Drag the tab past the divider |

Tabs opened from links in a pin don't become pins. They open right after the divider.

Each group in the popup shows how many of its pins are loaded: `2/12` means 2 of 12 pins are loaded and using memory.

If the list in the popup gets long, click a group's name to fold it. It stays folded the next time you open the popup. This does not collapse the group in the tab strip.

The `⋯` button in the popup also has these:

- **Edit:** Change the name and URL of a pin. The tab shows this name while it is suspended on a placeholder page. While the page is open, the tab shows the site's own title
- **Use current page as pinned page:** Make the page you are on the one that opens when you select the pin
- **Never suspend automatically:** For sites whose notifications you want, such as Slack. These pins are still suspended when you close them and when Chrome starts, so you won't get notifications until you open them once

### Right-click menu of a tab

You can also right-click a tab and choose "Pinned Tabs & Groups".

- **Add to pins / Remove from pins:** Turns a regular tab into a pin, and a pin into a regular tab
- **Pin group / Unpin group:** Works on the group the tab is in
- **Add to new pinned group…:** Asks for a name and creates a pinned group
- **Edit pin name and URL…:** Opens the pin for editing
- **Use current page as pinned page:** Makes the page you are on the one that opens when you select the pin

If you select several tabs before you right-click, "Add to pins / Remove from pins" and "Add to new pinned group…" work on all of them. Every tab shows the same items because Chrome doesn't let extensions change them for each tab.

### Closing all regular tabs

"Close all regular tabs" in the popup closes every tab in the current window that is neither a pin nor pinned in Chrome. It shows the number of tabs and asks before it closes them.

- Tabs in groups that are not pinned groups are closed too.
- Chrome may ask you to confirm if a page has unsaved changes.
- Press `Cmd+Shift+T` to bring the tabs back one at a time.

#### Closing old tabs automatically

Turn this on in "Settings" to close regular tabs you haven't viewed for 12 hours. You can change the time. It is off at first, and before you turn it on, you see how many tabs will be closed right away.

- Pins, pinned tabs, tabs on screen, and tabs playing sound are never closed. Tabs in groups that are not pinned groups are closed.
- Time away from your computer, such as nights and weekends, also counts. For some tabs, the count starts over when you restart Chrome.
- The next time you open the popup, it tells you how many tabs were closed. `Cmd+Shift+T` brings back only the last 25. Open older ones from Chrome's history.
- **You may lose unsaved work.** Text in ordinary input fields is still there when you bring a tab back. Text in document editors and the like is lost unless the site saves it automatically.

### Keyboard shortcuts

These actions can have a shortcut. The suggested keys for closing regular tabs, pinning, and copying the URL are the ones Arc uses.

| Action | Suggested key | Set by default |
|---|---|---|
| Close all regular tabs | `Cmd+Shift+K` | Yes. It asks before it closes them, and `Enter` confirms |
| Add to pins / Remove from pins | `Cmd+D` | No. Chrome uses it for bookmarks |
| Return to pinned page | `Cmd+Shift+H` | No. On macOS, Chrome uses it to open your home page |
| Copy the URL of this tab | `Cmd+Shift+C` | No. Chrome uses it to inspect elements |
| Copy this tab as a Markdown link | `Ctrl+Shift+C` on macOS, `Alt+Shift+C` on Windows and Linux | No |
| Switch to a recently used tab | `Ctrl+Q`, or `Ctrl+Shift+Q` to go backward | Yes. You can change it to `Ctrl+Tab`. See below |

To set or change a key, open "Settings" in the popup and click "Open Chrome's shortcut page". Keys you set there take priority over Chrome's own.

If an action marked "Yes" has no key, another extension was already using it. Set one on the same page.

"Return to pinned page" takes the pin you are viewing back to the page you pinned. Chrome's Back button takes you to where you were.

#### Switch between recently used tabs

Hold `Ctrl` and press `Q` to see your loaded tabs side by side as icons with names, most recently used first. Press `Q` again to move to the next one, and release `Ctrl` to switch. Press it once quickly to go back to the tab you used last, or press `Esc` to cancel. Suspended pins are not in the list.

- **To use `Ctrl+Tab` as in Arc and Dia,** follow the steps under "Use Ctrl+Tab to switch between recent tabs" in "Settings". You only do this once. It's needed because Chrome's shortcut page doesn't accept this key. Chrome doesn't document this method, so it may stop working someday.
- **On some pages it switches without showing the list,** such as `chrome://` pages, the Chrome Web Store, and while you're typing in the address bar. Keep holding `Ctrl` and press the key again within a second. The list then appears on the page you moved to, and you can keep choosing from there.
- **On a few sites with strict security settings,** the list shows titles without icons.
- **On macOS, the key is still `Ctrl`, not `Cmd`.** `Cmd+Q` quits Chrome.
- **On Windows,** pressing `Esc` while you hold `Ctrl` opens the Start menu. Click outside the list to cancel instead.

### Undo

If you remove a pin by mistake, choose "Undo" in the popup. You can undo only the last change, and only until you quit Chrome.

### Settings

"Settings" in the popup lets you change how long to wait before pins are suspended, choose whether old tabs are closed automatically, see your keyboard shortcuts, and export or import your configuration.

Each computer has its own configuration. To move it to another computer, or to change many names or the order at once, use the exported JSON file. The format is described in [chapter 6 of the design document](docs/design.md#6-データ) (in Japanese).

**All your pins are lost when you remove the extension.** Export them from time to time.

### Moving from Arc or Dia

In "Settings", click "Choose a file to import" and select one of these files. You can then pick which spaces or profiles to import.

- **Arc:** `StorableSidebar.json`. It is still on your computer even though Arc has been discontinued.
  - macOS: `~/Library/Application Support/Arc/StorableSidebar.json`. In the file dialog, press `⇧⌘G` and paste this path
  - Windows: `LocalCache\Local\Arc` inside the folder starting with `TheBrowserCompany.Arc` in `%LOCALAPPDATA%\Packages` (not tested yet)
- **Dia:** the Markdown file saved with "Export profiles, groups and tabs".

Favorites become pinned tabs, and folders and groups become pinned groups. A folder inside a folder becomes its own group, named "Outer / Inner". Temporary tabs in Arc are not imported.

The Dia file has no page titles, so pins are named by URL at first. Each one gets the page title when you open it for the first time.

## Before you disable or remove the extension

1. Export your configuration in "Settings"
2. On the same page, click "Restore all pinned pages" and wait until it finishes
3. Disable or remove the extension in `chrome://extensions`
4. If the "────" tab is still there, close it

If you skip step 2, the tabs of suspended pins will close or stop opening.

## Good to know

- **Chrome's pinned tabs need `Cmd+W` twice.** Chrome shows a confirmation the first time, and extensions can't change that. Pins in pinned groups and ungrouped pins close with one press.
- **When you close the last tab of a pinned group,** Chrome asks whether to delete the group. The pin stays even if you agree.
- **Pins live in one window.** Tabs pinned in other windows disappear when you close them, as usual in Chrome. If you move a pinned group to another window, the other pins follow.
- **Some sites look signed out right after you open them.** Opening a suspended pin counts as following a link from another site, so some cookies (`SameSite=Strict`) are not sent with the first request. It goes away when you move to another page of the site.
- **Chrome's saved tab groups may collect duplicates,** for example when you close the window with your pins and they are created again in another one. Extensions can't delete them, so remove them yourself if they bother you.
- **The same groups may appear on your other computers.** Chrome itself can sync tab groups when sync is on. We haven't seen this happen so far.
- **To pin local files (`file:`),** turn on "Allow access to file URLs" on the details page of "Pinned Tabs & Groups" in `chrome://extensions`.
- It doesn't work in Incognito windows.
- **You can't switch between profiles yet.** Each Chrome profile has its own pins.

## Privacy

The extension's own security policy (CSP) blocks all network access from the extension. Your pins and settings are stored only in the Chrome you use. The extension doesn't read the contents of the pages you visit. It touches a page only to show the list of recently used tabs when you press the shortcut. See the [privacy policy](PRIVACY.md) for details.

| Permission | Used to |
|---|---|
| `tabs` | Read the URLs and titles of tabs |
| `tabGroups` | Create tab groups and set their names and colors |
| `storage` | Save your pins and settings |
| `alarms` | Look once a minute for unused pins and, if you turn it on, for regular tabs you haven't viewed |
| `favicon` | Show site icons on suspended pins |
| `contextMenus` | Add items to the right-click menu of tabs |
| `activeTab`, `scripting` | Show the list of recently used tabs on the current page when you press the shortcut |

## Development

The extension is written in plain JavaScript, with no build step and no runtime libraries. The checks and tests need Node.js.

```sh
npm install           # Once. Installs oxlint and TypeScript (for type checking only)
npm run lint          # oxlint
npm run typecheck     # Type-checks the JavaScript
npm test              # Unit tests
npm run e2e:install   # Once. Downloads Chrome for Testing
npm run e2e           # Tests the extension in Chrome for Testing
npm run try           # Opens Chrome for Testing so you can try it yourself
npm run package       # Creates the zip file for the Chrome Web Store in dist/
```

GitHub Actions runs `lint`, `typecheck`, `npm test`, and `e2e` on pull requests and on pushes to main. The E2E tests run on macOS and Linux. CI runs them on Linux, with Chrome in English and in Japanese. On Linux you can choose the language, as in `E2E_LANG=ja npm run e2e`. On macOS they use the language of the system.

To release a version, update `version` in `extension/manifest.json` and push a tag such as `v1.0.0`. GitHub Actions runs the same checks and puts the zip file in Releases. Uploading it to the Chrome Web Store is done by hand. The text for the store is in [docs/store/listing.md](docs/store/listing.md).

The on-screen text is in `extension/_locales`. When you change it, change both English (`en`) and Japanese (`ja`).

The [design document](docs/design.md) covers the specification and what we learned about how Chrome behaves, and the [glossary](GLOSSARY.md) defines the terms. Both are in Japanese, and so are the comments in the code.

This is an independent project. It is not affiliated with or endorsed by The Browser Company, the maker of Arc and Dia.
