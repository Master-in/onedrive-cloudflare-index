# Audio player with scrolling lyrics

## What changed

The audio preview used a bare `<audio controls>` element: whatever the browser draws, and
no lyrics. It now has a transport of its own and a scrolling lyric column, and the lyrics
are read from the song file's own metadata.

| File | Role |
| --- | --- |
| `src/utils/embeddedLyrics.ts` | Parses lyrics out of an ID3v2 `USLT`/`SYLT` frame or an MP4 `©lyr` atom and turns LRC stamps into timed lines |
| `src/pages/api/lyrics.ts` | Range-reads the first 2 MB of the song server-side and answers `{ lyrics: { timed, lines } }` |
| `src/components/previews/LyricPanel.tsx` | Scrolling list: follows the clock, pauses auto-scroll while the user reads, seeks on click |
| `src/components/previews/AudioControls.tsx` | Play/pause, ±10 s, seek bar with buffered range, volume |
| `src/components/previews/AudioPreview.tsx` | Wires the three together and keeps the thumbnail/loading behaviour |
| `src/styles/globals.css` | `.mi-audio`, `.mi-player*`, `.mi-lyrics*`, `.mi-lyric-line*` |

## Why the browser cannot read the lyrics itself

`/api/raw` either streams a file under 4 MB or answers 302 to OneDrive's preauthenticated
host (`src/pages/api/raw.ts:82-94`), and it does not forward `Range`. The page therefore
cannot range-request the tag: it would have to download the whole track - 12 MB and 99 MB
for the two songs on this drive - to read a few kilobytes at offset zero. The Worker can do
it, because it holds the Graph token and can ask for `bytes=0-2097151` directly.

A file with no tag answers `{ timed: false, lines: [] }` with HTTP 200, not an error: a song
without lyrics simply renders without the panel.

## The three regressions found while building this

Each was caught by a test written before the feature worked, and each is now pinned:

1. **The MP4 `data` atom header is 16 bytes, not 8.** `©lyr` wraps `size + 'data' + type +
   locale + text`; skipping 8 left the four type bytes at the front of every line, so the
   first characters of the first lyric came out as `\u0000\u0000\u0000\u0001`.
2. **A UTF-16 ID3 frame without a BOM is little-endian.** ID3 declares only "UTF-16", and
   `TextDecoder('utf-16')` assumes big-endian without a BOM, which turned every character
   into punctuation. The parser now defaults that case to little-endian.
3. **`[ar:...]`, `[ti:...]` are metadata, not lyrics.** A loose `[mm:ss]` pattern matched
   them and put the whole header block into the list as lines at time 0.

A fourth was a fixture bug rather than a parser bug, and is recorded because it looked like
one: a box type is four raw bytes, so `©lyr` must be written as `0xA9 0x6C 0x79 0x72`, not
UTF-8-encoded as `0xC2 0xA9 ...`.

## Lyrics are LRC

The file that ships lyrics on this drive (a `.m4a`) carries them as plain LRC text in
`©lyr`, with `[mm:ss.xxx]` stamps and two lines per timestamp - the Japanese original and the
Chinese translation. 530 lines parse out of it. The LRC reader handles:

- one, two or three fraction digits (tenths, hundredths, milliseconds);
- several stamps on one line (a repeated chorus);
- unstamped text, which renders as a list without timing and is not clickable;
- `[ar:]`/`[ti:]`/`[al:]`/`[by:]`/`[offset:]` metadata, which is dropped;
- CRLF and a leading BOM.

## Verification

| Command | Result |
| --- | --- |
| `tsc --noEmit --incremental false` | exit 0 |
| `eslint . --max-warnings 0` | exit 0 |
| `prettier 'src/**/*.{js,ts,jsx,tsx}' --check` | all files match |
| `node tests/<each>.test.mjs` (37 suites) | 282 tests, 282 pass, 0 fail |
| `rm -rf .next && next build --webpack` | exit 0, `/api/lyrics` in the route table |

`tests/embedded-lyrics.test.mjs` covers the parser with constructed ID3v2.3 and MP4 bytes,
and parses the real 12 MB M4A from this drive when `.lyrics-fixture.m4a` is present (it is
not committed; the test skips instead of pretending). `tests/lyric-panel.test.mjs` fires
events into react-test-renderer: the highlight moves backwards on a backwards seek, the
click seeks, the play button calls `play()` on the element, ±10 s clamps at both ends, and
muting writes through to `element.muted`.

Rendered with the real 93-line lyric parse and the production CSS, read back through
`getComputedStyle`: the active line is `rgb(38, 91, 214)` / weight 700 / `rgb(230, 237, 255)`
background against `rgb(89, 97, 111)` for the rest, the list is 272 px tall and scrolled to
3044 px, the play button is 46x46 with `border-radius: 50%`, and the seek fill is 54 px of a
143 px track.

## Not done

- The live site still serves the previous build; this reaches it on the next deploy.
- No custom player for video; this change is the audio preview only.