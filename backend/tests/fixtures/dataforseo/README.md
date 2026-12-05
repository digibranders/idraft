# DataForSEO fixtures

**Synthetic.** Every file in this folder was written by hand from DataForSEO's documentation, not
captured from the API. They have the documented shape and fields, and nothing more is claimed for
them. Spike S-01 (`backend/spikes/s01_billing_and_tags.py`, see `docs/spikes/README.md`) keeps
real answers in `captured/`; those replace these files (plan
`docs/superpowers/plans/2026-09-30-dataforseo-raw-storage.md`, decision D8).

The exception is `bing/`: answers captured from the live API for the Bing design's phase 0. Its
own README says what each file is.

Points S-01 checks against the real API before anything depends on them:

- `id_list.json`: that the task's `tag` comes back under `metadata` when `include_metadata` is
  true.
- `user_data.json`: the paths of the balance (`money.balance`), the calls allowed per minute
  (`rates.limits.minute.total`) and the day's spend (`money.statistics.day.total`).
- `task_post.json`: that `data` echoes the posted task, `tag` included, for refused tasks as
  well as accepted ones; that a task without `people_also_ask_click_depth` is taken (the
  documented values are 1 to 4, so 0 is never sent); that a keyword with `%25` and `%2B` is
  searched with `%` and `+`.
- `id_list.json`: that `result_count` is the number of items in `result`.
- `locations.json`: nine of the locations `GET /v3/serp/google/locations` lists, with the
  documented fields (`location_code`, `location_name`, `location_code_parent`,
  `country_iso_code`, `location_type`). It also fills a local database without credentials:
  `uv run --env-file .env.worker python -m idraft.worker.sync_locations --from-file tests/fixtures/dataforseo/locations.json`
  (see `backend/README.md`, "Locations").
- `keyword_overview_live.json` (Labs, step 5): that items come back with the keyword in lower
  case (the adapter matches them without case and with spaces collapsed); that a keyword Labs
  knows nothing of is left out of `items`, not listed with nulls; that `competition` is a float
  from 0 to 1 and `competition_level` the string; that `monthly_searches` is newest first; that
  the task's `cost` is $0.012 plus $0.00012 per item returned; and the longest keyword Labs takes
  (the adapter refuses more than 80 characters on its own, without sending it, so one long
  keyword does not fail a call of 700).

Tags in these files are for installation `test`, task 35 (`z` in base 36), attempt 1 and run
`0192f0a1-3c44-7e10-8a51-2b7d9c0e4f11`.
