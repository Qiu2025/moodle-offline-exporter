<p align="center"><b>English</b> · <a href="README.es.md">Español</a></p>

# Moodle Offline Exporter

A Chrome and Edge extension that saves a whole Moodle course as an offline copy. It looks like the original, and its files are sorted by section and open directly.

<p align="center"><img src="docs/screenshot.png" width="640" alt="The export page halfway through a course: a progress ring, page and file counts, and one tile per saved item"></p>

## Install

1. Choose **Code → Download ZIP** on GitHub and unzip it into a folder you will keep. The extension runs from there.
2. Open `chrome://extensions` (`edge://extensions` in Edge) and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder that contains `manifest.json`.

## Use

1. Log in to Moodle and open the course.
2. Click the extension's icon, then the large button. Allow access to your Moodle and choose where to save. If no folder prompt follows, click the button again.
3. Wait for the ring to close. Keep the export page and the two tabs it opens until then.
4. Open `index.html` in the course folder.

A lock means the session expired or the network dropped. Click it, log in, and return to the export page to continue.

### Options

All are off by default, which suits most courses.

| Option | Default | When on |
| --- | --- | --- |
| External images | Off | Also saves images hosted on other sites. Needs access to all sites. |
| Lessons · SCORM | Off, skipped | Opens them too. This may start a timer or record an attempt. |
| File size | No limit | Skips files larger than the number of MB you enter. |

## What you get

```
Course name/
  index.html         the course page
  files/             PDFs, documents and videos, by section and activity
  pages/             forums, quiz reviews, assignments, grades and other pages
  assets/            styles and icons
  report.html        what failed, was skipped, or is on another site
  export-data.json   used by the next export to skip files already saved
```

Export to the same place again to update the pages and add new files.

## What does not work offline

- Content on other sites, such as YouTube, Drive or Teams. The report lists the links.
- H5P activities, which are saved as a picture of their first screen.
- Anything that needs the server, such as searching, posting or submitting.

## Privacy

- The extension uses the session already open in your browser. It never sees your password and sends your data nowhere.
- It opens only pages you can already see, and does not submit or edit anything. Moodle logs these visits like any others, and activities that complete on viewing may be marked as done.
- The copy contains your teachers' material, your grades and classmates' names in forums. Do not publish it.

## Compatibility

Tested on Moodle 4.5 with the default theme (Boost). Other versions and themes may need adjustments. The interface is in English, Spanish and Chinese, following the browser.

## Code

| File | Purpose |
| --- | --- |
| `background.js` | Finds the course when the icon is clicked |
| `app.html` `app.css` `app.js` | The export page |
| `rules.js` | Which links may be opened, and file names |
| `crawler.js` | Opens pages, downloads files, rewrites links |
| `capture.js` | Waits for a Moodle page to load and captures it |
| `offline.js` | Sections and menus in the offline copy |
| `i18n.js` `_locales/` | Translations |
| `tests/` | Automated tests, not needed to use the extension |
