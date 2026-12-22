Wishes of the owner after trying 1.14.0 (22 Dec), for the redesign:
1. Start screen, message notMoodle: delete the sentence "Abre el tuyo y copia su direccion." (all languages).
2. Option external files: delete the sentence "Pide acceso a todos los sitios, solo mientras exporta." (all languages; READMEs keep saying it).
3. Dialog "Incluir actividades interactivas?": its two buttons feel the wrong way round; swap them (content and place), keep the safe choice as the one Escape gives.
4. Asked why external files are not on by default if there is no risk: waiting for their answer.
The start screen flow itself was tried on the real site and is right: do not change it.
"Open the copy" goes in as 1.15.0 with a temporary button in finish(); the redesign rebases on it.
# Course -> folder redesign: notes to resume (worktree wt-frame, branch claude/frame, worktree clean, not pushed since the rebase)

## Done: rebased on origin/main e51b6cd (1.14.0), three finished commits, no wip
- 6e5431d fix(ui): say why nothing happens, and name what is missing
- e86c319 feat(ui): show the course and its folder, and ask for the folder first
- 3038407 feat(ui): say how it goes and how it ended, over the same picture (READMEs, screenshot, AGENTS.md line included)
Skills run on rendered screens: ui-review, ui-polish, ux-copy (twice), accessibility-review; findings fixed.

## Tests
- Before the rebase: each of the 3 commits passed the full set with this machine's Chromium.
- After the rebase, last commit only, CI's Chromium (PLAYWRIGHT_BROWSERS_PATH=start-work/ci-browser/b LANG=C.UTF-8), 7 parts:
  every test passes, but parts 5 and 6 FAILED AS A FILE: "Error: Target crashed", unhandled, a tab crashing about 2 s into a test.
- OPEN: is the crash ours? Same 4 tests of part 5 plus others: main 0 crashes in 5 runs, claude/frame 1 in 4; as parts, 5 crashed
  2 of 2 and 6 crashed 1 of 2. Suspicion: ours, not proven (few runs; log-obase-*/log-opn-* of the other agent also had it).
  Not looked at: which tab crashes (page.on('crash') in the tests), and whether 6e5431d or e86c319 have it too.
- Not run after the rebase: commits 1 and 2 alone, npm test, the set with this machine's Chromium.

## Left
1. The crash above. CI would be red with it.
2. owner-wishes.md 1 to 3 (none started). 4 waits for the owner. Screenshots after that.
3. Rebase on 1.15.0 ("Open the copy"): its place is LOOK.done in app.js + $('go').onclick, openCopy(place, result.folder), or
   openCopy(place) for several; drop the temporary button in finish(); `store` moves to open.js. If the chosen folder is the
   copy of the course itself, place.name === folder (see `folder` in finish()).
4. Before/after images, Spanish, dark, all states: not made. In rev-ux: shots/ = before (1.13.1), then
   O=final bash see.sh result/x.png 5 .4 '.' S=dark W=1280 and pair.py. start/ = start screens now.
5. see.sh ... A=1 (contrast, targets, tab order) once more: not repeated after the last accessibility fixes.
6. Report by SubagentHandback.

## Tools
t-frame.sh (all, 7 parts at once, D=worktree, T=seconds a part), rev-ux/build/part.sh 1 2 3 (parts one by one, honours the env),
rev-ux/see.sh, jump.js, real.js (a real export with a log of what the screen says).

## Decisions, against the mock-ups
"Items" and not "files" missing (also pages and images); no MB at the end; several courses: headline counts missing items or
unfinished courses, equal to the badge (99+); "Continue" for a partial copy, "Try again" for a failure; "Only online" = skipped + external;
blocked own files (search, menus...) are a row apart and do not count as missing; smaller drawing in low windows.
