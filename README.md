# Ember Forge

**[Play it in your browser](https://emberforge.noxestudio.com/)**. Best in Chrome or Edge on a computer.

A small volcano island you can walk around, built on the Isle Engine. Isle Engine is a pixel-art 3D engine on top of three.js. The world is drawn in 3D, then rendered down to a fixed grid of chunky pixels with dithered light and a limited palette.

You play the smith. Wake the forges, light the town, find the hidden eggs, and watch the island run through its days, weather and volcano moods.

![The last forge](screenshots/last-forge.png)

## Run it

There is no build step and nothing to install. You need a modern browser with WebGL 2 and Python 3 for a local server.

```
python3 tools/serve.py 5195
```

Then open http://localhost:5195 (the port is up to you). three.js and the fonts load from public CDNs, so the first load needs a connection.

Any static server works too. `tools/serve.py` just turns caching off, so edits show up on reload.

## Controls

| Key | What it does |
|---|---|
| WASD or arrows | Walk (pan the camera in camera mode) |
| Shift | Run |
| E | Use what is in front of you |
| Space | Hammer slam |
| Q | Blow on the ember pot |
| 1, 2, Tab | Smith, free camera, switch between them |
| [ and ] | Turn the view 90 degrees |
| Mouse wheel, + and - | Zoom |
| T and Shift+T | Step the time of day |
| , and . | Nudge the hour |
| L | Run or pause the clock |
| F | Step the weather |
| Y | Step the volcano's mood |
| O | See the whole volcano |
| P | Save a screenshot |
| U | Hide the interface |
| H | Help |
| Esc | Close a panel |

In camera mode, drag to pan and click to use things.

URL options: `?hour=20` sets the time, `?weather=` picks a weather, and `?x=`, `?z=`, `?ppu=`, `?az=` place the camera.

## What is in here

- `index.html`, `app.js`: the page and the frame loop.
- `engine/`: the engine (camera, pixel renderer, materials, light, weather and time).
- `ui/`: the on-screen interface.
- `scenes/forge/`: Ember Forge itself (terrain, lava, town, forges, creatures, sky, quest).
- `scenes/homestead/`, `scenes/monastery/`, `scenes/crypt/`: a few shared pieces Ember Forge borrows from the other Isle Engine worlds.
- `tools/serve.py`: the local server.

Code comments sometimes point to design notes under `docs/`. Those notes are not part of this repo.

## More screenshots

![The island](screenshots/island.png)
![The Obsidian Flats](screenshots/obsidian-flats.png)

## Credit

Made by Daniel Jankulovski, Noxe Studio (noxestudio.com).

Built with [three.js](https://threejs.org) (MIT).

## Licence

MIT. See [LICENSE](LICENSE).
