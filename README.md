# InternRadar

InternRadar is a fully client-side GitHub Pages app for SWE/SDE internship tracking and tailored resume generation.

It keeps the curated company catalog, application tracking, notes, AI settings, resume profile, applications, resume versions, PDF and TeX files, and backups in each user's browser storage. The deployed app does not require a backend, Python, SQLite, `start.bat`, or `stop.bat`.

Discover reads a separate daily public feed. The scanner runs in GitHub Actions, not in the user's browser. It never reads the private tracker.

## Public internship scan

- [Workflow](.github/workflows/scan.yml): one scan at 16:23 UTC per day on main, plus a 21:47 UTC freshness check that only reads the feed. Manual runs use workflow_dispatch. Scheduling is best effort.
- [Registry](scanner/sources.json): keyed by the public catalog ID. B+, A, A+, S and S+ are always included, even when the company lacks an adapter. New companies default to checking their public careers page, which cannot certify a complete list. The minimum catalog size is 439.
- A source must return a structurally valid list. For paged sources, verify unique IDs against the reported total. Empty lists need explicit corroboration from the employer, otherwise they count as gaps, as do partial, capped, blocked and unconfigured listings. Search filters and title matching produce candidates, not eligibility decisions.
- [Public mirrors](scanner/mirrors.py) use the [Stapply dataset](https://data.stapply.ai/sources). Verify the manifest, provider, file size, SHA-256, row count, employer, destination and freshness (36 hours). The report identifies mirror timestamps, including when Microsoft or Qualcomm falls back after a failed search. These are source checks, not a guarantee that every regional opening is present.
- A registry entry with `via` checks the specified parent or successor board and only attributes internship titles matching `match`. Shared results link back to the same application URL, without duplicating the job. The report identifies these separately; titles without a team name can be missed. An entry with `review` is a gap even if the parent returned results.
- A second attempt within the same run retries transient failures. The workflow publishes only snapshot.json and coverage.md to the separate job-data branch. It then fails visibly for more than ten gaps, a missing priority company, or no candidates. No push to main occurs from the scanner.
- Hosted scans use one checked Workday Parquet file for clusters that throttle the runner. Only exact, configured tenant + site paths are eligible; stale or missing boards fall back to a direct check. The small Cadence internship board uses its own XML sitemap; a capped sitemap cannot pass. Terminal's board is checked against its visible total and filtered to internal roles.
- NASA's employment board is [Pathways](https://www.nasa.gov/careers/pathways/pathways-opportunities/), not the separate OSTEM project directory. The scanner verifies each unique federal announcement on USAJOBS. It only reports an empty intake if every announcement is closed and the program's own overview corroborates it.
- An empty OpenEvidence board must be confirmed by the Ashby posting API, an exact zero in the Stapply tenant status file (size, SHA-256, timestamp and row count checked), and a recent dated [FreshRoles](https://freshroles.io/companies/openevidence) check. Missing or conflicting signals count as a gap.
- [Discover](https://samecho.github.io/job-board/#discover) and the explicit Console command `discover.next` read a fixed public snapshot. No local records, searches or filters are sent. **Track** opens a prefilled, unsaved draft; **Draft** and **Applied** reopen a matching record. Only an explicit save changes the tracker.
- Regions use the listing location. **All CS roles** combines software, AI/ML and data with related computing titles (e.g. security and algorithms) and listings that mention a CS-related major in the available education criteria. **All roles** stays unfiltered.
- [JD analysis](scanner/intelligence.py) processes the available description in memory (up to 100,000 characters), not just the job title. [Supplements](scanner/enrich.py) use matching verified public ATS records or selected official job pages. The public snapshot contains typed signals, not raw job text. A description of 250+ normalized characters counts toward text coverage, not a guarantee of completeness. Missing or short descriptions require review.
- **All terms** includes other years and unknown starts. A season must be paired with a year. Explicit starts take precedence over generic mentions; extensions and graduation dates are not treated as start dates. Listings with multiple terms can match multiple filters. **Not specified** preserves unknowns rather than inferring a start from a generic internship title.
- [Degree tags](scanner/education.py) prefer explicit titles, then use available public descriptions. The feed contains labels and their source, not the description. A BS/MS listing matches both levels once. **Not specified** means no clear level was found, not that all applicants qualify; **Include unspecified** optionally includes these results with a selected degree.
- First seen is the date a role was found, not the posting date. The initial snapshot is a baseline. A previously seen listing survives failed runs; removal takes two complete days of absence.

### For You

**For You** prioritizes US and Canadian CS internships. Check the editable **Search preset** first. The initial Canada-authorized, US-support-needed preset is a search scenario, not a declaration. Graduation defaults to the first education end date when recognizable. Adjust the window for flexible dates. Settings and pins/holds/skips live in a separate browser-local key (`internradar.discover.v1`), outside the application database and backup ZIP. Resetting filters does not erase them.

- Canonical posting links, employer-scoped IDs, corroborated Workday revisions, and legacy IDs help match existing records. Uncertain matches stay visible for checking. A missing receipt is not inferred to be an unsubmitted draft. No record is deleted or merged in storage.
- **Ready** means no detected conflict, not confirmed eligibility. **Review** includes missing or conflicting evidence (including sponsorship when support is needed). **On hold** includes stale listings, possible duplicates, potential application limits and manual holds/skips. **Not a fit** includes explicit conflicts such as an expired date. Applied jobs do not enter the queue. Check the official listing and deadline time zone before applying.
- The [local text model](scanner/eligibility.py) uses TF-IDF word and bigram similarity to short hand-written examples of permit and enrollment restrictions. Weak or conflicting matches abstain. Model flags only request review; they never approve or reject anyone. No external AI service, API key or personal data is used by the scanner.
- Priority sorts by group, pins, due within two calendar days, then profile skill mentions (30), tier (20), deadline or actual posting recency (20), work authorization (15), location (10), and term (5). Scores are not probabilities. JD mentions are not necessarily requirements. The most recently updated matching application can suggest a prior resume ID, never an automatic attachment.

Local checks (Python 3.12+, Node 22 and Chrome): install with `pip install -r scanner/requirements.txt` and `npm ci --prefix frontend`, then run `python -m unittest discover -s scanner`. JS-only directories use Playwright Core in a disposable Chrome context without a user profile. Run `python scanner/scan.py` for a fresh scan into ignored `.runtime/job-data`. Add `--workday-bulk` to replicate CI (up to 950 MB extra download). Exit 2 means a report exists but coverage failed. To simulate the next scan, pass `--previous .runtime/job-data/snapshot.json`. For isolated diagnostics only, `--audit .runtime/audit-DATE` caches per-source results without retry; `--report-from .runtime/audit-DATE` summarizes those results offline. Use a new directory each day; never publish diagnostic caches.

## Features

- Static React/Vite app deployable to GitHub Pages
- IndexedDB browser-local structured data
- Browser-local Blob storage for generated PDF and TeX files
- Curated SWE/SDE company catalog with tier order `S+`, `S`, `A+`, `A`, `B+`, `B`, `C`, `D`
- Searchable Applications inbox with drafts, follow-ups, deadlines and reversible OA completion
- Paginated Companies table and cards with filters saved for the session
- Company notes, locations, useful links, internship-friendly badge, and filters
- Application hierarchy: Company -> Applications -> Resume Versions
- Application stages: Applied, OA, Interview, Rejected, Declined, Offer
- Historical OA/interview milestones and outcome-aware Sankey flows
- Detailed autosaved Resume Profile
- AI Settings stored locally in the browser
- Closed provider/model adapters for OpenAI, Gemini, and GLM
- Deterministic browser rendering for PDF and TeX from structured resume JSON
- Download and restore ZIP backups from Settings

## Workspace

The app opens **Applications** when you have saved roles. A fresh workspace opens **Companies**.
Use `/` to focus search and Escape to clear it. The page URL supports `#applications`, `#overview` (Companies), `#analytics`, `#resume`, `#console` and `#settings`.

- Use **Add application** or **Add role** to start a draft. Choose a submitted stage when you have applied. Saving a role never sends an application to an employer.
- Search by company, role, job ID, notes or job description. **To do** shows upcoming actions, open assessments, interviews and reference requests. Check the assessment action to mark it complete. **Undo** reverses the latest such change.
- In **Companies**, search for locations, star a company, or open **Filters** to combine tiers, stages, categories and hiring history. Labeled source links distinguish documented hiring locations from other locations.
- In **Analytics**, use a current stage to open its roles. Milestone percentages use all submitted roles. Drafts stay out of these totals. Existing records without a draft flag are treated as submitted.
- Use **Resume → My profile** to edit your information. The section menu jumps between profile sections. **Saved resumes** supports search, PDF preview and download, TeX download for generated resumes, and management of assignments.

## Shared Resumes and Refinement

Open a role and choose **Resumes** to manage files for the company.
Check roles in the application list, then choose **Generate for N selected** or **Attach PDF**. With no roles checked, these actions target the open role.
Applications, named resume groups, and assignment choices in this dialog belong only to the current company.
One AI request considers all selected JDs and saves one PDF/TeX version shared by those applications.
Each application keeps its own stage, JD, and notes; application counts do not count versions.
Stage changes retain previously reached milestones. For an older application, use Previously reached
in its editor to record a confirmed OA or interview before marking its final outcome.
Declined is the candidate's decision, distinct from an employer rejection.
Analytics routes those applications through their recorded milestones into the relevant outcome;
it does not assume that a rejected application had an OA or interview.
Completed OAs awaiting a decision flow from OA into Pending. Other active OAs
flow into Not completed, including those without recorded completion; the chart
does not change their stored completion status or imply that completion means passing.

Application rows show the resume name and version currently assigned to them.
Saved resumes are grouped by an editable name and show which applications use each version.
Select one or more applications, then use a version's Use for selected button to assign it to all of them.
Use Unassign resume in the application editor to remove its assignment.
Favourite companies using the star beside their name in the Companies table or cards.
The Favourites only filter shows favourite companies, independently of their applications.
Company favourites are saved in IndexedDB and backups; positions do not have favourite controls.
In version history, Edit / AI refine opens the structured JSON editor. Save manual edit recompiles locally without AI.
Alternatively, enter a refinement instruction and use AI refine for one request with the existing content.
Both save a new version and assign it to the current application only; other applications keep their assignments.
Overlong refinements are rejected instead of silently pruning unrelated content. The original remains available.
Newly generated or manually recompiled resumes show each Experience organization/company on the first line and the job title on the second, with dates and location on the right. Education retains institution first and degree second. Existing saved PDFs remain unchanged until a new version is generated or recompiled.
Deleting a shared version clears all its assignments, not applications. Deleting an application retains saved versions.
Backup ZIPs preserve sharing, assignments, and refinement lineage. Existing single-application versions remain compatible.

## JSON Console

Open **Console** in the sidebar. This is a small, browser-local command interface,
not a public API or a JavaScript terminal. It uses the same IndexedDB records as
Applications, Companies, Analytics and Resume. Commands run locally.

Read the priority queue without creating applications or sending data to employers:

```json
{"action":"discover.next","limit":20,"eligibleOnly":true,"sort":"priority"}
```

Set `eligibleOnly` to false to include Review. Optional filters: `region`, `term` (as displayed in Discover), `dueWithinDays` (positive integer), `offset` and `limit` (1-100). The local preset is shared; temporary UI filters are not. This query alone fetches the public feed. Other Console commands stay offline.

1. Download a backup before bulk changes. Keep the ZIP private; it contains personal
   records and PDFs (but not the AI API key).
2. Query companies and applications for their exact IDs. Existing records may only
   have their requisition number in the title or notes; use the returned application
   ID until the structured `requisition_id` is populated.
3. Paste JSON, choose **Preview without saving**, then **Run command** (or Ctrl/Cmd+Enter).
   Every batch validates fully and commits in one transaction. An error saves none
   of the batch. Missing fields stay unchanged; `notes` replaces the existing notes.
4. For PDFs, first use **Attach PDFs**, then `import_resume` with the exact filename.
   Selecting a file alone does not save it. Imported PDFs are retained byte-for-byte,
   can be previewed/downloaded in the company Resume dialog, and cannot be AI-refined.

```json
{"action":"query","entity":"companies","search":"Amazon"}
```

```json
{"action":"query","entity":"applications","company_id":123,"include_jd":true}
```

IDs below are placeholders: replace them with query results.

```json
{
  "action": "batch",
  "request_id": "mail-review-2026-11-14-01",
  "operations": [
    {"action":"update_application","id":456,"changes":{"application_stage":"OA","assessment_status":"completed"}},
    {"action":"update_application","id":789,"changes":{"application_stage":"Rejected"}},
    {"action":"import_resume","company_id":123,"file":"Company_Yutong_Zha_Resume.pdf","application_ids":[456,789]}
  ]
}
```

- `query`: entities `companies`, `applications`, `resumes`, `history`. Filters:
  `search`, `company_id`, `ids`, `limit` (default 50, max 200), `offset`.
  `applications` also supports `stage` and `include_jd`; `history` only supports
  search/pagination. Queries exclude PDF blobs, profile and AI settings.
- `update_application`: target `id`, or `job: {company_id, requisition_id}`.
  Optional `expected_updated_at` rejects stale edits. Editable fields are listed
  in the Console's built-in reference; previous milestones are retained.
- `create_application`: requires `company_id` and `data` with `requisition_id`,
  `job_title` and full `job_description`. Use only for submitted roles, not drafts.
  Duplicate requisitions are rejected, including possible legacy title/notes matches.
- `import_resume`: `company_id`, exact `file`, optional `title` and `application_ids`.
  PDFs are limited to 10 MB each; identical uploads within a company are reused.
- `assign_resume`: `resume_id` and `application_ids` (same company); `null` removes
  an assignment without deleting the file. Associations do not upload to employers
  or independently verify submission.

Use a new `request_id` for each new batch (max 50 operations). Repeating an identical
batch replays its receipt without reapplying it; changing its content requires a new
ID. File-import retries must reattach the same PDFs. Receipts and before/after values
are local and included in new backups. There are no delete, restore, script or
credential commands. Database v4 adds only a receipt store; existing records/PDFs
are not rewritten. Localhost and GitHub Pages have separate browser databases.

## Run Locally

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

## Build

```powershell
cd frontend
npm run build
```

Preview the production build:

```powershell
cd frontend
npm run preview
```

## Verification

Run `npm test` from `frontend` for the unit tests. To test the built site, keep `npm run preview -- --host 127.0.0.1` running and run `npm run test:browser` in another terminal in `frontend`. Set `TEST_URL` if using a port other than 4173. On systems without Chrome at its standard Windows location, set `CHROME_PATH` to the executable.

The browser checks use temporary contexts, synthetic records and mocked AI responses. The PDF compiler runs locally. `npm run test:tracker` runs the tracker, backup and responsive checks alone.

## GitHub Pages

The app is configured for static hosting with `base: "./"` in Vite. Deployment is handled by `.github/workflows/pages.yml`.

The workflow:

1. Installs frontend dependencies with `npm ci`
2. Builds the static app
3. Uploads `frontend/dist`
4. Deploys to GitHub Pages

## Local Data

All personal data is stored in the browser on the current device/profile:

- Company notes, links, and locations
- Resume profile
- AI provider settings and API key
- Applications and stages
- Resume versions
- Generated PDF and TeX files

API keys are not stored in GitHub, Vite environment variables, or normal backups.

## Resume Workflow

1. Add a position from **Companies** or **Applications**. Save the title, job description and any notes. Save a draft until you apply.
2. Open **Resumes** in the role editor. Attach a PDF directly or configure your profile under **Resume** and your provider under **Settings**.
3. Choose one or more related roles to generate a shared version. One request uses the selected job descriptions.
4. Preview and download the PDF. Use **Use for selected** to assign an existing version to more roles in the same company. Generated versions also include a standalone TeX file.
5. When you submit to an employer, update the stage and applied date. A company counts as applied once it has at least one submitted role.

## AI Settings

### Certifications

In **Resume -> Resume Profile**, use **Add certification** before Technical Skills.
Each entry has a certificate name, an optional verification URL, and an optional brief description.
Changes autosave with the rest of the profile and are included in browser-local backups.

Generation selects JD-relevant certificates and writes only a short description for each.
The script preserves the entered credential name and verification link; AI cannot invent credentials or links.
In PDF and TeX exports, the name is a clickable hyperlink, not a displayed raw URL.
Each certificate's title is on its own line, followed by its brief description on the next line. An empty description adds no blank description line.
Use a complete `https://` or `http://` verification link; without a link, the name appears as plain text.
The optional Certifications section follows Projects and precedes Technical Skills, and is omitted when empty.
AI budgets the whole page together, compressing weaker material before sacrificing strong engineering evidence.
Local overflow handling can shorten descriptions or omit lower-value certificates to preserve the one-page format.
Fonts, margins, the browser LaTeX compiler, and the rest of the template remain unchanged.
Existing profiles and saved resume versions without certifications remain compatible; old PDFs are not rewritten.
Previously generated inline certificate layouts remain in their saved PDFs; a manual edit/recompile or new generation uses the updated two-line layout.

### Provider Settings

Resume generation uses a content-only AI response: selected role/subproject IDs, generated bullets/highlights, project technologies, and technical skills. Browser scripts assemble name/contact links, education, employer/organization, actual job title, location, dates, and standalone project names directly from the profile snapshot. Current roles use Present; other dates retain the entered text. Unknown, duplicate, and cross-role references are rejected. Explicitly omitted subproject headings are enforced locally. Existing saved versions retain their original snapshots.

Open **Settings** to choose your provider, model, reasoning effort, and browser-local API key.

- OpenAI offers GPT-5.6 Luna, Terra, Sol, and GPT-6 Astra with supported reasoning levels. Your selected model is always used.
- Dropdown estimates update locally with the current profile, prompt/schema overhead, and an assumed 700-word English JD. Output/reasoning usage is a scenario estimate, not a prediction or limit. No token-count API is called.
- Generate sends one AI generation request, with no dollar budget checks, pricing-expiry blocks, or application-imposed output cap. Higher reasoning can take longer and cost more. There are no automatic paid retries or AI expansion calls; PDF fitting remains local.
- Completion and version history show estimated USD cost from reported OpenAI usage. Missing usage or unsupported provider pricing is shown as unavailable, never zero. Provider billing, cache discounts, and taxes can differ.
- Gemini and GLM generation are available again through their existing official adapters; cost estimates are currently available for OpenAI only.
- API keys stay browser-local and are excluded from backups.

Rates in `frontend/src/lib/aiModels.ts` were checked 2026-09-06 and should be maintained against [official pricing](https://developers.openai.com/api/docs/pricing).

## Catalog Audit

Tiers estimate the resume value of a substantive technical role for a CS student: engineering reputation, depth of work, and recognition across technical employers. Pay, geography, and internship availability do not affect tiers. The tier order is `S+`, `S`, `A+`, `A`, `B+`, `B`, `C`, `D`.

The Intern badge is separate: an existing recurring program or a documented posting is enough for a badge, while unverified companies are left unmarked. None of these statuses indicate that applications are open now. Location tags come only from evidenced SWE recruiting sites, link to their source, and do not claim to be an exhaustive list of office locations.

To reproduce the audit transform:

```powershell
cd frontend
npm run catalog:audit
```

The audit consolidates aliases while preserving local company notes, applications, and saved resume references through a browser IndexedDB migration.
## Backup / Restore

Choose **Settings → Download backup** or **Console → Download backup**. Keep the original `InternRadar-backup-YYYY-MM-DD.zip` safe. It contains personal information, company changes, the profile, all roles, command receipts and saved resumes. PDF and TeX entries live under `resumes/`. The API key is excluded.

In **Settings**, choose **Restore from ZIP** and select the original file. The app checks the archive and shows the role and resume counts before confirmation. Restoring replaces the local records in a single transaction. It starts a safety download first and keeps the current browser's AI settings. Cancel if the counts are unexpected. Local previews use separate browser storage from the hosted site.

## Legacy Backend

The old FastAPI/SQLite backend remains in the repository only as legacy source. It is not required for normal app usage or GitHub Pages deployment.
