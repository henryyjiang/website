# `art/character/` — drop the animation in here

Two accepted inputs. Use whichever your software exports most easily; put it in one subfolder and
leave the other empty.

```
art/character/
  sequence/     PNG frame sequence with transparency  ← easiest, and what Henry exports
  video/        .webm (VP9 alpha) / .mov (ProRes 4444) — video that carries real alpha
```

Whatever the input, the output is **one looping MP4** that the scene plays in the room, with the
colour on top and the alpha below it as grey. That is not something to author — `npm run art` does
it. See `docs/ANIMATION.md` § How character animation ships now for why it is a video.

## How to export

- **Transparent background.** Turn the paper/background layer off. Open one frame: the empty area
  should show as a checkerboard, not white. A flat white or green background does not count —
  `npm run art` warns if every frame has content in all four corners, and on the site that
  background would cover the room.
- **The full scene framing, any 16:9 size.** Draw over the room and export the whole frame, exactly
  like a scene layer. Where the character sits in the frame is where it lands on the site, so there
  is no anchor to set. 1920 × 1080, 2560 × 1440 and 3840 × 2160 all work; it is scaled to the
  2560 × 1440 canvas and cropped to the area the animation actually uses.
- **Numbered frames, in order.** Any naming with a frame number works (`Timeline 1_0000.png`,
  `char_0001.png`); the build sorts numerically.
- **Make it loop cleanly** — last frame should flow into the first. The video loops, so length is
  not limited, but a seam is visible every time round.

## `meta.json`

Drop it beside the frames:

```json
{ "fps": 12 }
```

- `fps` — what you exported at. Defaults to 24, which plays a 12 fps export at double speed. Henry's
  first animation is on twos and exported at 12.

A video input still needs it: the build extracts the video's frames first, and those carry no timing.

## What gets committed

**The frames don't.** `art/character/sequence/` and `art/character/video/` are gitignored, because
committing a frame sequence is what inflated the old repository's history to 100 MB.

**The MP4 does**, under `public/scene/character/`. So a clean clone always builds and runs the
finished site; it just can't re-encode the animation without the originals. Keep those backed up
somewhere that isn't this repository.

Encoding needs `ffmpeg` on the PATH. Without it the import warns and the site renders without the
character.
