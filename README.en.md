# PAINTFIELD

A local first-person paintball match in the Woodland arena. You play for the yellow team with four bots against five blue opponents. The first hit from an opponent puts an athlete out for the round. Teammates can block balls without being eliminated.

It runs in the browser on a graphics engine written from scratch in TypeScript and WebGPU, with no game engine underneath. It was built with Claude Opus 5.6.

**Feel free to use, copy, change and build on this code.** If you like it, please follow me on X: [@loreandlag](https://x.com/loreandlag). I would love to see what you make with it.

![The first version on the left, the current one on the right](media/before-after.jpg)

## How to play

Use Chrome with graphics acceleration, a mouse and a keyboard. The project was tested on Apple Silicon. For a clean install, use Node.js 24 and the commands below.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite and click **Play**. The arena needs WebGPU and a secure context such as localhost or HTTPS. All assets are local, so after installation the match runs without external services.

Select **Woodland** in the lower right corner to set the round length, bot skill and ball velocity. The defaults are two minutes per round, normal skill and 84 m/s. A team wins by eliminating every opponent or by having more athletes left at the end. Draws score nothing. The match ends at two points or after three rounds.

| Action | Control |
| --- | --- |
| Move and look | WASD and mouse |
| Fire, including bursts | Left button |
| Aim | Hold the right button |
| Reload | R |
| Sprint | Left Shift + W |
| Crouch | Hold C |
| Dive while moving, or go prone when still | X |
| Get up | X, C, Space or Shift + W |
| Jump | Space |
| Pause | Esc or P |
| Switch teammate after elimination | Tab |

A dive costs breath and throws you about four metres. Prone, you are a lower target and shoot more accurately, but you only crawl. Your legs trail behind you and can be hit.

The marker holds 100 balls, with another 300 in reserve per round. The bars beside the score show the active players. Marks on the field stay between rounds until the next match. Preferences are saved in this browser.

### Helmet view

The camera sits inside the mask: a curved lens, the goggle rim, breathing, head movement and an exposure that adapts to the light. The marker follows the aim slightly ahead of the head. In **Settings**, turn it off with **Helmet view**, or reduce the shake with **Camera motion**.

## Opponents

The teams use mirrored routes along the sides, through the centre and through the hut. Bots crouch, peek through an opening, fire bursts of up to three shots and return to cover. They may dive back into shelter, or drop to the ground when caught in the open. Field of view, line of fire, last sightings and the rough position of sounds guide their decisions. Each role starts to press forward at a different time. Skill changes perception, reaction, accuracy and how well they lead a moving target.

## Rendering

Every profile uses the same HDR pipeline. **High** keeps the screen resolution, up to 1920 pixels wide, with 3072-pixel shadows and more samples. **Balanced** uses dynamic resolution and 2048-pixel shadows. **Performance** lowers the resolution, uses 1536-pixel shadows and turns off screen-space reflections. The performance option shows FPS, internal resolution and drawn instances, including the shadow pass.

- [Engine](src/engine) holds vector maths, mesh preparation, texture and mipmap loading, WebGPU rendering, WGSL shaders, navigation, collisions and spatial audio.
- [Game](src/game) defines the arena, rules, bot behaviour, model assembly, animation, helmet camera, HUD and sounds.
- [Browser integration](src/main.ts) connects input, the menu, the 100 Hz simulation clock and the draw loop.
- [Credits](CREDITS.md) lists the source and licence of every asset. [Art](ART.md) records the cover prompt and how the models are made.
- [Visual tools](tools/visual) compare image and GPU cost from fixed cameras, and record gameplay video.

### Light and motion

- The image is computed in linear HDR. The end of the pipeline applies automatic exposure, lens distortion, motion blur, restrained bloom, an AgX curve, adaptive sharpening and grain.
- Indirect light comes from a grid of spherical-harmonic probes, computed outside the game by [tools/bake](tools/bake) with one sun bounce and canopy shade. Run `arena.ts` and `probes.py` again if you change walls or trees.
- The sun uses two stable shadow cascades with [PCSS](https://developer.download.nvidia.com/shaderlibrary/docs/shadow_PCSS.pdf): one follows the camera and the other covers the arena. Occlusion, contact shadows and volumetric fog are computed at half resolution.
- A depth prepass settles cut-outs and transitions, so each pixel is lit only once.
- Temporal antialiasing uses per-object motion vectors, including wind, athletes and first-person equipment.
- Trunk and crown detail are selected together. Each tree ranges from about 3,300 to 26,000 triangles depending on species and distance. Detail changes use a dithered transition. The same wind deformation is applied to the image and the shadow map.
- Sculpted equipment has a near and a far mesh. Its vertices carry baked occlusion and edge wear, which the shader uses for dust, scuffs and bare metal.
- The uniform is deformed on the GPU by a palette of 24 joints. Locomotion cycles follow the distance travelled. Inverse kinematics guides elbows and knees, including crouching, diving, crawling and reloading.

## Checks

```sh
npm test
npm run build
npm run test:browser
MATCH=1 npm run test:browser
npx tsx tests/balance.ts 64 1
PASSIVE=1 npx tsx tests/balance.ts 36 1
```

The first command runs the simulation tests. The second checks TypeScript and builds the static distribution in dist. The browser tests need a local Chrome with WebGPU and use Playwright. With MATCH=1 they wait for the match to end, start a rematch and check the return to the menu.

The balance run uses 120-second rounds, 84 m/s and repeatable seeds. Its arguments are the number of rounds and the skill levels to test (0, 1 or 2). The simulated player advances through the centre, stops and aims at the first visible opponent ahead, with a 410 ms delay when changing target. PASSIVE=1 leaves the player still. These runs help detect regressions and do not estimate real players' win rate.

To record another round, pick a seed with `npx tsx tools/visual/scout.ts 0 100` and pass it to `node tools/visual/record.mjs media/clip.mp4 --seed N`. This needs ffmpeg.

## Limits of this version

The arena is flat. Trunks, spools and bodies use simplified collision volumes, and flat decals can run past corners. Animation combines clips with procedural poses. Audio is synthesised. Reflections combine screen space with the environment panorama. Indirect light is fixed and does not react to moving objects. The cover art is a still image, with particles and a live 3D preview of the arena.

This version covers offline elimination in Woodland. Other maps and modes, multiplayer, progression, customisation, a generic ECS and native apps are outside this stage.

## Licence

The code is released under the [MIT licence](LICENSE): use it, copy it, modify it and ship it, including in commercial projects. Keep the licence notice in your copy. Third-party assets and fonts keep their own licences, listed in [CREDITS.md](CREDITS.md).

Following [@loreandlag](https://x.com/loreandlag) is not required, but it is very much appreciated.
