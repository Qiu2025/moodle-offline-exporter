# Moodle offline exporter

A small browser extension that saves Moodle courses as copies that open offline.
Plain HTML, CSS and JavaScript, without a framework or build step.

## Commands

```bash
npm ci --prefix tests                   # once
npm run types --prefix tests            # type check, configured in tests/tsconfig.json
npm test --prefix tests                 # link rules, file names, interface text
npm run test:browser --prefix tests     # full export in a real Chromium
for f in *.js export/*.js ui/*.js; do node --input-type=module --check < "$f" || echo "$f"; done
```

CI runs the same checks on every pull request.

Types come from JSDoc comments, and those shared by several modules are declared
in `tests/types.d.ts`. Correct the type or the code instead of adding
`@ts-ignore`.

The browser tests use a small mock Moodle, with site permissions and the folder
picker stubbed. After changing the crawler or page capture, also export a course
from a real Moodle and open the copy offline, or say that this was not done.

## What must stay true

- Links are opened by allowlist only. Never open one that could submit, delete,
  start an attempt or a timer, or sign the user out, unless they opted in.
- Never write session keys or login tokens to the exported copy.
- Send nothing anywhere except the requests needed to read the course.
- Ask for the narrowest browser permission that works.
- Treat everything read from a page as untrusted.
- Anything that was not saved is reported when the export ends.
- Options that could affect a student's grades need explicit confirmation: an
  inline warning explains the consequences, and its primary button declines.

## Interface

- Reuse existing patterns before adding new ones. Rows expand in place; do not
  use dialogs or nested scrolling.
- Never make the user answer, wait or click for something the program can work
  out. Avoid layout shifts.
- Support light and dark mode and keyboard use.
- Text lives in `_locales`, never in the code. It does not end with a full stop.
- Longer explanations belong on the help page, phrased as user questions.

## Repository

- Update `README.md` and `README.es.md` together.
- Pull request titles follow Conventional Commits, at most 72 characters, with
  an optional scope: `ui`, `export` (crawling and saving), `rules` (which links
  are followed) or `viewer` (the saved copy). Use precise, idiomatic wording:
  `fix(ui): resume immediately after login`, not `come back at once after a
  login`.
- Descriptions explain the problem and its cause, then the change, and name the
  code involved: `The test didn't reset site.hits, so requests from earlier
  tests could make it fail`, not `It relied on an earlier test to clear the
  list`.
- Squash-merge with the pull request title and description as the message,
  excluding any tool-generated footer.
- Merging a new version in `manifest.json` publishes a release. Follow SemVer,
  and never edit or replace a release.
- Never include course content, exported files or personal data. Use
  `example.com` in examples.

## Decisions

Settled decisions and their rationale. Do not revisit them without new information.

- No code to support copies or settings saved by earlier versions: the project is
  new and has no users yet, so it would only add complexity.
- No framework or build step: the extension is small, and its source is what
  users install.
- The interface is in English only, until the maintainer asks for another
  language: the copy still changes often, which makes translations costly to maintain.
