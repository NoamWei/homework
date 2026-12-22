# Homework

A small installable app: courses, numbered homework, and your solution beside each exercise sheet.

Live at https://noamwei.github.io/homework/ (GitHub Pages, from the `main` branch root).

Only the app is public. Homework files never leave the device.

## Install it

- iPhone: open the address in Safari, then Share > Add to Home Screen.
- Android: open it in Chrome, then menu > Install app (or Add to Home screen).
- Computer: open it in Chrome or Edge and use the install icon in the address bar.

Install first and add homework afterwards. On iPhone the installed app keeps its own storage, separate from Safari.

## Your files

Everything is stored on the device you use. Clearing the browser's site data deletes it, so use "Save backup" regularly. The backup is a normal ZIP, sorted into course and homework folders. "Restore backup" loads it on another device.

After changing any app file, run `node tools/build.mjs` and commit `sw.js` with the change. Installed copies then offer an Update button.

Uses [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), in `vendor/`, shown by Folio's PDF view (`reader/pdf-view.js`).
