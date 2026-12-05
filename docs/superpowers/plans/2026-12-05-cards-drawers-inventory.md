# Cards and drawers: quiet text inventory (Phase 1)

Read-only inventory for `2026-12-05-cards-drawers-quiet-text.md`, taken from `origin/develop` at d5dda2ab. The owner signs
it off before Phase 2. No code was changed.

How it was made: every `className="type-meta` hit under `apps/web/src/features` and `components/app` (310 lines, tests
excluded) was resolved to its English string in `messages/en.json`, then the card and drawer props that carry a sentence
(`footnote`, `note`, `description`, `scrollHint`, `InspectorSection` bodies) were read. File and line are the place the string
is rendered. The Preview column is a plain text match in `apps/web/design-preview` (first 45 characters of the string): `none`
means no match, and a match can be a near copy, so Phase 3 confirms each one.

## Counts

| Rule | Rows |
|---|---|
| 1 Move into the heading's (i) tooltip | 12 |
| 2 Remove footnote | 23 |
| 3 Remove advice block | 1 |
| Remove, Notes tab empty-state reason (owner decision) | 2 |
| Keep (live data, empty-state reason, error or state notice, action) | 40 |

Some rows hold several strings (the five history caveats, the four insight explanations, the three Groups table footnote
sentences), so the string count is higher than the row count. Rows marked with a borderline number (B1 to B14) are listed in
the Borderline section with a recommendation; the rule shown is the recommended one.

## Global fact: chart card footnotes are already behind (i)

`features/session/workspace-providers.tsx:29` wraps the whole workspace in `CardInfoProvider`, so every `ChartFrame`
footnote (55 `footnote=` props, listed under B1) is not printed; it sits behind the card's (i) button, and `info` (what, how) is the
tooltip text where a card has one. They are not rows below. See B1.

## Tables by page and drawer

### Prompt drawer

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Statistics tab, below both rate cards | `features/prompts/inspector-stats.tsx:241` | A rate is successes over valid answers in the period, each replicate counting once. Intervals are Wilson score intervals on a shared scale of 0% to 100%. A rate needs at least 4 answers; below that the count is shown instead. | **2 remove footnote** (Method footnote.) | `dp/index.html:839` |
| Statistics tab, below both rate cards | `features/prompts/inspector-stats.tsx:242` | Choose a platform name to open the statistics of that rate. | **2 remove footnote** (Usage hint at the foot; the platform name is already a link.) | none |
| Competitors card, under the heading | `features/prompts/inspector-competitors.tsx:206` | A mention is a tracked brand whose name appears in an answer. The counts are over the valid answers of this period. | **1 tooltip** (Fixed definition under the heading.) | none |
| Competitors card (recommendation variant) | `features/prompts/inspector-competitors.tsx:206` | A recommendation is an answer that tells the reader to choose the brand. Only your brand is counted so far. | **1 tooltip** (Fixed definition under the heading.) | none |
| Answer view, raw and rendered text | `features/prompts/answer-inspector.tsx:343` | Ads in the answer are left out of the mentions and the citations. | **2 remove footnote** (Caveat note at the end of the answer body.) | none |
| Citations tab, Lost domains list | `features/prompts/inspector/citations/top-lists.tsx:228` | Cited before, and in neither of the last two periods. | **1 tooltip** (Fixed definition of "lost", under the list.) | none |
| Citations tab, Domains card with no citation | `features/prompts/inspector/citations/top-lists.tsx:279` | Your site is not cited in any of the {answers, plural, one {# answer} other {# answers}} read. These domains are cited instead. | **keep** (Live data line (answers read); states the result.) | none |
| Citations tab, Pages card | `features/prompts/inspector/citations/top-lists.tsx:335` | No page of yours is cited by this prompt. | **keep** (Empty-state reason.) | none |
| Citations tab banner | `features/prompts/inspector/citations/citation-banner.tsx:35` | No answers in this period, so there is nothing to count. | **keep** (Empty-state reason.) | none |
| Competitors card, table head | `features/prompts/inspector-competitors.tsx:207` | Based on the latest {count, number} answers | **keep** (Live data line ("latest N answers").) | none |
| Google AI Overview card, empty | `features/prompts/inspector-competitors.tsx:314` | No keyword is linked, so this prompt has no Google AI Overview. | **keep** (Empty-state reason.) | `dp/prompts-inspector.js:260` |
| Google AI Overview card, empty | `features/prompts/inspector-competitors.tsx:316` | Not collected yet. The keyword linked to this prompt appears here once it is collected. | **keep** (Empty-state reason.) | none |
| Answers card, header action | `features/prompts/inspector-history.tsx:380` | last {count, number} | **keep** (Live data beside the heading.) | none |
| Rate statistics cards, header action | `features/prompts/inspector-stats.tsx:224` | 95% interval | **keep** (Unit label of the interval column, not a sentence; see borderline B4.) | none |
| Run now, no platform | `features/prompts/prompt-inspector.tsx:509` | No enabled platform can ask this prompt: it is too long for them, or they have no location in its country. | **keep** (Reason an action is unavailable.) | none |
| Statistics, raw truncation | `features/prompts/answer-inspector.tsx:262` | Showing the first {count} characters. Download the raw answer for the rest. | **keep** (State notice with the action to get the rest.) | none |

### Group drawer

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Competitors tab, under the table | `features/prompts/topic-drawer/topic-competitors-tab.tsx:166` | The tracked set of the answers read, at most 20 brands, your brand first. The leading competitor on each platform is in bold. | **2 remove footnote** (Footnote under the table.) | none |
| Engine panel, under the rate line | `features/prompts/topic-drawer/engine-panel.tsx:188` | Each prompt counts once, whatever the number of its answers. | **2 remove footnote** (Method footnote at the foot of the card.) | none |
| Engine panel, under the rate line | `features/prompts/topic-drawer/engine-panel.tsx:185` | No valid answer since {date}. | **keep** (Live data line (date of the last valid answer).) | none |
| Related groups card, above the table | `features/prompts/topic-drawer/topic-related-tab.tsx:146` | other groups in this scope | **1 tooltip** (Fixed explanation under the heading.) | `dp/prompts-topic-inspector.js:241` |
| In search card, Keywords row | `features/prompts/topic-drawer/in-search.tsx:148` | tracked and given this group | **keep** (Qualifier inside a value row; see borderline B5.) | none |
| In search card, Top 10 row | `features/prompts/topic-drawer/in-search.tsx:159` | of {total, number} tracked | **keep** (Live data ("of N tracked").) | none |

### Prompts, Groups table

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Under the table | `features/prompts/topics-table.tsx:659` | Groups overlap: a prompt in two groups counts in both, so the rows do not add up to the prompts in view. / {count, plural, one {# prompt is} other {# prompts are}} in more than one group. / {count, plural, one {# prompt is} other {# prompts are}} in no group listed here. | **2 remove footnote** (Footnote: rows may overlap, plus counts (overlapCount, outsideCount) which are live; see borderline B6.) | none |

### Prompts, Day compare

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Under the engine select | `features/prompts/day-compare-screen.tsx:214` | One valid answer for each day, the newest of the day. Brands are in the order the answer mentioned them. | **1 tooltip** (Fixed explanation of what a column holds; the page heading has no (i) yet.) | none |

### Internal links, page drawer

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Outline tab, last line | `features/internal-links/inspector/drawer-outline-tab.tsx:203` | Read from the stored HTML of the latest crawl, so it shows the page as the crawler saw it. | **2 remove footnote** (Source footnote.) | `dp/il-outline.js:245` |
| Outline tab, top | `features/internal-links/inspector/drawer-outline-tab.tsx:155` | This is the outline from the latest crawl, not from the crawl you are viewing. | **keep** (State notice (which crawl is shown).) | none |
| Outline tab, top | `features/internal-links/inspector/drawer-outline-tab.tsx:156` | This page is very long. The outline covers its first part. | **keep** (State notice (outline cut).) | none |
| AI tab, under the cards | `features/internal-links/inspector/ai-basis.tsx:27` | These cards count answers of the prompts you track now (not paused or archived) on ChatGPT, Gemini and Google AI Mode. The number above counts every answer of the last 28 days, including Google AI Overview and paused or archived prompts, so it can be higher. | **2 remove footnote** (Counting-basis footnote.) | none |
| AI tab, period line | `features/internal-links/inspector/ai-basis.tsx:14` | {start} to {end}, project days | **keep** (Live data line (dates).) | none |
| Notes tab, foot | `features/internal-links/inspector/drawer-notes-tab.tsx:298` | Everyone in this workspace can read these notes. They stay with this address when the site is crawled again. | **2 remove footnote** (Footnote under the notes.) | `dp/il-notes.js:65` |
| Notes tab, empty state | `features/internal-links/inspector/drawer-notes-tab.tsx:234` | Write down what you changed and when, so the next drop or rise in its numbers has a reason beside it. | **remove (Notes tab empty state)** (Empty-state reason in a Notes tab: the owner removed these.) | `dp/il-notes.js:64` |
| Keywords card, source line | `features/internal-links/inspector/extras-sections.tsx:130` | checknext rank tracking | **2 remove footnote** (Source footnote ("checknext rank tracking").) | `dp/il-drawer.js:330` |
| Citations card, sub line | `features/internal-links/inspector/extras-sections.tsx:163` | Answers that cited this page, last 28 days (today’s numbers) | **1 tooltip** (Fixed sub line under the heading; the "28 days" part is a fixed window, so the tooltip can carry it.) | none |
| Citations card, empty | `features/internal-links/inspector/extras-sections.tsx:182` | This crawl no longer holds its links. | **keep** (Empty-state reason.) | none |
| Links lists, dropped crawl | `features/internal-links/inspector/neighbor-section.tsx:62` | This crawl’s links are no longer stored. Pick a newer crawl. | **keep** (Empty-state reason.) | none |

### Internal links, Pages page

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Tier suggestions card, under the heading | `features/internal-links/pages/tier-suggestions.tsx:183` | Pages that earn clicks or rank well but sit in a lower tier. Nothing changes until you accept. | **1 tooltip** (Fixed explanation under the heading.) | none |
| Tier suggestions card, second line | `features/internal-links/pages/tier-suggestions.tsx:186` | Search Console is not connected, so only tracked keyword ranks are used. | **keep** (State notice (why only ranks are used); the pending variant is the same kind.) | none |

### Internal links, Changes tab

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Strip foot | `features/internal-links/changes/changes-strip.tsx:63` | The count lost to {tiers} pages counts editorial links only. | **2 remove footnote** (Caveat footnote under the strip; see borderline B7.) | none |
| Moved pages panel | `features/internal-links/changes/moved-pages-panel.tsx:102` | Showing the {count, number} that moved most. | **keep** (Live data line (count shown).) | none |
| Links panel | `features/internal-links/changes/change-links-panel.tsx:276` | The list stops at the most links the crawl keeps for a comparison. | **keep** (State notice (list capped).) | none |

### Internal links, Opportunities tab

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Foot of the list | `features/internal-links/opportunities/opportunities-tab.tsx:422` | The list cannot be paged further. Narrow it with the search or the filters. | **keep** (State notice (list capped) with the action to narrow.) | none |

### Internal links, Flow tab

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Under the scope menu | `features/internal-links/flow/flow-tab.tsx:194` | Rows link to columns | **1 tooltip** (Fixed reading hint beside the table heading.) | `dp/il-flow.js:163` |

### Internal links, Map

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Reading the map panel | `features/internal-links/map/map-help.tsx:67` | Reading the map | **keep** (The panel is the help itself, opened on request; see borderline B8.) | none |
| Path card | `features/internal-links/map/map-path-card.tsx:39` | Click the second page on the map, or find it with the search box. | **keep** (Instruction for an empty state of the path tool.) | none |

### Page history

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Footer, first line | `features/page-history/history-notes.tsx:64` | History starts on {date}, the first crawl checknext kept a copy of the page. Older changes cannot be known. | **keep** (Live data line (date history starts).) | none |
| Footer, "What this history cannot show" (5 bullets) | `features/page-history/history-notes.tsx:67` | What this history cannot show / A change is dated to the crawl that saw it, so it is only as exact as the crawl schedule. / A site that draws its text with JavaScript needs the rendering option of the crawl. Without it the page holds no text to compare. / Pages behind a login are not covered. / A test that shows visitors different versions, or a block that rotates (related posts, a date in the sidebar), can show a change that is not an edit. / The date in the sitemap comes from your site's provider and is not verified. | **3 remove advice block** (Caveat list ("exact", "scripts", "login", "rotating", "sitemapDate"): a block of what to keep in mind. Full text of the five bullets below the table.) | none |
| Timeline, site-wide changes | `features/page-history/history-timeline.tsx:157` | checknext leaves the site template out when it compares pages, so a change to the menu or footer shows once here and not as an edit to each page. | **2 remove footnote** (Method footnote.) | `dp/il-history.js:91` |
| Timeline, foot | `features/page-history/history-timeline.tsx:202` | Only the newest {count} crawls are shown. | **keep** (State notice (list capped).) | none |

### Page search panel (drawer)

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Foot of the panel | `features/page-search/panel/page-search-panel.tsx:211` | Search Console, web search. Days are Pacific Time. Final data to {date}. | **2 remove footnote** (Source and method footnote; the monitoring table already keeps the same data date in a tooltip.) | none |
| Queries tab, foot | `features/page-search/panel/breakdown-tabs.tsx:172` | The two periods differ in length, so the change is the difference of the totals. | **2 remove footnote** (Caveat footnote.) | none |
| Queries tab, foot | `features/page-search/panel/breakdown-tabs.tsx:175` | The queries shown cover {percent} of this page's clicks. Google does not report the rest. | **keep** (Live data line (percent of clicks covered); see borderline B9.) | none |

### Site footprint, Prompt drawer

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Answer tab, foot | `features/site-footprint/drawers/prompt-drawer.tsx:73` | The data provider keeps an excerpt of the answer, not all of it. | **2 remove footnote** (Caveat footnote.) | none |

### Site footprint, First-party tab

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Intro above the cards | `features/site-footprint/first-party/first-party-tab.tsx:205` | What your own reports from Search Console and Bing say about AI answers. Only figures the data provider returns are shown. | **1 tooltip** (Fixed explanation under the tab heading.) | none |
| Google card, foot | `features/site-footprint/first-party/first-party-tab.tsx:96` | Google AI Overview and Google AI Mode together, by page, country, device and day. No queries and no split between the two. Data starts {since}; Google does not backfill. | **2 remove footnote** (Source and method note; the "Data starts" date is live, see borderline B10.) | none |
| Bing card, foot | `features/site-footprint/first-party/first-party-tab.tsx:152` | Bing reports citations for about 3 months and has no clicks. | **2 remove footnote** (Caveat footnote.) | none |
| Cards, sample state | `features/site-footprint/first-party/first-party-tab.tsx:227` | These figures are examples, not read from your reports. | **keep** (State notice (figures are examples).) | none |

### Fan-out, Prompts or Queries page

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Notes under the cards | `features/fanout/notes.tsx:34` | The pages retrieved are known for {stored, number} of {total, number} answers that searched. | **keep** (Live data (counts); see borderline B11.) | none |

### Fan-out, Query drawer

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Pages card, last line | `features/fanout/drawers/query-drawer-sections.tsx:271` | ChatGPT does not say which search found which page. | **2 remove footnote** (Caveat footnote.) | none |

### Fan-out, Query list

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Cited domains under a query | `components/app/fanout/query-list.tsx:91` | These domains were cited in answers that issued this fan-out query. The data does not say which fan-out query found which domain. | **2 remove footnote** (Caveat footnote.) | none |
| Engine notice | `components/app/fanout/fanout-notes.tsx:24` | {engines} {count, plural, one {does} other {do}} not expose fan-out. | **keep** (State notice (which platforms expose no queries); its tip is already in a tooltip.) | none |
| Stale notice | `components/app/fanout/fanout-notes.tsx:88` | No answer issued a query since {date}. The list may be out of date. | **keep** (State notice.) | none |

### Competitors

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Under the filter bar, SEO tab | `features/competitors/competitors-screen.tsx:253` | Search rankings are not AI answers, so the platform, branded and group filters do not apply here. | **keep** (State notice explaining why filters do nothing; see borderline B12.) | `dp/comp.js:313` |
| Scope note | `features/competitors/competitors-screen.tsx:279` | Only the prompts set in {country} are read. Prompts with no country are left out. | **keep** (Live data line (country scope).) | none |
| Tables, scroll hint under the table | `components/app/table/plain-table.tsx:171` | Scroll for more platforms | **2 remove footnote** (Usage hint under the table. Four tables pass a scroll hint text: competitors-tab, seo-tab, metric-tab, visibility-tab, and the AI overview competitor table.) | none |

### AI Insights page

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Every insight card, under the headline | `features/ai-overview/insights/insight-card.tsx:86` | Your latest checks show a Google AI Overview for these keywords, and no prompt asks the same question yet. / AI answers cite a tracked competitor on these prompts and leave your site out, on the platforms listed. / These websites are cited in answers that mention a tracked competitor, so they are places to earn a citation too. / Domains that AI answers cite this month and did not cite in the month before. | **1 tooltip** (Fixed explanation under each card heading. Four sections: untracked, gaps, citingCompetitors, newDomains (texts below).) | `dp/ins.js:127` |

### AI Overview, Topic contribution card

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Under the chart | `features/ai-overview/cards/topics/topic-contribution-card.tsx:183` | Over the {count, plural, one {# prompt} other {# prompts}} in both periods with a valid answer on {engine}, the mention rate moved {points} points. | **keep** (Live data line (counts and points); see borderline B13.) | none |
| Under the chart | `features/ai-overview/cards/topics/topic-contribution-card.tsx:191` | A further {points} points of the {total} point change come from prompts added or left between the periods; no group is given them. | **keep** (Live data line (points).) | none |

### AI Overview, New and lost sources card

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Foot of the list | `features/ai-overview/cards/sources/new-lost-card.tsx:193` | {count, plural, one {# more domain is} other {# more domains are}} not shown. | **keep** (Live data line (count not shown).) | none |

### AI Overview, Change summary card

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Foot of the list | `features/ai-overview/cards/engines/change-summary-card.tsx:182` | {count, plural, one {# more fact is} other {# more facts are}} in the Table view. | **keep** (Live data line.) | none |

### Costs

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| AI unit costs card, foot | `features/costs/ai-unit-costs.tsx:109` | Averages of the cost the provider reported for each answer, over the answers counted. An answer with no reported cost is not counted. | **2 remove footnote** (Method footnote.) | none |
| AI unit costs card, stale | `features/costs/ai-unit-costs.tsx:112` | These figures could not be refreshed. They are the last ones read. | **keep** (Error and stale state.) | none |

### Keyword detail, Snapshots tab

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Under the snapshot list | `features/rankings/keyword-detail/snapshots/snapshots-tab.tsx:118` | Titles are kept only for your pages, your competitors and the latest results. | **2 remove footnote** (Caveat footnote.) | none |
| Under the snapshot list | `features/rankings/keyword-detail/snapshots/snapshots-tab.tsx:121` | {returned, plural, one {# of the top {depth} results was returned.} other {# of the top {depth} results were returned.}} | **keep** (Live data line (results returned).) | none |

### Cannibalization, keyword drawer

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Notes tab, foot | `features/cannibalization/inspector-notes.tsx:193` | Everyone in this workspace can read these notes. They stay with this keyword on this device and location. | **2 remove footnote** (Footnote under the notes.) | `dp/il-notes.js:65` |
| Notes tab, empty state | `features/cannibalization/inspector-notes.tsx:134` | Write down what you changed and when, so the next move in its rank has a reason beside it. | **remove (Notes tab empty state)** (Empty-state reason in a Notes tab: the owner removed these.) | `dp/il-notes.js:64` |
| Pages card, no edit permission | `features/cannibalization/inspector-pages.tsx:185` | Setting a target page needs permission to edit keywords. | **keep** (Reason an action is unavailable.) | none |

### Guest report (public)

| Card or section | File:line (app) | Exact text | Rule | Preview |
|---|---|---|---|---|
| Numbers section note | `features/reports/guest-report.tsx:173` | Each percent is shown with the answers behind it. Platforms are never added together. | **1 tooltip** (Fixed explanation under the section heading; public page has no tooltip yet, see borderline B14.) | `dp/reports-guest.js:74` |
| Weekly section note | `features/reports/guest-report.tsx:176` | One bar for each week, as tall as that week's Mention rate. Point at a bar for its counts. | **1 tooltip** (Same as above.) | none |

## Borderline items, with a recommendation

| # | Where | Text or kind | Why it is unclear | Recommendation |
|---|---|---|---|---|
| B1 | About 55 `ChartFrame` cards: AI Overview cards, Costs, Prompt drawer History, Keyword drawer Demand, Topic drawer rate lines, Rank history | `footnote={...}` in `features/ai-overview/cards/**`, `costs-screen.tsx:333`, `inspector-history.tsx:254`, `demand-section.tsx:160`, `rate-lines-frame.tsx:169`, `rank-history-panel.tsx:236`, `topic-heatmap.tsx:340`, `rivals-trend.tsx:153` | Rule 2 says footnotes are removed, but these are already inside the (i) (rule 1's goal). The footnote also feeds the PNG export and the screen-reader text. | Keep as is. They already are the (i) text. In Phase 2 only fold a card's footnote into `info.how` where a card has both, so the tooltip has one body. |
| B2 | Traffic page | `traffic/traffic-notes.tsx:28`: "Visits are collected from {date}. ...", "No change is shown: the previous period is not collected in full.", "The numbers of the period need one finished day, and there is none yet." | A live state line, but worded like a caveat, shown under the tiles. | Keep: each line explains a missing number and appears only in that state. |
| B3 | Search Console data date lines | `page-search-panel.tsx:209` (listed as rule 2), `monitoring-screen.tsx:265` "Final data to {date}" | The panel note mixes a fixed source sentence with a live date. | Remove the panel note (rule 2) and keep the date where the page already has it, in the monitoring tooltip and meta. |
| B4 | Prompt drawer rate cards | `inspector-stats.tsx:224` header action "95% interval" | A fixed word beside the heading, not a sentence. It labels the interval column. | Keep: it is a column unit label. |
| B5 | Group drawer In search | `in-search.tsx:148` "tracked and given this group" | Inline qualifier of a value. | Keep: it names what the number counts. |
| B6 | Prompts Groups table | `topics-table.tsx:659` footnote: the fixed overlap sentence plus `overlapCount` and `outsideCount` | Part fixed caveat, part live counts. | Remove the fixed `overlap` sentence (rule 2) and keep the count lines when they are non-zero (live data). |
| B7 | Internal links Changes strip | `changes-strip.tsx:63` "The count lost to {tiers} pages counts editorial links only." | A caveat that changes the reading of a number, shown only when `all` tiers are chosen. | Rule 2 (remove) is the consistent call; if the owner wants it kept it belongs in the strip tile's tooltip. |
| B8 | Internal links Map "Reading the map" | `map-help.tsx:67`, 15 explanation lines | A help panel the user opens on purpose. | Keep: it is the explanation, not filler. |
| B9 | Page search drawer Queries tab | `breakdown-tabs.tsx:174` "The queries shown cover {percent} of this page's clicks. Google does not report the rest." | A live percent inside a caveat sentence. | Keep the percent as a data line ("Covers {percent} of clicks") and drop the second sentence. |
| B10 | Site footprint first-party tab | `first-party-tab.tsx:96` "... Data starts {since}; Google does not backfill." | Fixed explanation (rule 1) plus a live date. | Move the fixed part to the card's (i); keep "Data starts {since}" as the live line. |
| B11 | Fan-out Prompts and Queries tabs | `fanout/notes.tsx:33` "The pages retrieved are known for {stored} of {total} answers that searched." | Shown only when some answers are not stored; it is coverage data. | Keep: live data. |
| B12 | Competitors SEO tab | `competitors-screen.tsx:253` | Explains why filters do nothing; a state notice. | Keep, or move to a tooltip on the disabled filters if the owner prefers fewer lines. |
| B13 | AI Overview Topic contribution card | `topic-contribution-card.tsx:182,190` | Two sentences of live numbers that read as method text. | Keep: both carry live counts and points. |
| B14 | Guest (public) report | `guest-report.tsx:173,176` section notes | Rule 1 applies, but the public page has no (i) component, and guests read it unsigned. | Apply rule 1 only if the shared `InspectorSection` or card (i) is reachable there; otherwise keep and list for the owner. |
| B15 | Cannibalization (skipped per brief) | `inspector-pages.tsx:170` Search Console source footnote, `inspector-timeline.tsx:93` colour key | Still in `origin/develop`; the brief says the Cannibalization session removes them. | Skipped here. Confirm the cannibalization branch carries both before Phase 2. |
| B16 | "Keep" empty and state lines that name a cause | e.g. `fanout-notes.tsx:88` "The list may be out of date.", `drawer-outline-tab.tsx:155` | They can read as advice, but each states what is true of the data now. | Keep: state notices, not advice blocks. |

Only one true advice block (rule 3) exists outside Cannibalization: the Page history caveat list. The other "what to check"
or "causes" style sections found by search (`aiInsights` gaps and untracked cards, `Issues` checks) are data rows or action
links, not advice.

## Searched, nothing to change

- **Settings, forms and dialogs** (out of scope): `workspace-settings/**`, `project-settings/**`, `account/**`, `integrations/**`
  settings screens, `entities/**` settings, `taxonomy`, `onboarding`, `layouts` (customize and live specimen pages), and every
  `*-dialog.tsx` (add keywords, refresh, rules, import, share, allow crawler, alert rule, tier dialogs). About 80 `type-meta`
  hits sit in these.
- **Data cells and row meta, not sentences**: `type-meta` on dates, counts, secondary table lines, chips and badges
  (`metric-strip.tsx`, `stat-chip.tsx`, `sample-count.tsx`, `rank-cells.tsx`, `day-columns.tsx`, `feed-row.tsx`,
  `link-card.tsx`, `chart-frame.tsx:554` meta, `overview-freshness.tsx`). All live data, keep.
- **Errors and retry lines**: `costs-screen.tsx:285`, `recent-alerts.tsx:155`, `vocabulary-field.tsx:61`, `link-canvas.tsx:1220`,
  `neighbor-section.tsx:67`. Keep.
- **Empty-state reasons outside Notes tabs**: `ai-run-coverage.tsx:171`, `new-lost-card.tsx:183`, `entities` empty roles,
  `rankings` and `prompts` empty bodies. Keep.
- **Live "Top N of M" and footer counts**: `traffic-table.tsx:122`, table `footerText` on Fan-out, Site footprint and Citations
  tables. Keep.
- **Evidence components** (`components/app/evidence/**`, hashes and quoted passages) and `components/app/metric/statistics-panel.tsx:170`
  (method text of an interval, shown in the statistics popover that the user opens): keep, they are the content itself.
- **`PageHeader` meta, `ChangeFeed` meta, `ListPopover` subtitle** (`page-header.tsx:100`, `change-feed.tsx:147`,
  `list-popover.tsx:106`): live meta lines supplied per page; no fixed explanatory text found in the callers read.
- **Not read line by line**: card bodies in the AI Overview cards beyond the footnote props and the type-meta hits above.
  Phase 2 should grep `description` and `intro` props again feature by feature as it applies each page.

## Phase 2 decisions on the borderline items (owner delegated)

| # | Call | What was done |
|---|---|---|
| B1 | Keep | Chart card footnotes stay behind their (i); they feed the PNG export. |
| B2 | Keep | Traffic state lines stay. |
| B3 | Remove | Page search panel source note removed; the data date stays in the Monitoring tooltip. |
| B4 | Keep | "95% interval" stays as a column unit label. |
| B5 | Keep | "tracked and given this group" stays. |
| B6 | Split | The fixed overlap sentence of the Groups table is removed; the live overlap and outside counts stay. |
| B7 | Remove | Changes strip scope note removed. |
| B8 | Keep | "Reading the map" panel stays: the user opens it, and it is the help itself. |
| B9 | Split | Page search coverage keeps the percent as "Covers {percent} of this page's clicks."; the second sentence is gone. |
| B10 | Split | Google card: the fixed sentences moved into the card's (i); "Data starts {since}; Google does not backfill." stays as the live line. The First-party intro moved into both cards' (i). |
| B11 | Keep | Fan-out "pages retrieved are known for N of M answers" stays: live coverage data. |
| B12 | Keep | Competitors SEO filters note stays: a state notice. |
| B13 | Keep | Topic contribution lines stay: live counts. |
| B14 | Rule 1 | Guest report section notes moved into an (i) next to each section heading (`InfoNote`). |
| B15 | Done by the Cannibalization work | Not touched here. |
| B16 | Keep | State notices that name a cause stay. |

Other calls: the Tier suggestions popover intro stays (a popover the user opens, not a card or drawer). The Page history
site-wide row note stays (it is the detail of an expandable row). The table scroll hint under `PlainTable` was removed
with its prop and its five callers. `InspectorSection` takes `info`; cards without that frame use `InfoNote`
(`components/app/chart/card-info.tsx`). The design-system specimen page for `InspectorSection` does not show `info` yet.
The preview's `notes-samples.js` still carries `empty` and `footer` words that the Notes tab no longer draws.
