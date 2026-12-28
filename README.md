# Skybreak · Battle Royale

[Play Skybreak](https://python-puce-nine.vercel.app/) in a mobile or desktop browser. All three islands, five pilots, weapons, effects and the match simulation run without an account.

![Skybreak key art](web/assets/keyart.webp)

## Start a match

1. Tap **Tap to Enter**. On phones the game requests fullscreen and landscape orientation. If the device blocks it, turn the phone sideways. The portrait overlay blocks control input. Local matches pause while the overlay is visible.
2. Tap the colored pilot initials to inspect their skills and drag to rotate the model. Tap **Loadout** to cycle starting weapons. Choose an island, team size and mode.
3. In **Battle Royale**, press **Jump** during the 16-second flight. Steer in free fall and open the chute early or let it deploy automatically. Pick up supplies and stay inside the active blue circle. The dashed white circle marks the next safe area. The first shrink starts at 02:00. The final ring closes at 10:00. Eliminations can end a match earlier.
4. In **Clash 4v4**, two teams start on the ground. Tap **Shop** to spend the 1,050 starting credits during a 10-second buy phase. A single elimination round decides the match.
5. In either mode, move near a gold chest to buy gear with match credits. Blue pads launch you to another compound. Exchange weapons, revive teammates, drive a buggy or collect a fallen player's case using the nearby action prompt. The backpack lets you drop or take items.
6. Keep a medkit for a three-second heal. Energy converts to health over time. Vests reduce body damage and helmets protect against headshots. Each has three levels. Walls block movement and fire, take 400 damage and expire after 28 seconds.

| Map | Landmarks |
| --- | --- |
| Azure Cay | Crown Manor, Clocktower Quay, Foundry, Dockyards, Windmill and Beacon Strip |
| Red Mesa | High desert plateaus around the Quarry, Dry Wells and Dustbowl |
| Verdant Vale | A river, three bridges, forest ridges, Relay and Ferry |

| Pilot | Ability |
| --- | --- |
| Arjun | Overdrive reduces incoming damage, shortens reloads and steadies aim for 8 seconds |
| Lyra | Bass wave heals and speeds up teammates in a 5 m radius for 10 seconds |
| Ion | Orbital dome blocks incoming enemy fire for 6 seconds |
| Kite | Tailwind provides a passive 15% sprint boost |
| Vex | Double dash stores two forward bursts and restores one every 12 seconds |

| Mode | Teams per round | Friends in a private room |
| --- | ---: | --- |
| Solo | 28 × 1 | Everyone competes individually |
| Duo | 14 × 2 | Slots 1–2 and 3–4 are separate teams |
| Squad | 7 × 4 | All four slots share a team |
| Clash | 2 × 4 | Friends face an AI squad |

## Build locally

Use Node.js 20 or newer and npm.

```sh
npm ci
npm run dev
```

Open [localhost on port 8080](http://localhost:8080). The build creates a standalone **dist/index.html** with embedded art, fonts, procedural audio and code. Open a copy in a browser to play bot matches offline. WebGL 2 is preferred. A lower-resolution CPU renderer handles devices without WebGL.

## Private rooms

For a live room, open the same deployed game URL on all devices. For LAN play, run one copy of the Node server on a trusted local network. Every player opens the host's LAN address on port 8080 in a browser, for example `http://192.168.1.10:8080` if that is the host's address. The host picks the map and mode, opens **Friends → Create room** and shares the six-character code. Other players enter that code under **Friends → Join**. The host selects **Start match**. A dropped connection hands that character to a bot.

The game fills all empty seats with AI. A room holds up to four humans, including the host. There is no public matchmaking, user account or paid service. The server simulates at 30 Hz and sends snapshots at 15 Hz. Local rooms are in memory and expire after 20 minutes. Players should keep the game in the foreground.

The Vercel configuration serves the standalone build plus a short-lived WebSocket endpoint at `/api/arena`. Create the room when everyone is ready and start within one minute. Hosted rooms are best effort. The hosted room expires 295 seconds after creation. Use the local room server for long matches. The function may split connections between instances or close them at its time limit. A client retries a missing room twice. There is no shared database, room migration or resume after disconnect. For reliable private rooms use a single Node server with WebSocket upgrades. A plain static copy without the endpoint supports bot matches and can connect to a server from the Friends menu. After building, start the server with `npm start`. Its default port is 8080, configurable with `PORT`.

## Controls

| Action | Keyboard / mouse | Touch |
| --- | --- | --- |
| Move and sprint | WASD and Shift | Drag the joystick fully upward to lock sprint. Tap the stick to stop |
| Look | Click the game to lock the mouse, then move it | Drag on the right or slide the fire button |
| Fire and aim | Left mouse button and right mouse button | Hold either fire button and tap scope |
| Jump, eject or open chute | Space | Jump or the flight action |
| Crouch and prone | C and Z | Stance buttons |
| Select and reload | 1–3 or wheel, R | Tap a weapon slot or the ammo counter |
| Use, take or revive | F | Context button |
| Shop and backpack | E and B | Shop and bag |
| Skill, wall and frag | Q, G and X | Lightning, wall and grenade |
| Medkit | 4 | Medical bag |
| View map and ping | M, click a point | Tap minimap, then a point |
| Pause and spectate ally | P or Esc, N | Pause and Next teammate |

A local match pauses in the menu. Shopping, the map and backpack leave the simulation running. Change sensitivity, assisted aiming, sound, touch button size, opacity and resolution in Settings.

## Development

- `npm run build` bundles the release using esbuild. Run `npm start` after rebuilding to reload the local server's cached HTML.
- `npm test` builds the game, tests the simulation and exercises real WebSocket connections on loopback.
- `web/match.js` runs both local and hosted games. It calls the same flight, combat, loot, AI, skills, wall and safe zone modules on both paths.
- `web/world.js` and `web/mapGenerator.js` share terrain and cover coordinates with the renderer. `web/graphics.js` renders the scene. `web/pilot.js` builds the articulated characters. Distant characters use simpler geometry.
- `web/lobby.js`, `web/hudControls.js`, `web/playerController.js` and `web/main.js` handle interface, input and state transitions. Original sounds use Web Audio. Shots are hitscan. Tracers, muzzle flashes and damage indicators use bounded pools.
- `server.mjs` serves the bundle and shares the room implementation in `rooms.mjs` with `api/arena.js`.

The environment, avatars and props are generated by the game. Original title artwork was created for Skybreak. Third-party credits include Three.js (MIT), Lucide (ISC and MIT) and Barlow Condensed (SIL OFL). License notices are included in the built file. The server uses ws (MIT).

## Combat and voice controls

Tap a split slot to equip a firearm or the pan. The arrows return to the previous weapon. An equipped pan reduces incoming damage from behind by 16%. The gear menu includes an optional 30 FPS battery saver.

Friends voice requires both human teammates to opt in via the mic icon and grant browser microphone permission on HTTPS or localhost. It uses direct WebRTC without a relay, so restrictive networks may prevent a connection. Leaving the match stops capture.

## Loot and optics

Approach a case within 2.7 m. Scroll the side panel to take individual weapons, supplies, armor or credits. Unclaimed items stay in the case. Use the backpack on desktop to release the pointer and pick a specific item. Use the bullet buttons for fire and the reticle for ADS. Rifles come with a 2× optic. Pick up or buy a 4× with the rifle selected. The AWM has an integrated 8× scope.
