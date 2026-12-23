# Working agreement for coding agents

A small browser extension in plain HTML, CSS and JavaScript. Keep it that way.

## Before changing code

Read this file and `README.md`, then the relevant source, `git status` and
recent commits. The source is authoritative; do not assume that an earlier plan
was carried out.

## Talking to the owner

- Keep it short: a few lines, in the owner's language, without jargon.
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
- Finish a feature or leave it out: no options that do nothing, and no text that
  explains away odd behaviour.
- Fail loudly. Report anything that was not saved when the export ends.
- Ask rather than guess about anything outside the repository.
- Preserve unrelated changes in a dirty worktree.
- Update `README.md` and `README.es.md` together when behaviour or structure
  changes.
- User-facing text lives in `_locales`, in every supported language, never in
  the code.

## Design

Keep the interface minimal and avoid unnecessary explanation. Good design
communicates visually rather than through blocks of text.

### Layout

- Give each screen one primary action. Collapse or remove anything secondary.
- Use two equal columns: courses on the left, folder and options on the right.
  The illustrations and the primary button keep their position from start to
  finish, and the heading above the course list shows the current status.
- Label every illustration; it does not explain itself.
- Reuse existing patterns before adding new ones, so that every screen feels
  familiar. Courses are always listed on the left, and rows expand in place.
- Do not use dialogs. Separate content with whitespace, not lines or boxes.
- Only the page scrolls, never a list inside it. Truncate long read-only lists
  and add a "Show all" button. Keep the primary button visible.
- Lists have two fixed columns: the item on the left and a single detail on the
  right, of the same kind throughout the list.
- Everything fits the window, is readable in light and dark mode, and is
  keyboard accessible.

### Behaviour

- Never make the user answer, wait or click for something the program can work
  out.
- Use motion only to indicate activity, never as decoration.
- Avoid flashes and layout shifts while a page loads.
- Hide empty states or make them useful; do not just state that there is nothing
  to show.
- Options that could affect a student's grades need explicit confirmation: an
  inline warning explains the consequences, and its primary button declines.

### Interface text

- Prefer an icon, shape, colour or position. Use words for what those cannot
  convey.
- Be brief and use clear, standard, professional English: neither colloquial nor
  technical. Describe the result rather than the mechanism.
- Give each option a one-line description that is always visible, not shown on
  hover. Longer answers belong on the help page, phrased as user questions.
- Keep the text wherever a wrong guess would be costly, such as permission
  requests and irreversible steps.
- Do not end interface text with a full stop. One sentence is enough.
- Put each count on its own line, without separators.
- Numbers must be unambiguous: do not count existing files as new.
- The heading reports the outcome; the list holds the details. When several
  courses are saved, the heading, the badge and the markers in the list all
  count the same thing: incomplete courses.

## Safety of the exporter

- Links are opened by allowlist only. Never open one that could submit, delete,
  start an attempt or a timer, or sign the user out, unless they opted in.
- Never write session keys or login tokens to the exported copy.
- Send nothing anywhere except the requests needed to read the course.
- Ask for the narrowest browser permission that works.
- Treat everything read from a page as untrusted.

## Writing in English

Code, comments, docs, commits, pull requests and the interface are written in
English. Write the way an experienced, English-speaking engineer would: natural,
idiomatic and professional. Never translate word for word from another language.

- Use the established term instead of describing it: "resume", "retry",
  "fallback", "scrollbar", "inline", "session expiry", "layout shift".
- Start commit titles with a precise verb, such as add, remove, fix, prevent,
  support, replace, rename, move, restore or simplify. Avoid vague ones such as
  say, put, give, make, keep or go on.
- Name the change, not the scene: what the code now does, not a story about what
  the user sees.
- In a commit body or pull request, state the problem, then the change, then its
  effect, in complete sentences.
- Before committing, read the text again. If it would look out of place in the
  changelog of a well-known open source project, rewrite it.

| Instead of | Write |
| --- | --- |
| `fix(ui): say to save a course before losing access to it` | `fix(ui): recommend saving courses before access ends` |
| `feat(ui): courses and folder in two columns, and a help page` | `feat(ui): add two-column layout and help page` |
| `fix: come back at once after a login and close that tab` | `fix(ui): resume immediately after login and close the login tab` |
| `fix(export): go on without a file the antivirus blocks` | `fix(export): continue when antivirus software blocks a file` |
| `feat(ui): put the courses in the same list as the options` | `feat(ui): merge courses and options into a single list` |

This applies to new text and to any text you edit. Do not rewrite published
history to correct wording.

## Git

- Work on a branch from the latest `main`, named `claude/<short-topic>`. Never
  push to `main` directly.
- One topic per pull request; a new topic gets its own branch. Do not stack.
- Commit, push and open the pull request when the work is ready, without
  asking. The owner has delegated maintenance of the repository: once checks
  pass on the final commit, squash-merge it yourself. Ask first only about
  actions that are irreversible or change who can see the project.
- Commit and pull request titles follow
  [Conventional Commits](https://www.conventionalcommits.org):
  `type(scope): summary`, imperative, lower case, no full stop, at most 72
  characters. Mark a breaking change with `!` and a `BREAKING CHANGE:` footer.
  - Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`,
    `ci`, `chore`. `style` is code formatting only; a change to how the
    interface looks is `feat` or `fix`.
  - Scopes, optional: `ui`, `export` (crawling and saving), `rules` (which
    links are followed), `viewer` (the saved copy).
- The body, wrapped at 72 columns, explains why the change was made and notes
  any remaining risk. A trivial change needs no body.
- A pull request description briefly covers what changes, why, how it was
  tested, and what was not tested.
- The version in `manifest.json` follows [SemVer](https://semver.org). Bump it
  when `main` is ready for a release: merging then publishes one with the ZIP
  that users install. Never edit or replace a release; fix forward.

## Privacy

Nothing private goes into code, comments, commits, branch names, pull requests
or issues: no names, email addresses, account IDs, credentials, course content
or exported files. Use `example.com` in examples. Attribution added by tools is
fine, including a `Co-Authored-By: Claude` trailer and a link to the session.

## Verification

Always run the following. CI runs the same checks on every pull request:

```bash
cd tests && npm ci   # once
for f in ../*.js ../export/*.js ../ui/*.js; do node --input-type=module --check < "$f" || echo "$f"; done
npm run types          # type check of the JavaScript, configured in tests/tsconfig.json
npm test               # link rules, file names and translations
npm run test:browser   # a full export in a real Chromium, opened offline
git diff --check
```

The browser tests run against a small mock Moodle, with site permissions and the
folder picker stubbed. They do not prove that the exporter works on a real site,
so after changing the crawler or page capture, also export a course from a real
Moodle and open the copy offline. After a visual change, check light and dark
mode.

The types come from JSDoc comments; those shared by several modules are declared
in `tests/types.d.ts`. Annotate what the check cannot infer, such as records and
constructor options. Correct the type or the code instead of adding `@ts-ignore`.

Add tests for new behaviour in the same pull request. Never relax a test to get
a change through without explaining why. State exactly what was and was not
tested.
