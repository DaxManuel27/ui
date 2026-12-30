# Open UI Studio

Scroll through real apps, pick the screens you like, and have your agent design your own app from them in Figma.

It has three parts that share one folder:

| Part | What it does |
| --- | --- |
| **Browser** (`web/`) | Every app from [21ar/open-ui](https://github.com/21ar/open-ui). Plus 950 open-source apps and 1,110 landing pages and websites. Switch between iPhone, Android, Apple Watch, mobile web and desktop landing pages, filter by category, pattern, UI element or gesture, see an app as screens or flows, play recordings, and save the screens you want. Light and dark. |
| **MCP server** (`server/mcp.mjs`) | Gives your agent your selection, has it record what it learned, and turns its screens into Figma layers. |
| **Figma plugin** (`figma-plugin/`) | Draws the queued screens in the file you have open. |

## Set up

You need Node 20 or newer.

```sh
cd open-ui-studio
npm install
```

**Connect the MCP server.** In Claude Code:

```sh
claude mcp add --scope user open-ui-studio -- node "$(pwd)/server/mcp.mjs"
```

In the Claude desktop app, add this under Settings > Developer > Edit Config, with your own path:

```json
{ "mcpServers": { "open-ui-studio": { "command": "node", "args": ["/full/path/to/open-ui-studio/server/mcp.mjs"] } } }
```

The server also starts the browser at <http://localhost:4823>. To run the browser alone, use `npm start`.

**Add the Figma plugin.** In the Figma desktop app: Plugins > Development > Import plugin from manifest, then choose `figma-plugin/manifest.json`. You do this once.

## Use it

The quickest way is to name an app: *Take inspiration from Duolingo and design a home screen for my app in Figma.* The Docs page in the browser has more examples.

To choose the screens yourself:

1. Open <http://localhost:4823> and save five to ten screens.
2. Open your saved screens with the bookmark button. Write what you like about each one, and describe your app: name, purpose, brand colour, font, screens.
3. In Figma, open a file and run Plugins > Development > Open UI Studio.
4. Ask your agent: *Design my app from my selection.* For a landing page: *Design a laptop landing page for my app from my selection.*

The agent looks at each picked screen, reads your notes and the measured colours, and saves a style: principles with the screens that show them, plus tokens. It then designs your screens with that style in your brand colour. The plugin draws them with auto layout, colour and radius variables, text styles and button components, so everything stays editable.

If you would rather not use the plugin, ask the agent to use the official Figma MCP server. `design_in_figma` then returns a script for its `use_figma` tool.

## Tools

| Tool | Purpose |
| --- | --- |
| `get_selection`, `select_screens` | Read or change what is picked, the notes and the app brief |
| `search_screens`, `list_apps`, `view_screens` | Find and look at screens from chat |
| `learn_from_app` | Learn from an app you name, or up to four together, with nothing saved first |
| `learn_from_selection` | Images, measurements, behaviour and notes for the picked screens |
| `save_style`, `get_style` | Keep what was learned. Refuses text colours that are too low in contrast |
| `design_in_figma`, `figma_status` | Check the screens, send them to Figma, see the result |

## Put it on Vercel

Import the repository and keep the default settings. `vercel.json` copies `web/` and `data/` into `dist` and serves that. No packages or environment variables are needed.

The website has the whole library. Saved screens stay in each visitor's browser, and recordings open on GitHub. The MCP server and the Figma plugin run on your own computer only.

## Where things are kept

Your selection and styles are in `~/.open-ui-studio` (`OPEN_UI_HOME` changes it). The web app listens on this computer only (`OPEN_UI_PORT` changes the port; if you change it, edit the plugin's `manifest.json` and `ui.html` to match). Screens are stored in `data/screens`. Recordings are 4.8 GB, so they play from GitHub and need a connection.

## Where the screens come from

Open UI was recorded on iPhone (495 apps, 5,462 screens) and Apple Watch (17 apps, 113 screens). Its 77 websites were recorded in a phone browser. It has no Android or iPad screens.

The Android tab holds 45 open-source apps, and 5 more are in the iPhone tab (323 screens). They are the store screenshots each project keeps in its own repository, without frames or captions. Each app links to its code, its licence is named beside it, and the licence texts are in `data/licenses/apps`. `tools/open_apps.json` is the list.

Another 900 open-source Android apps (5,621 screens) come from the projects listed in the F-Droid catalogue. These are the store pictures each project keeps in its own repository, as they are, so many have a caption or a phone frame. `tools/more_apps.json` is the list, `data/licenses/more-apps.md` names each app's code and licence, and the licence texts are beside it. For 13 of them the repository has no licence file, so the licence is the one the catalogue gives.

The Desktop tab holds 1,110 pages at laptop size (5,105 screens). The first 353 come from five MIT licensed libraries:

| Library | Pages | What is shown |
| --- | --- | --- |
| [OpenLandingPage](https://github.com/Famanias/openlanding.page) by Famanias | 137 | Up to 9 screens down each page |
| [Landing Page Atlas](https://github.com/vezeqs/landing-page-atlas) by vezeqs | 60 | Every section |
| [Shadcn Pages Free](https://github.com/ln-dev7/landing-pages) by LN | 34 | The top of each page |
| [InstaLanding.ai](https://github.com/RayVelez27/instalanding.ai) by Ray Velez | 102 | Up to 8 screens down each page |
| [Claude Directory](https://github.com/pulkitxm/claude-directory) by Pulkit | 20 | Up to 8 screens down each page |

Each page links to its code and live version. Their licences and photo credits are in `data/licenses`. Pages about real products or businesses were left out, and so were 69 Claude Directory pages that show coloured blobs where photos used to be.

The other 757 websites (3,059 screens) are pictures taken from the pages' own files in 286 openly licensed repositories: 678 MIT, 43 Apache-2.0 and 36 GPL-3.0. The largest are [100 CSS Designs](https://github.com/mmrahmanbappi/100-css-designs), [100 Free HTML Templates](https://github.com/mmrahmanbappi/100-free-html-templates), [Freeframe](https://github.com/empeeryal/freeframe-templates), [8b](https://github.com/8bsite), [Colorlib's Bootstrap templates](https://github.com/ColorlibHQ/bootstrap-templates) and [Loopple Landings](https://github.com/Loopple/Landings). `tools/more_sites.json` is the list and `data/licenses/more-sites.md` names each one's code and licence. Copies of well-known companies' pages and pages that did not draw properly were left out.

Open UI has recordings and one poster for each, and the poster is often a blank first frame. `tools/extract_screens.py` decodes every recording, crops it to the phone's display, keeps the frame at the end of each settled state and drops near-duplicates. Some recordings zoom in on part of the phone, so their screens are shorter.

To rebuild after Open UI adds apps (needs Python with Pillow and numpy, and ffmpeg):

```sh
git clone --depth 1 https://github.com/21ar/open-ui.git ../open-ui
python3 tools/extract_screens.py ../open-ui extract      # about 90 minutes on 4 cores; add --shard 0/4 ... 3/4 to run in parallel
python3 tools/build_catalog.py ../open-ui extract .
python3 tools/add_landing_pages.py ../landing .          # the script says what this folder holds
python3 tools/add_open_apps.py ../apps .                 # clones of the repositories in tools/open_apps.json
python3 tools/add_more_apps.py ../more-apps .            # the script says what this folder holds
node tools/shoot_sites.mjs jobs.json ../site-shots 6     # pictures of the websites, from clones of their repositories
python3 tools/add_more_sites.py ../site-shots .
python3 tools/square_corners.py .                        # once, on fresh screens: continues each screen into the phone's black corners
```

After editing `server/figma/runtime.js`, run `npm run build:figma`. Run the tests with `npm test`.

## Rights

The code here is MIT. Open UI's repository is MIT too, but the apps' screens, logos and artwork belong to their owners. The open-source apps are under their own licences, mostly GPL, and some of their screenshots show album covers, photos or film posters that belong to others. Use them to learn from. The websites' code and designs are under the licence shown beside each one, mostly MIT: keep the notice in `data/licenses` if you reuse one. An app page without a licence is a real company's design, shown for reference only. Some photos in them carry the Unsplash or Pexels licence. The MCP server tells the agent not to copy logos, mascots, wording or brand colours into your app.
Icons are from [Lucide](https://lucide.dev) (ISC, `server/figma/icons.LICENSE`).
