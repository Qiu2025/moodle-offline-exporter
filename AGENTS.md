# Working agreement for coding agents

A small browser extension in plain HTML, CSS and JavaScript. Keep it that way.

## Before changing code

Read this file and `README.md`, then the current source, `git status` and the
recent commits. The source is the truth; do not assume an earlier plan was
carried out.

## Talking to the owner

- Keep it short: a few lines, in the owner's language and a user's words.
- Leave out file names, function names and test details. Those belong in the
  commit message.
- Say what changed, how it looks, and whether it is good enough to ship.
- Flag a real risk in one sentence.
- Offer choices between outcomes, not implementations.
- For anything visual, show a screenshot.

## Scope

- Make the smallest correct change that completes one visible improvement.
- No framework, build step or dependency unless the task needs one.
- No abstraction without a current use, and no large refactor mixed into a
  feature.
- Fix the root cause in the shared code, not in every caller.
- Finish it or leave it out: no option that does nothing, no text explaining
  away odd behaviour.
- Fail loudly. Whatever was not saved must appear at the end of the export.
- Ask rather than guess about anything outside the repository.
- Preserve unrelated changes in a dirty worktree.
- Update `README.md` and `README.es.md` together when behaviour or structure
  changes.
- The project is written in English: code, comments, docs, commits. Text a user
  sees lives in `_locales`, in every language there, never in the code.

## Design

Minimal, and no unneeded explanation. The best design says what it means through
visual elements, not through a pile of text.

- Show it before writing it: an icon, a shape, a colour or a position first, and
  words only for what those cannot say.
- One main action per screen. What is secondary is folded or left out.
- A drawing does not explain itself: each part has its name under it. The courses
  are on the left and the folder on the right, in two equal columns. The drawings
  and the main button stay in the same place from the first click to the end, and
  the name under the courses says how it is going.
- Use the structures there are before making another, so that every screen looks
  known: the courses are always the list on the left, and its rows open in place.
  No dialogs, and no lines or boxes to separate things: space does that.
- What an option includes is said in one line under it, always visible, not on
  hover. Longer answers go to the help page, as questions a user would ask.
- What may cost the user a grade is not turned on by one click: a red panel in its
  place says what can happen, and its main button is the no.
- Only the page scrolls, never a list inside it. A long list to read starts with
  its first rows and a button for the rest, and the main button stays in sight.
- Say things in the user's words, short, and name the result rather than the
  mechanism. An option says what it includes or skips, and what it risks.
- Text stays where a wrong guess would cost the user something, such as a
  permission or a step that cannot be undone.
- Never ask, or make the user wait or click, for what the program can work out.
- Motion only to show that something is going on, never as decoration.
- Nothing flashes, jumps or changes under the user's eyes while a page opens.
- An empty state is hidden or useful, not a sentence saying that it is empty.
- A number means one thing: do not show as new what was already there.
- No text of the interface ends in a full stop, and one sentence is enough.
- One count on each line, with no separators between facts.
- A list has two columns that never move: what it is on the left, one fact about
  it on the right, and the same kind of fact in the whole list.
- Of several courses, the headline, the badge and the marks in the list count the
  same thing: the courses that lack something.
- The headline says how it ended. What is new or missing in detail is in the list.
- Everything fits the window, is readable in light and dark, and works with the
  keyboard.

## Safety of the exporter

- Links are opened by allowlist only. Never open one that could submit, delete,
  start an attempt or a timer, or sign the user out, unless they opted in.
- Never write session keys or login tokens to the exported copy.
- Send nothing anywhere except the requests needed to read the course.
- Ask for the narrowest browser permission that works.
- Treat everything read from a page as untrusted.

## Git

- Work on a branch from the latest `main`, named `claude/<short-topic>`. Never
  push to `main` directly.
- One topic per pull request; a new topic gets its own branch. Do not stack.
- Commit, push and open the pull request when the work is ready, without
  asking. The owner has handed over the repository: once the checks pass on the
  final commit, squash-merge it yourself. Ask first only about what cannot be
  undone or changes who can see the project.
- Commit and pull request titles follow
  [Conventional Commits](https://www.conventionalcommits.org):
  `type(scope): summary`, imperative, lower case, no full stop, at most 72
  characters. Mark a breaking change with `!` and a `BREAKING CHANGE:` footer.
  - Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`,
    `ci`, `chore`. `style` is code formatting only; a change to how the
    interface looks is `feat` or `fix`.
  - Scopes, optional: `ui`, `export` (crawling and saving), `rules` (which
    links are followed), `viewer` (the saved copy).
- The body, wrapped at 72 columns, says why, then what was verified, what was
  not, and any remaining risk. A trivial change needs no body.
- A pull request description says in a few lines what changes, why, and how it
  was checked.
- The version in `manifest.json` follows [SemVer](https://semver.org). Change it
  when `main` is worth releasing: the merge then publishes a release with the
  ZIP that users install. A release is never edited or replaced; fix forward.

## Privacy

Nothing private goes into code, comments, commits, branch names, pull requests
or issues: no names, email addresses, account IDs, credentials, course content
or exported files. Use `example.com` in examples. The attribution a tool adds is
fine, including a `Co-Authored-By: Claude` trailer and a link to the session.

## Verification

Always run, and CI runs the same on every pull request:

```bash
cd tests && npm ci   # once
for f in ../*.js; do node --input-type=module --check < "$f" || echo "$f"; done
npm test               # which links are followed, file names, translations
npm run test:browser   # a full export in a real Chromium, opened offline
git diff --check
```

The browser test uses a small imitation of Moodle, and it grants the site
permission and picks the folder by itself. It does not prove that the exporter
works on a real Moodle, so for a change in crawling or capturing, also export a
course from one and open the copy offline. For a change in looks, check light
and dark.

A new behaviour gets its check in the same change. Never loosen a check to let
a change through without saying why. State exactly what was and was not tested.
