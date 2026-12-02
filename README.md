# Christmas Eve Golf: live scoring

A small web app for a one-day, four-team golf event on Thursday 24 December. The teams are Red, Blue, Black and White, with 16 players and 18 points on offer, plus any bonus points.

## How players use it

1. **Log in.** Open the app, tap your name from the full list of 16, and type your 4-digit PIN. Teams aren't shown on this screen.
2. **Before 23 December.** You see the Christmas Eve home page with a countdown to Wednesday 23 December, **your own tee time** and **your own team colour only**. The ⓘ button next to the colour tells you to buy a hat in that colour and wear it wherever you can.
3. **From 23 December.** The full app opens: all four teams with their tee times on the home page, a countdown to your tee-off, the leaderboard, the matches and your scorecard.

**Tee times on 24 December:** Blue 8:24am, Red 8:32am, White 8:40am, Black 8:48am. Change them with `tee` on each team in `event.js`.

**Scorecard marks:** every score is named against par (eagle, birdie, par, bogey, double bogey) and marked the scorecard way: circles under par, squares over par.

**Joe W is the organiser.** He sees the full app at any time and gets the organiser tools. To add another organiser, put their id in `organisers` in `event.js`.

## Group chat

Everyone who logs in can chat from the **Chat** tab, or from the **Group chat** button on the home page during the countdown.

- **Live:** messages appear straight away on every phone, with an unread count on the tab.
- **No signal:** messages wait on the phone and send when signal returns.
- **Teams stay secret:** during the countdown only names show; from 23 December names show their team colour.
- **Deleting:** players can delete their own messages, and Joe can delete any message or clear the whole chat from the organiser page.

## The course

Rookwood Golf Course, Horsham. Everyone who logs in sees it on the home page, including during the countdown. It shows the address, directions and phone, plus a hole-by-hole guide with par, yardage and stroke index for each hole. The scorecard shows the par, yards and stroke index for the hole being entered, and the scramble shows the score against par. Course details live under `course` in `event.js`. The hole data comes from published scorecards for the yellow tees; to show another set of tees, change `tee` there.

## Scoring

- **Holes 1–6, scramble:** each captain (Pat, TD, Tim, Jake) enters one score per hole for the team. The lowest total over 6 holes gets 3 points, then 2, 1 and 0. Tied teams share the points for the places they cover.
- **Holes 7–12, alternate shot:** both partners enter the pair's score. One entry counts until the partner enters a different number. Then the hole is flagged for both of them and held until they agree. 4 matches, 1 point each.
- **Holes 13–18, singles:** each player enters their own score. A hole is decided once both players have entered. 8 matches, 1 point each.
- **Bonus points:** the organiser adds these, for example longest drive or closest to the pin, in half-point steps. Each award goes to a team.

- **Longest drive, hole 6 (GPS):** Pat (or Joe) stands on the tee and taps **Set the tee here**. Each player walks to their ball and taps **I'm at my ball**, and the phone averages several GPS readings and works out the yards. If the tee hasn't been set, players tap **I'm on the tee** before driving. Readings that are too weak, or not plausibly on hole 6, are refused.
- **Nearest the pin, hole 16:** players whose tee shot is on the green measure to the hole and enter feet and inches.
- **Contest points:** each contest is worth 1 point. The leader's team gets it "as it stands", and it counts as won once Joe taps **Confirm the winner** on the organiser page, which also closes entries.

A halved match is worth ½ to each side. Matches are counted in hole order, and holes played after a match is won don't change the result. Teams level on points share the place.

## Pages

| Page | Address | Who |
|---|---|---|
| Login | `/` | Everyone |
| Home | `/#/` | Logged-in players |
| Leaderboard | `/#/board` | Players from 23 Dec, and Joe |
| Matches | `/#/matches` | Players from 23 Dec, and Joe |
| My card | `/#/card` | Players from 23 Dec, and Joe |
| Organiser | `/#/admin` | Joe |
| Clubhouse screen | `/#/tv/<ADMIN_KEY>` | A TV or laptop. Joe can copy this link from the organiser page. |

## Organiser tools (Joe)

- **Player access:** open the full app to everyone early, or go back to the countdown. Use this to test before the day.
- **Player logins:** every PIN, and a private link per player that logs them straight in.
- **Scores and points:** add or remove bonus points, correct any score, and lock scores.
- **Records:** an activity log, a results download as CSV, and a clear-all that keeps a backup.

The server prints Joe's PIN in its log when it starts. That is how Joe logs in the first time.

## No signal on the course

- The app keeps working after it has been opened once with signal.
- Scores save on the phone straight away, and the top bar shows **Offline · 2 saved on phone**.
- Saved scores send automatically when signal returns.
- Each score carries the time it was entered, so an old offline entry can't overwrite a later correction.

## What's kept secret

- Team data lives in `event.js`, outside the public folder, so it can't be downloaded.
- Before 23 December, the server sends each logged-in player only their own name and colour.
- Nothing is shown without logging in, except the list of names.

## Running it locally

You need Node 18 or newer. There are no packages to install.

```
node server.js
```

| Setting | What it does |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `DATA_DIR` | Where scores, PINs and logins are saved (default `./data`) |
| `ADMIN_KEY` | Key for the clubhouse screen link |
| `OPEN_NOW=1` | Opens the app to everyone straight away |
| `PLAYER_PINS` | Fixed PINs in the form `joe=PIN,enda=PIN,...`, with a different 4-digit PIN for every player id. PINs and private links then never change, even if saved data is lost. Keep this in Render's settings, never in the code. |

Run the tests with `npm test`.

## Hosting on Render (recommended)

This folder includes `render.yaml`, which sets everything up in one go. It creates the smallest paid instance in Frankfurt (closest to the UK) with a 1 GB disk for the scores, plus a generated `ADMIN_KEY`.

1. Put this folder in a private GitHub repository.
2. On render.com, choose **New → Blueprint** and pick the repository. Approve the plan it shows.
3. When it's live, open **Logs** and note Joe's PIN.
4. Open `https://<your-app>.onrender.com`, log in as Joe W, and use **Organiser tools → Open the app to everyone now** to test with a few phones.
5. Before sending PINs out: **Clear all scores**, then **Back to the countdown**.
6. After the event: download the results CSV, then suspend or delete the service so it stops billing.

## Changing names, teams, dates or the draw

Edit `event.js` and redeploy. This covers `opensAt`, `teeTime` and `organisers` too. Keep the `id` values unique.
