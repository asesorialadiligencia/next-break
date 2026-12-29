# Next Break

**Whose break is it?** In a bluegrass jam the solo, the "break", travels round the circle. Next Break puts a phone in front of every picker. They all show the same bar at the same moment, each in the shapes its owner's hands know, and the phone of whoever solos next fills up with yellow over four bars.

**Live:** https://next-break.amplify.app (built for the AWS Amplify your Ideas Competition)

No account. Scan the code, say what you play, sit down. On your own? Sit in with the house band.

## The idea worth stealing

**The server never says whose turn it is.** It stores a few facts with a timestamp: when the tune started, who sat down, who tapped Pass, who called "last time". Every phone runs the same small pure function over them ([`src/circle.ts`](src/circle.ts)) and arrives at the same circle. So:

- there is no "next turn" message to lose. A phone with no signal keeps counting correctly;
- ordinary polling every 1.5 s is enough, with no sockets to run;
- a pass counts only if it was made at least four seconds before the break, so every phone has time to hear of it and a turn that has begun is never rewritten.

Clocks are lined up with the database's, by asking the time six times and trusting the fastest answer ([`src/clock.ts`](src/clock.ts)).

## What is where

| File | What it does |
|---|---|
| `src/circle.ts` | Whose turn, which bar, which beat |
| `src/music.ts` | Charts in Nashville numbers, keys, capo and shapes for each instrument |
| `src/band.ts` | The house band: plucked strings made from noise (Karplus-Strong), no recordings |
| `src/store.ts` | One interface, two circles: the network and the house band |
| `src/main.ts`, `src/ring.ts` | Screens |
| `migrations/` | Three private tables and the eleven functions that are the only way to reach them |

## Run it

Needs Node 22.12 or later, Docker, and AWS CLI v2.

```bash
npm install
npm test
aws amplifygen3 local run     # Postgres, Data API and the dev server
aws amplifygen3 deploy        # a preview URL
```

Without a backend the site still works: only the house band is offered.

## Privacy

A jam keeps a first name, an instrument and a chair number. Jams older than twelve hours are deleted the next time anyone starts one. The six-letter code lets you see a jam; a random token that stays on your phone lets you act in it, and it is never sent to the others.

## Credits

Tunes are traditional. Fonts: Big Shoulders Display and Instrument Sans (SIL Open Font License). QR codes: `qrcode-generator` (MIT). Code: MIT.
