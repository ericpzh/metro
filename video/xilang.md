# 西塱站 · Xilang Station

A one-minute trip across four lines in Station Designer. The camera follows the pink tiles from the entrance to Line 1, then uses the platform doors and station lettering to connect three underground stops. The opening and closing aerials show opposite sides of the building.

## Camera script

| Seconds | Camera | Action |
| --- | --- | --- |
| 00.0–04.8 | Drone | Descend along the glass façade. Let the four line colours appear beneath the title. |
| 04.8–08.4 | Walk | Approach Entrance A from the plaza and let the red sign fill the top of the frame. |
| 08.4–12.0 | Walk | Follow the band of pink tiles up to the Line 1 fare gates. |
| 12.0–15.6 | Glide | Drop down the last stretch of escalator and raise the gaze as both platform edges come into view. |
| 15.6–21.6 | Walk | Pass the red 西塱 lettering and turn toward the Line 1 train as the doors close. |
| 21.6–26.4 | Glide | Cross 21 m of the transfer hall above the passenger flow. |
| 26.4–32.4 | Walk | Look over the crowd toward the blue Line 10 doors. Turn toward the carriage as they close. |
| 32.4–37.2 | Walk | Match the screen doors on the orange Line 22 platform. Ease the view down the length of the train. |
| 37.2–42.0 | Walk | Turn across the island to frame the seats and black calligraphy under the escalator. |
| 42.0–46.8 | Walk | Follow the overhead signs through the terracotta Guangfo concourse. |
| 46.8–50.4 | Glide | Descend beside the stairs. Reveal the green bands on both sides. |
| 50.4–55.2 | Walk | Pass the calligraphy on the left as the Guangfo train rolls in on the right. |
| 55.2–60.0 | Drone | Pull back from the three rail portals to take in the full roof and plaza. Fade out on the last chord. |

**Music** — [Through Xilang](xilang-bgm.wav), an original instrumental made with OpenAI Sound. Soft electric keys and a ticking beat carry the walks. The strings enter on the last descent. The stereo master includes a 0.95 dB gain adjustment and a 2.35 s closing fade. The tour uses the score alone.

## Repeat the capture

Run from the repository root on Windows with Node 24, FFmpeg and ffprobe on PATH, Chrome or Edge, and the repository's game and web dependencies installed. The defaults use the supplied StationDesigner.exe in `.preview/unity` and read `西塱.metro.json` from the current user's Downloads folder. The save stays external and unchanged.

```powershell
# Render the tour and both soundtracked versions
npm run video:xilang

# Print the route or check five stills per shot
npm run video:xilang -- --plan
npm run video:xilang -- --proof

# Rebuild the graphics and mix using the last completed clean capture
npm run video:xilang -- --edit

# Choose a different source location, capture directory or frame rate
npm run video:xilang -- --save "C:\Users\ericp\Downloads\西塱.metro.json" --exe ".preview\unity\StationDesigner.exe" --output ".preview\xilang-30" --fps 30

node --test tools/xilang-video/plan.test.mjs
```

[plan.mjs](../tools/xilang-video/plan.mjs) owns the cuts. Each endpoint contains the eye and look-at point in document metres, with Z up. Change `end` to move a cut, `fov` for framing or `bend` for the drone arc. Keep cut times on the 30 fps grid. Walking paths travel about 1.5 m/s with a small stabilised step. The two descents and long transfer use faster camera travel.

The player opens the save once. A 264 s off-camera pre-roll brings trains into service. The 60 s take starts at 06:34:24 and ends at 06:35:24. Simulation advances by one frame interval throughout, including across cuts. The script checks the whole-second clock and playback state at every cut. Re-render after camera, save or player changes. The player version and save seed affect the train and passenger timing.

The standard render replaces [xilang-tour.mp4](xilang-tour.mp4) at 2560 × 1440, 60 fps, with bilingual location plates. The capture folder defaults to `.preview/xilang-video`. It contains `xilang-no-titles.mp4` with music, `clean.mp4` for editing, `timeline.json`, `capture.json` with the save hash and clock checks, `delivery.json` and `contact-sheet.jpg`. The MP4 files are ignored by Git.
