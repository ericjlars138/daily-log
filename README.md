# TRT Tracker

A small personal app for tracking:

- **Weekly score**: a 0–100 score at the top of the Today screen for the last 7 days, built from how you feel (40 pts),
  workouts against your weekly goal (20), eating well (20) and staying on your injection schedule (20). Each part
  shows its points, what's helping and what's holding it back, plus the change from last week.
  - **Home-screen widget (Android)**: the score card's **Send to widget** opens the phone's share sheet; pick the
    "Weekly score" widget made in the Claude app and it shows the score, its parts and the last 8 weeks. Phones
    don't let a web app read into a widget, so send it again after you log. Without a share sheet the button copies
    the line, which you can paste into the widget's edit button. The widget's source is in `score-widget/` (not
    committed); the shared line's format is documented above `scoreShareText()` in `app.js`.
- **Daily check-in**: how you feel (1–10), did you work out, did you eat well, plus notes
- **Injections**: date, amount in mL (what you draw; the mg is worked out from your vial strength, and Settings → Log shots in switches to mg), compound, injection site, with a countdown to your next shot
- **Blood work**: total T, free T, estradiol, hematocrit, PSA, lipids and more, with trend charts, typical ranges, and how many days after a shot each draw was taken
  - **Read from your report**: in Add blood work, tap **Photo or PDF** to take a photo of the report or pick a
    screenshot or PDF. The numbers are read on your device (pdf.js for PDFs, Tesseract OCR for photos), fill in the
    empty boxes, and are highlighted so you can check them before saving. The draw date and lab are filled in when
    found, and common non-US units (nmol/L, pmol/L, mmol/L) are converted. The reader is downloaded from jsDelivr the
    first time you use it; your report is never uploaded.
  - **Import file**: on the Labs and Injections pages, adds blood draws and shots from a file
    (`{"kind": "add", "labs": [...], "markers": [...], "injections": [{"date": "2026-01-05", "volumeMl": 0.5}]}`)
    to what's already there. New markers are added, markers still on the app's default range take the range
    printed by your lab, and results you already entered for a draw date are kept. A shot's mg is worked out from
    the vial strength in Settings, and a week that already has a shot within 3 days is skipped. (Settings →
    Restore from backup, by contrast, replaces everything.)
- **History**: weekly score trend (at least 8 weeks), feel-score chart, workout and nutrition stats, every past day (tap one to edit it)
- **Layout**: one column on a phone; on a computer, Today becomes a two-column dashboard

Your entries are stored **only in the browser on the device you use**. Nothing is sent anywhere, and the
website below holds only the app itself, never your data. Use **Settings → Download backup** now and then:
clearing your browser data (or deleting the home-screen app) deletes the log.

## Use it on your phone

Open **https://ericjlars138.github.io/daily-log/** on your phone, then add it to your home screen:

- **iPhone (Safari):** tap the Share button, then **Add to Home Screen**, then **Add**.
- **Android (Chrome):** tap the ⋮ menu, then **Add to Home screen** (or **Install app**).

Open it from the home-screen icon from then on. It works offline after the first visit.

Each device keeps its own log. To move your log from one device to another, use **Settings → Download backup**
on the old one and **Restore from backup** on the new one (this replaces what's on the new device).

## Run it on this PC

You need [Node.js](https://nodejs.org) (no other installs). Double-click `start-tracker.cmd`, or run:

```
node server.js
```

Then open http://localhost:8787 and keep the window open while you use the app. Always use that same
address: browser storage is tied to it, so a different port shows an empty log.

## Publishing changes

The live site is served by GitHub Pages from the `docs/` folder of the `main` branch of
`ericjlars138/daily-log`. After changing the app, commit and push; the site updates in a minute or two:

```
git add -A
git commit -m "Describe the change"
git push
```

If you change the list of app files, also bump `CACHE` in `docs/sw.js` (for example `trt-tracker-v3`).

## Files

- `docs/index.html`, `docs/styles.css`, `docs/app.js`: the app
- `docs/lab-reader.js`: reads lab results from photos, screenshots and PDFs
- `docs/sw.js`, `docs/manifest.webmanifest`, `docs/*.png`, `docs/icon.svg`: offline support, install and icons
- `server.js`: tiny local web server (no dependencies)

This is a personal log, not medical advice. The lab reference ranges are common defaults; edit them in
Settings to match the ranges on your own lab report.
