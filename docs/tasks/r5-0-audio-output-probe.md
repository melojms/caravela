# Task R5-0: probe what decides Dolby audio and how the app can see an audio output change

Worktree: /home/melojms/projects/melojms-git/caravela-wt/probe-r5 (branch `probe/r5`). **A probe, not for `main`**: like `probe/r1-0b` and `probe/r6`, the branch is kept unmerged and only the findings go into the docs.
The user has **already approved** this. Don't ask again for approval of the overall approach.

Part of "Plan to v1.0" in `docs/PUBLISHING.md` (R5, Phase 2). Nothing else runs on the Fire TV right now, but still hold the device lock (see Checks).

## Why
Amazon's media-player requirements (Vega docs, "Codec Selection"): the app must pick AAC or Dolby from the audio capability of the connected HDMI device (TV / AVR), and when the user switches between a Bluetooth headset and HDMI during playback, it must detect the change in audio output capability and switch the codec. The lifecycle test "Bluetooth soundbar/headset, connected before and during playback" checks it.

What decides it today (read from the code, not yet checked on the TV):
- `src/playback/deviceProfile.ts` offers `ac3` / `eac3` to the server only when `MediaSource.isTypeSupported('audio/mp4; codecs="ac-3"' / '"ec-3"')` is true (`PROBES`, `AUDIO_CODECS`).
- In w3cmedia, `isTypeSupported` → `MimeTypeRegistry.checkSupportedType` → `isCodecSupportedByPlatform` (`node_modules/@amazon-devices/react-native-w3cmedia/dist/constants/MimeTypeRegistry.js`) → `KeplerMediaDescriptor.queryMediaCapabilitiesSync(AudioDecoderConfig)` (`@amazon-devices/keplermediadescriptor`). Amazon's KMD README says it "considers the connected device's support and returns the capabilities according to the device's limitations".
- `getDeviceCapabilities()` probes **once per app run** and caches the result.
- On the Fire TV, task 10f-1 saw E-AC-3 converted to AAC (Ad Astra on the test server), and task 7.5 saw E-AC-3 passed through with sound. The guess: the KMD answer depends on the sink at the moment of the first play of each app run. Unproven.

The next tasks (R5a re-probe audio per play, R5b an audio-output watcher, R5c reload at the position on a change, in both directions: Dolby lost **and** Dolby gained, the user's choice) need facts this probe gives.

## Approach (approved)
Logging only, with a `[R5]` prefix and a `+N.Ns` timer like `probe/r6`'s `src/dev/mediaControlsProbe.ts` (look at it: `git -C ../probe-r6 show HEAD`). No behaviour changes except what's needed to log.

1. **`src/dev/audioOutputProbe.ts`** (new):
   - `logAudioCaps(reason)`: for `ac-3`, `ec-3`, `mp4a.40.2` log `MediaSource.isTypeSupported` with `audio/mp4` and `video/mp2t`-style strings as `deviceProfile.ts` uses them, and `KeplerMediaDescriptor.queryMediaCapabilitiesSync` with an `AudioDecoderConfig` per codec, with and without an `AudioFormat` channel count of 2, 6 and 8 (read `node_modules/@amazon-devices/keplermediadescriptor/dist/turbo-modules/NativeInterface.d.ts`). Log the returned capabilities in full (JSON, cut at ~500 chars). Also time one call (is it cheap enough to run at each play?).
   - The audio output devices: read the Vega audio library (`@amazon-devices/keplerscript-audio-lib`; Amazon Devices MCP: `search_documentation` with `target_platform {"device_os": ["vega_os"]}` for "AudioManager getAudioDeviceListAsync", the AudioDeviceInfo and SinkPolicies classes). Log `AudioManager.getAudioDeviceListAsync(DEVICE_ALL, <sink/output role>)` with each device's type, name, formats, channel masks; and anything that says the current HDMI sink formats or the selection policy (`SinkFormatsSelectionPolicy`, read-only calls only; **never call a setter**).
   - **Find the change notification.** Look through the audio library's typings and docs, `kepler-graphics` (display listeners: `probe/r1-0b` used them; `git -C ../probe-r1-0b show HEAD -- src/dev/lifecycleProbe.tsx`) and w3cmedia (any event on the media element when the output changes). Register every candidate you find and log each call. If none exists, a 2 s poll of the device list and KMD answers while the player is open, logging only changes, is the fallback: say so clearly.
   - If the audio library is not yet a dependency, add it the way R6 added `kepler-media-controls` (a system library: check the package's `kepler-compatibility` / whether it's bundled), plus any `[wants]` / privilege the docs require in `manifest.toml`. Note anything Vega logs about missing privileges.
2. **`src/playback/PlayerController.ts`** / **`src/screens/PlayerScreen.tsx`** (and `resolver.ts` if it's the easier place): at each play log the caps (call 1), and what the server chose: play method, `TranscodeReasons`, the selected audio stream's codec and channels, and the `AudioCodec` / `TranscodeReasons` query params of the `TranscodingUrl`. Log the w3cmedia media events around an output change (`audiofocus*`, `pause`, `error`, `waiting`, anything new).
3. No tests needed for a probe; keep the existing suite passing so the build works.

## Scenarios on the Fire TV (with the user)
The user has a **Bluetooth headset** and is at the TV. Some steps need them: print each one as a line starting with `USER ACTION:` (e.g. `USER ACTION: connect the Bluetooth headset now (Settings → Controllers & Bluetooth Devices), then say "done"`) and wait for the user's reply in your pane. Also ask them to say whether they **hear sound** (TV speakers or headset) where noted, and whether an AVR or soundbar is on HDMI (ARC) at all.

Use the test server (address in `docs/LOCAL.md`) as `demo` (empty password). Find through the API a title whose default audio is E-AC-3 (Ad Astra was one, a remux) and, if there is one, an mp4 with AC-3 or E-AC-3 that direct-plays; list what you picked. Log capture as in "How we work" (`loggingctl log -f` started outside `flock`, killed by pid; TV logs in UTC).

1. **TV only, cold start** (`vega device launch-app` relaunches cold): play the E-AC-3 title. Caps, what the server chose, sound?
2. **Headset connected before launch, cold start**: same title. Caps, server choice, sound in the headset?
3. **During playback, HDMI → headset**: start on the TV speakers, then the user connects the headset. Every event / poll change with times; sound in the headset, silence, or an error?
4. **During playback, headset → HDMI**: the user turns the headset off. Same.
5. **Same app run, no relaunch**: after 3 and 4, leave the player and play again. Does the KMD / `isTypeSupported` answer follow the current output within one run (i.e. KMD isn't cached by Vega)?
6. If cheap: the same on an AAC-only title (does anything change or need switching?).

## Scope (only this)
`src/dev/audioOutputProbe.ts`, `src/playback/PlayerController.ts`, `src/screens/PlayerScreen.tsx`, and if needed `resolver.ts`, `package.json` / `package-lock.json`, `manifest.toml`. Plus this brief.

## Checks
- `npm ci`, then `scripts/setup-shaka.sh /home/melojms/projects/melojms-git/caravela-wt/shaka-build/shaka-rel`.
- `npm run lint` (0 errors), `npx tsc --noEmit`, `npm test` (the suite still passes; known flaky specs in Follow-ups in `docs/HANDOFF.md`), `npm run build:release`.
- Fire TV `192.168.50.124:5555`, Release build. Every install, launch, input and screenshot runs inside `flock /tmp/caravela-device.lock -c '…'`; never a long-running process inside the lock. Commands, backgrounding, screenshots and player tips are in "How we work" in `docs/HANDOFF.md`; read it first. `vega device install-app` upgrades in place and keeps the sign-in.
- Leave the TV with a clean `main` Release build installed at the end (`build/armv7-release` from `/home/melojms/projects/melojms-git/caravela` after `npm ci` there, or ask the orchestrator), signed in as `demo` on the test server, headset disconnected (ask the user).

## Rules
- Only the files in Scope (plus this brief). One commit on `probe/r5` ("R5 probe: log audio caps and output changes (not for main)"), no Co-Authored-By or Claude-Session trailers. Don't push, don't merge.
- Never commit the server address, a screenshot or a raw device log; keep those in your scratchpad.
- If you set resume points through the API, list which items.

## Done = report back
A findings table per scenario (caps from isTypeSupported and KMD, the device list, which events fired with times, server choice, sound as the user reported it). Then answer plainly:
- What decides E-AC-3 today, and why 10f-1 and 7.5 differed.
- Which API tells the app the output changed (name, package, how to subscribe, latency), or that none exists and polling is needed (what to poll, how expensive).
- Whether a call at each play is cheap enough.
- What happens to playback today on each switch (silence, Vega converting Dolby to PCM for Bluetooth, an error).
- Anything R5a/R5b/R5c must know (privileges, manifest entries, gotchas), plus anything odd.
