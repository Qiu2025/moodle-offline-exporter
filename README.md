<p align="center"><b>English</b> · <a href="README.es.md">Español</a></p>

# Moodle Offline Exporter

A Chrome and Edge extension that saves a whole Moodle course as an offline copy. It looks like the original, and its files are sorted by section and open directly: a click leads to the content itself, however the teacher set it to open, and Ctrl + click opens it in a tab.

<p align="center"><img src="docs/screenshot.png" width="640" alt="The export page halfway through a course: on the left the course, at 64%, with its two stages; on the right the folder it goes to; and between them how much is saved"></p>

## Install

1. Download the ZIP from the [latest release](https://github.com/Qiu2025/moodle-offline-exporter/releases/latest) and unzip it into a folder you will keep. The extension runs from there.
2. Open `chrome://extensions` (`edge://extensions` in Edge) and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder that contains `manifest.json`.

To update, replace the contents of that folder with the new release and click the reload arrow on the extension's card.

## Use

1. Log in to Moodle and open the course.
2. Click the extension's icon. The page shows your courses, with the open one ticked, and the folder they go to: the first time, click **Choose folder**; later, click the folder itself to change it. The browser does not accept Documents, Desktop or Downloads themselves, but it does accept a folder inside them; if yours has other things in it, the courses go into a `Moodle` folder there. The folder is remembered.
3. Click **Save course** and allow access to your Moodle and to the folder. The pages are read again each time, but files already saved there are not downloaded again.
4. Wait while it downloads the course and creates the offline copy, until it says that the course is saved. Until then, keep the export page and the folded group of tabs called “Saving…”: the pages are read there.
5. Click **Open** (**Open my courses** if you saved several), or open `index.html` in the course folder whenever you like. The page also shows what is new since the last time, and what is missing, with its reason.

If you click the icon outside Moodle, type the address of yours. The extension finds your courses there, and shows you Moodle only if you have to log in; then it closes that tab and comes back by itself. If the address is a page that links to several Moodles, it asks which one is yours.

For several courses, tick the ones you want. The date beside a course is when you last saved it. Clicking the icon on your Moodle dashboard opens the same list. They are saved one after another, each in its own folder, and `Moodle.html` next to them lists them all and searches in all of them at once. A course that fails does not stop the rest; to try it again, click the button at the end.

The tab's title shows the progress, so you can do something else meanwhile. A notification tells you when it ends or needs you to log in. If something gets in the way:

- **Your session has expired**: click **Log in**. Once you are in, that tab is closed, and the export page comes back and continues.
- **No connection**, or **Moodle is not responding**: it continues by itself.
- **You stop it, or close a tab it uses**: what was already read becomes a copy that works, and the export says what is missing; **Continue** goes on from there. A complete copy from before is left as it was.
- **The antivirus or the browser blocks a file**: the export goes on without it and names it at the end. If it is a file of the copy itself, it says what the copy cannot do without it, such as the search.

The question mark at the bottom right opens a page with answers to common questions.

Exporting again to the same place downloads only the files that are missing or have changed, and says what is new since the last time.

### Options

They are under the button, and the defaults suit most courses. Your choices are remembered, except **Include lessons and SCORM**, which is off again every time.

| Option | Default | When on |
| --- | --- | --- |
| Include external files | On | Also saves images and public files that the course links to on other sites: Google Drive and Docs, Dropbox, SharePoint, and direct links to PDFs, videos and the like. Your accounts on those sites are not used, so a file only you can open is not saved. Needs access to all sites, which the browser asks for and which is given back when the export ends. If you refuse, the option turns off and the course is saved without those files. |
| Skip files over 100 MB | Off, no limit | Leaves out larger files, which stay as links to Moodle. You can change the size. |
| Include lessons and SCORM | Off, skipped | Opens them too, which may affect your grades. Before turning it on, the page says what can happen and asks again. See below. |

## What you get

```
Course name/
  index.html         the course page
  files/             PDFs, documents and videos, by section and activity
  pages/             forums, quiz reviews, assignments, grades and other pages
  assets/            styles, icons and the text for the search
  export-data.json   used by the next export to skip files already saved
```

Every saved page has a search box: click the magnifying glass or press `/`. It looks in pages and inside PDF, PowerPoint, Word, Excel and OpenDocument files, and opens a PDF on the right page. Scanned documents, and old `.ppt` and `.doc` files, are found only by name.

## What does not work offline

- Content on other sites, such as YouTube or Teams. The links stay on the pages. **Include external files** saves those that are public files.
- H5P activities, which are saved as a picture of their first screen.
- Anything that needs the server, such as posting or submitting. Those buttons and the menus of the site are left out of the copy.

Times such as “2 days late” stay as they were on the day of the export, which is written at the end of each page. The copy can be read in light or dark with the button next to the search.

## What it leaves in Moodle

Exporting means opening the course page by page with your account, so Moodle records it.

| Trace | Default | With Lessons · SCORM |
| --- | --- | --- |
| Log entries for nearly every page within minutes, visible to teachers | Yes | Yes |
| Activities that complete when viewed are ticked, which may unlock others | Yes | Yes |
| Forum posts marked as read, if the forum tracks it | Yes | Yes |
| The same for activities of your other courses that this one links to | Yes | Yes |
| Lessons started, with their timer | No | **Yes** |
| SCORM attempts recorded, which may be limited | No | **Yes** |
| Work submitted, quizzes started, votes, posts, messages, settings changed | Never | Never |

You cannot undo these yourself. If this matters to you, save the course once its work is done, but before you lose access: some universities remove students soon after a course ends. The copy you saved stays.

External tools and activity types the extension does not know are never opened. A tool could receive your name and email, and there is no telling what an unknown activity does. Besides Moodle's own activities, it knows these plugins, which only record the visit: Attendance, Group choice, Journal, Lightbox Gallery, Questionnaire and Scheduler. They are listed with their links at the end of the export.

## Privacy

- The extension uses the session already open in your browser. It does not read your password, and has no server of its own or tracking.
- On this computer it remembers only your options, the last folder, the address of your Moodle and a history of your exports: course, date, folder and counts. **Clear history**, on the help page, deletes it, and the copies stay.
- Pages load as they do when you visit them, so content embedded from other sites, such as a YouTube video, is requested from those sites. So are the public files the course links to, unless you turn off **Include external files**; your accounts there are not used.
- Scripts inside course pages do not run in the copy. Websites that someone uploaded to the course as files keep theirs, as when you download them from Moodle, but **Open** shows them without scripts, so some look incomplete there. Open those from the folder if you trust them.
- **Open** shows the pages shut in a frame that can use neither the extension nor the network. Nothing leaves your computer unless you click a link to another site.
- The copy contains your teachers' material, your grades and classmates' names in forums, so you should not share it.

## Compatibility

Tested on Moodle 4.5 and 5.1 with the default theme (Boost), and on 4.5 with Classic. Other versions and themes may need adjustments. The interface is in English.

## Code

| File | Purpose |
| --- | --- |
| `background.js` `detect.js` `access.js` | Finds the user's Moodle, the open course and the list of courses |
| `app.html` `app.css` `app.js` | The export page |
| `help.html` `help.js` | The help page |
| `rules.js` | Which links may be opened, and file names |
| `crawler.js` | Opens pages, downloads files, rewrites links |
| `capture.js` | Waits for a Moodle page to load and captures it |
| `clean.js` | Takes out of a page what only works online |
| `open.js` `copy.html` `copy.js` | Show a copy from the extension |
| `frame.html` `frame.js` | The sandbox where its pages are drawn |
| `offline.js` `theme-copy.js` | Sections, menus, search and colours in the offline copy |
| `texts.js` | Reads the text inside documents for the search |
| `vendor/` | [PDF.js](https://mozilla.github.io/pdf.js/), which reads PDFs |
| `i18n.js` `_locales/` | The texts of the interface |
| `tests/` | Automated tests, not needed to use the extension |
