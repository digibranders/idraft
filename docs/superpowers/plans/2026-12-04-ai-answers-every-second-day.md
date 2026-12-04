# AI answers every second day, from the day a project starts

Decided by the owner on 2026-12-04. The AI answers are collected on alternate days counted from the day a
project starts: started on a Monday, the days are Monday, Wednesday, Friday, Sunday, Tuesday and so on, whatever
the weekday; started on a Tuesday the project has its own days. One schedule asks every active prompt on every
platform that is on. A prompt added between two windows is asked in the next window with all the others (100
prompts on Monday, 50 more on Tuesday: Wednesday asks all 150), so its first point on a chart is that window.

## Slices

1. **Schedule (this slice).** A new cadence `every_two_days` with an `anchor_date` on `ops.schedules` (migration
   0058); the domain rule (`idraft.domain.schedules`); `ensure_ai_schedule` makes one schedule anchored on the
   local day it is made; the base plan says `run_every_days=2` instead of `runs_per_week=4` (cost and answer
   estimates follow: 365 days over 12 months, a run every 2 days); the schedules API takes `anchor_date` and the AI
   workload takes only this cadence, one schedule per project; the web says "every other day" where it said four
   times a week. The migration replaces the four default weekly schedules (Sunday, Monday, Wednesday, Friday) of a
   project with one: the schedule whose next window is first keeps its row and is anchored on the local day of that
   window, so no window is lost or doubled; the other three are deleted (rows stay, runs name them); a project
   whose schedules a person changed is left alone.
2. **Run-day series (API).** Points of the trend reads are the run days instead of the weeks (`granularity=day`
   on the series), with the pooling rule (R7) decided per run.
3. **Trend card (web and preview).** The rate over time draws a date on every run day; Compare and last year
   align day for day; the CSV column becomes the day.

## Edge cases

- Changing the window time or the anchor of a schedule: the next window is after now on the new grid, outside a
  day a window already ran in (`next_after_change`).
- Pausing and resuming keeps the grid; the next window is the next day of the grid after resuming.
- A clock change moves nothing: the rule is a local day and a local time.

## Not in this slice

The mock cost figures of the web mocks (`src/mocks/prompt-lint-rules.ts`) still use their own runs per week; they
are fixtures, and the API's figures are the ones in `idraft.domain.ai_engines`.
