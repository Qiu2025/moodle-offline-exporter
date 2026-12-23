<p align="center"><b>English</b> · <a href="README.es.md">Español</a></p>

# Moodle Offline Exporter

A Chrome and Edge extension that saves an entire Moodle course for offline use. The copy looks like the original, with files organised by section. Clicking an item opens its content directly, regardless of how the teacher configured it, and Ctrl + click opens it in a new tab.

<p align="center"><img src="docs/screenshot.png" width="640" alt="The export page while saving a course: progress for both stages on the left, the destination folder on the right, and the number and size of saved files in between"></p>

## Install

1. Download the ZIP from the [latest release](https://github.com/Qiu2025/moodle-offline-exporter/releases/latest) and unzip it to a permanent location. The extension runs from that folder.
2. Open `chrome://extensions` (`edge://extensions` in Edge) and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder that contains `manifest.json`.

To update, replace the contents of that folder with the new release and click the reload arrow on the extension's card.

## Usage

1. Log in to Moodle and open the course.
2. Click the extension icon. The page lists your courses, with the current one selected. The first time, click **Choose folder** to set the destination; to change it later, click the folder. Browsers do not allow Documents, Desktop or Downloads to be selected directly, but a subfolder works. If the folder already contains other files, courses are saved to a `Moodle` subfolder. Your choice is remembered.
3. Click **Save course** and grant access to your Moodle site and the folder.
4. Wait for the course to be downloaded and the offline copy to be created. Until then, keep the export page and the collapsed “Saving…” tab group open, as pages are loaded there.
5. Click **Open** (or **Open my courses** if you saved several), or open `index.html` in the course folder at any time. The results also list new files and anything that could not be saved, with the reason.

If you click the icon outside Moodle, enter your Moodle address and the extension finds your courses. It only shows Moodle if you need to log in, then closes that tab and returns to the export page. If the address links to several Moodle sites, you can choose the right one.

To save several courses, select them in the list. The date next to a course shows when it was last saved. You can also open the list by clicking the icon on your Moodle dashboard. Courses are saved one at a time, each in its own folder, and `Moodle.html` in the parent folder lists and searches all of them. If one fails, the others continue, and you can retry it at the end.

Progress is shown in the tab title, so you can keep working in other tabs. You receive a notification when the export finishes or requires you to log in. Interruptions are handled as follows:

- **Your session has expired**: click **Log in**. After you log in, the tab closes and the export resumes.
- **No connection** or **Moodle is not responding**: the export resumes automatically.
- **You stop the export or close one of its tabs**: the pages already downloaded are saved as a working copy, and the results list what is missing. Click **Continue** to resume. An existing complete copy is left untouched.
- **Antivirus software or the browser blocks a file**: the export continues, and the results list the blocked file. If the copy itself depends on that file, they also list the affected features, such as search.

Exporting to the same folder again reloads the pages but downloads only missing or updated files, and lists what is new.

For answers to common questions, click the question mark in the bottom right corner.

### Options

The defaults suit most courses. Your choices are remembered, except **Include lessons and SCORM**, which is always off when the page opens.

| Option | Default | Description |
| --- | --- | --- |
| Include external files | On | Also saves images and publicly accessible files that the course links to on other sites, including Google Drive and Docs, Dropbox, SharePoint, and direct links to PDFs and videos. Your accounts on those sites are not used, so private files are not saved. This requires access to all sites, which the browser asks you to approve and which is revoked when the export finishes. If you decline, the option is turned off and the course is saved without these files. |
| Skip files over 100 MB | Off | Skips larger files, which remain as links to Moodle. The limit is configurable. |
| Include lessons and SCORM | Off | Also opens lessons and SCORM packages, which may affect your grades. The page explains the risks and asks for confirmation first. See [Traces left in Moodle](#traces-left-in-moodle). |

## Output

```
Course name/
  index.html         the course page
  files/             PDFs, documents and videos, by section and activity
  pages/             forums, quiz reviews, assignments, grades and other pages
  assets/            styles, icons and the search index
  export-data.json   used by the next export to skip files already saved
```

Every saved page has a search box: click the magnifying glass or press `/`. Search covers pages and the contents of PDF, PowerPoint, Word, Excel and OpenDocument files, and opens PDFs at the matching page. Scanned documents and legacy `.ppt` and `.doc` files can only be found by name.

## Offline limitations

- Content hosted on other sites, such as YouTube or Teams, remains as links. **Include external files** saves publicly accessible files.
- H5P activities are saved as an image of their first screen.
- Features that require the server, such as posting or submitting work, are removed from the copy, along with the site menus.

Relative times such as “2 days late” reflect the date of the export, which is shown at the bottom of each page. The button next to the search box toggles light and dark mode.

## Traces left in Moodle

The extension opens every page of the course with your account, so Moodle records the visits.

| Trace | Default | With lessons and SCORM |
| --- | --- | --- |
| Log entries for nearly every page within a few minutes, visible to teachers | Yes | Yes |
| Activities marked as complete when viewed, which may unlock others | Yes | Yes |
| Forum posts marked as read, if the forum tracks this | Yes | Yes |
| The same for linked activities in your other courses | Yes | Yes |
| Lessons started, including their timers | No | **Yes** |
| SCORM attempts recorded, which may be limited | No | **Yes** |
| Work submitted, quizzes started, votes, posts, messages or settings changed | Never | Never |

You cannot undo these changes. If this is a concern, save the course after completing the coursework, but before you lose access: some universities remove students soon after a course ends. Your saved copy is not affected.

External tools and unknown activity types are never opened: a tool could receive your name and email address, and the effects of an unknown activity cannot be predicted. In addition to Moodle's built-in activities, the extension supports Attendance, Group choice, Journal, Lightbox Gallery, Questionnaire and Scheduler, which only record the visit. Skipped activities are listed with their links when the export finishes.

## Privacy

- The extension uses your existing browser session. It never reads your password, has no server of its own and does not track you.
- It stores only your options, the last folder used, your Moodle address and your export history (course, date, folder and file counts), all locally on this computer. To delete the history, click **Clear history** on the help page. Saved copies are not affected.
- Pages load as they do when you visit them, so embedded content such as YouTube videos is requested from its host. The same applies to linked public files, unless you turn off **Include external files**. Your accounts on those sites are not used.
- Scripts in course pages are removed from the copy. Websites uploaded to the course as files keep their scripts, as they would if you downloaded them from Moodle, but **Open** displays them without scripts, so some may look incomplete. If you trust them, open them from the folder instead.
- **Open** displays pages in a sandbox without access to the extension or the network. Nothing leaves your computer unless you click a link to another site.
- The copy contains your teachers' material, your grades and classmates' names from forums, so you should not share it.

## Compatibility

Tested on Moodle 4.5 and 5.1 with the default theme (Boost), and on 4.5 with Classic. Other versions and themes may need adjustments. The interface is in English.

## Code

| File | Purpose |
| --- | --- |
| `background.js` `detect.js` `access.js` | Finds the user's Moodle, the open course and the list of courses |
| `app.html` `app.css` `app.js` | The export page |
| `ui/page.js` `state.js` `dom.js` `format.js` | What its modules share: the current data, what each state shows, and helpers |
| `ui/connect.js` `courses.js` `folder.js` `options.js` | Find a Moodle, and choose courses, folder and options |
| `ui/run.js` `progress.js` `attention.js` | Save the chosen courses, show the progress and notify the user |
| `ui/summary.js` `results.js` `history.js` | Show the results and earlier exports |
| `help.html` `help.js` | The help page |
| `export/exporter.js` | Runs the export of a course, from the first page to the finished copy |
| `export/crawler.js` `rules.js` `outline.js` | Find the pages and files of the course, and decide which links may be opened |
| `export/tabs.js` `capture.js` | Load pages in background tabs and capture them |
| `export/network.js` `downloader.js` `stopper.js` | Make requests, download files, and pause or stop the export |
| `export/disk.js` `state.js` `library.js` | Write to the folder, record what was saved, and list the courses in it |
| `export/rewrite.js` `clean.js` `assets.js` | Turn captured pages into ones that work offline |
| `export/search.js` `texts.js` | Build the search index, including the text inside documents |
| `export/common.js` | Timeouts, errors and helpers shared by the modules above |
| `open.js` `copy.html` `copy.js` | Show a copy from the extension |
| `frame.html` `frame.js` | The sandbox where its pages are drawn |
| `offline.js` `theme-copy.js` | Sections, menus, search and colours in the offline copy |
| `vendor/` | [PDF.js](https://mozilla.github.io/pdf.js/), which reads PDFs |
| `i18n.js` `_locales/` | The texts of the interface |
| `tests/` | Automated tests, not needed to use the extension |
