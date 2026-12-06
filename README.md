<p align="center">
  <img src="assets/icon.png" width="112" alt="Seshd app icon: a seedling on a dark green tile" />
</p>

<h1 align="center">Seshd</h1>

<p align="center">
  A calm Pomodoro study timer for the desktop.<br />
  Breaks you actually take, a doodle page to fill them, and a garden that grows as you focus.
</p>

<p align="center">
  <a href="https://github.com/tannerrickert/seshd-study-timer/actions/workflows/build.yml"><img src="https://github.com/tannerrickert/seshd-study-timer/actions/workflows/build.yml/badge.svg" alt="Build status" /></a>
</p>

![The Seshd timer mid-way through a focus session, with today's totals on a taped paper card](docs/screenshots/timer.png)

## Why

Most Pomodoro timers are good at telling you when a break starts and bad at getting you to take it. Seshd can lock the screen behind a full-screen break countdown, then gives your hands something better to do than check your phone: a page to doodle on. Every doodle is kept, and every focus minute waters a small garden, so the history of your studying turns into something you can look at.

## Features

- **Focus timer:** 25 minute focus sessions, 5 minute breaks and a 15 minute break every fourth session, all adjustable. The timer follows the wall clock, so it stays right if the window is hidden, the laptop sleeps or the app restarts mid-session.
- **Protected breaks (opt-in):** When focus ends, the break opens full screen above everything else and counts down. There's a warning a minute before. You can still switch apps or quit, so it nudges without trapping you.
- **Doodle during any break:** The break page is a sheet of dotted paper with a few pens, undo and an idea prompt if you're stuck. On unprotected breaks it opens in a normal window from a button on the timer. Drawings save as you go, and reopening the page picks up where you left off.
- **Garden.** Each focus minute adds water to a watering can. Spend it on plants that grow through six stages to bloom, and each bloom opens a new plot.
- **Collage:** Every doodle lands on a wall grouped by day, taped up like a sketchbook. Open one to see it full size, or move it to the Trash if it didn't make the cut.
- **History:** This week's focus time against last week, your day streak, all-time totals, a 7-day chart and a log of the last two weeks.
- **Session alerts:** If you're in another app when a session ends, Seshd marks its Dock or taskbar icon and sends a silent notification.
- **A fresh start each day.** Coming back on a new day starts again at session 1. Days turn over at 4 AM, so late nights count as the same day.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/break.png" alt="A protected break: a countdown beside a sheet of dotted paper with a potted plant doodle in progress" /></td>
    <td width="50%"><img src="docs/screenshots/garden.png" alt="The garden: five plants at different growth stages with water buttons" /></td>
  </tr>
  <tr>
    <td align="center"><sub>A protected break with the doodle page</sub></td>
    <td align="center"><sub>The garden, watered by focus minutes</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/collage.png" alt="The collage: doodles taped up in rows grouped by day" /></td>
    <td><img src="docs/screenshots/history.png" alt="The History page: stat tiles, a 7-day bar chart and a list of recent sessions" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Every doodle, collected by day</sub></td>
    <td align="center"><sub>History: streaks, totals and the last 7 days</sub></td>
  </tr>
</table>

## Built with

[Electron](https://www.electronjs.org/) 43, [Electron Forge](https://www.electronforge.io/) and [Vite](https://vite.dev/), with plain JavaScript, HTML and CSS and no UI framework. The plants, the History chart and the app icon are all drawn as SVG in code.

### How it works

- **The timer:** The main window stores the moment the current period ends rather than counting down a number. Every tick works out the time left from the clock, so a hidden or throttled window can't drift. If Seshd was closed when a period ended, it catches up on restart, timing the next period from when the last one actually ended.
- **Two windows, one clock:** Breaks run in a separate window that counts down to the same end time. The protected one is a kiosk-mode, always-on-top window that blocks the usual close shortcuts. The doodle window for unprotected breaks is an ordinary window that follows pause and resume over IPC.
- **Process boundaries:** Pages run with context isolation and only see a small API exposed through a preload script. Every IPC handler in the main process checks which window sent the message. Doodles are written by the main process only after a PNG signature and size check. They're served back through a custom `seshd-doodle://` protocol that accepts only Seshd's own file names, so no page can ask for an arbitrary path.
- **Storage:** Settings, timer state, history and the garden live in `localStorage`. Doodles are PNG files in the app's data folder.
- **Accessibility:** The timer, settings, garden and History controls all work from the keyboard. The chart has a screen-reader table, animations respect reduced-motion settings, and the chart colors were checked for contrast.

## Run it locally

You need [Node.js](https://nodejs.org/) 22 or newer.

```sh
git clone https://github.com/tannerrickert/seshd-study-timer.git
cd seshd-study-timer
npm install
npm start
```

| Command | What it does |
| --- | --- |
| `npm start` | Run Seshd in development, with live reload for the pages |
| `npm run package` | Build the app for this computer into `out/` |
| `npm run make` | Build installers: a Squirrel `.exe` on Windows, a `.zip` on macOS, a `.deb` on Linux |
| `npm run icons` | Redraw the app icon in every format from `scripts/make-icons.js` (macOS only) |

### Download

Get the latest version for Windows, macOS (Apple silicon or Intel) or Linux from [**Releases**](https://github.com/tannerrickert/seshd-study-timer/releases/latest).

The builds aren't code-signed with a developer certificate yet, so your system will ask before opening them. On Windows, choose **More info → Run anyway**. On macOS, open the app once, then click **Open Anyway** in **System Settings → Privacy & Security**. macOS system notifications also need a signed build; until then Seshd uses its Dock badge instead.

Every pull request and push to `main` also builds all three on [GitHub Actions](https://github.com/tannerrickert/seshd-study-timer/actions/workflows/build.yml), with the installers under each run's **Artifacts**.

### Publish a new version

1. Bump `version` in `package.json` (for example to `1.1.0`) in a pull request, and merge it.
2. Tag the merged commit on `main` and push the tag:

   ```sh
   git switch main && git pull
   git tag v1.1.0
   git push origin v1.1.0
   ```

GitHub Actions builds all three platforms and publishes the release with its downloads and notes. The tag has to match the version in `package.json`, or the release stops before publishing.

## Project layout

```
src/
  main.js       Main process: windows, break enforcement, IPC, doodle storage, alerts
  preload.js    The small API each page can use
  renderer.js   The timer, settings and navigation
  garden.js     Garden and collage   ·  plants.js  plant drawings
  history.js    History page and chart
  break.js      The doodle page, for both kinds of break
index.html      Main window          ·  break.html  break and doodle window
assets/         App icon in every format
scripts/        Icon generator
```

## What's next

- Signed and notarized builds
- Optional sounds when a session ends

## License

[MIT](LICENSE) © 2026 Tanner Rickert
