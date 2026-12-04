# MERN News Publishing Platform

**Draft v1.0 · 3 December 2026**

## 1. Product overview

Build a public website that fetches global politics, AI, cybersecurity and stock market news published in the past 24 hours from configured sources, generates original blog posts about every eligible story, and publishes eligible posts automatically. Anyone can sign up as a writer, then sign in to create and manage their own posts. Readers can browse and search published content without an account.

### MVP scope

The MVP is complete when three people can finish their work without assistance. A reader can find and read a current story without signing in. A writer can register, save a draft and publish it in one session. An admin can review or correct any post and control automatic publishing. In the background, the worker turns every eligible, distinct story from the rolling 24-hour window into an automatically published post once it passes validation. There is no daily post cap.

| Flow | MVP completion |
|---|---|
| Read | Browse recent posts, narrow by category or search, open an article and follow its source links |
| Write | Register with email and password, start a post, save it, preview it and publish it directly. Reopen drafts and revise or unpublish owned posts |
| Manage | Find a human-written or AI-generated post, preview it, inspect its status and relevant sources, then edit, publish, unpublish, archive |
| Automate | Fetch configured sources, filter by the past 24 hours, deduplicate, generate, validate and publish. Show admins when automated checks block a draft or a run fails |

### MVP decisions

| Decision | Draft assumption |
|---|---|
| Coverage and language | Global politics, AI, cybersecurity and stock markets. Publish in English and retain original source links |
| Sources | Use a news API for discovery and publisher RSS feeds for additional coverage. Configure both server-side |
| Cadence | Run once daily at 09:00 UTC by default, with a configurable run time. Every eligible story in the rolling 24-hour window can publish automatically, with no daily post cap |
| Writer access | Anyone can register with email and password and publish owned posts directly. Signup requires no email verification |
| AI publishing | Posts that pass automated checks go live without approval. Failures appear in job history and remain private |
| AI provider | Gemini Developer API free tier for generation. Grok is an opt-in provider only if the project has explicit API credits or a paid budget. Record model, prompt version and usage |

Comments, subscriptions, social auto-posting, multilingual publishing and personalized feeds are outside the MVP.

## 2. Roles and workflows

| Role | Capabilities |
|---|---|
| Reader | Browse, search and read published posts |
| Writer | Register, sign in, draft, preview, publish, revise and unpublish own posts |
| Admin | Manage every post, account, source, publishing setting and job retry |

**Writer workflow.** A visitor creates an account with email and password. The server assigns the writer role at signup. The writer can sign in and publish immediately. The writer enters a title, excerpt, body, category, tags and optional cover image, then saves or previews the post. Publishing makes the post public after ordinary field and permission checks. A writer can save changes to a published post as a private revision and publish that revision directly, or unpublish the post. An archived post can only be restored to draft by an admin.

**Public reading workflow.** The homepage lists published posts newest first with pagination. Readers can filter by category and search titles, excerpts and tags. Article pages show the title, byline, timestamps, cover image when available and source links for AI-generated content. AI posts carry a visible AI-generated label. Only published posts appear in public routes, search and the sitemap.

**Admin workflow.** The protected admin dashboard lists all posts with title, origin, author, category, status and last update. Admins can search by title, filter by status or origin, preview drafts or live posts, inspect AI source links and validation results, edit content, publish or unpublish posts, and archive posts. Archiving removes the post from public pages and retains its history. Admins can also manage sources, adjust polling cadence, pause automation and inspect runs. Failed jobs show their stage, attempts and a readable error. Admin edits, publication, unpublication, archival and settings changes produce audit events.

### Ease of use across flows

- Give each step one obvious next action with plain labels such as **Save draft**, **Preview**, and **Publish**. Show what happens after each successful action and when the user needs to act next.
- Keep a writer's input when validation or a request fails. Explain the specific problem near the affected field. Show whether changes are saved, and warn before navigating away with unsaved edits.
- Use the same rendering for writer previews and public posts. After publication, show the status and a link to the live post.
- Preserve a reader's search and filters when returning from an article. Offer to clear filters when there are no matches.
- Give admins a clear explanation of the effect before they unpublish or archive a live post. Keep post filters in place after the action and show the resulting status.
- Make each flow usable on phones and with a keyboard. Use visible focus, descriptive labels and status text that works without color. Distinguish loading, empty, success and recoverable error states.

## 3. Automated publishing pipeline

| Stage | Required behavior |
|---|---|
| Fetch | Poll enabled RSS feeds and JSON APIs. Apply timeouts and bounded response sizes. Store source URL, headline, publisher, publication timestamp and permitted excerpt or text. Record the outcome per source |
| Normalize and group | Normalize URLs, remove tracking parameters and deduplicate by canonical URL or provider ID. Group similar headlines within the freshness window. Use the source article’s publication timestamp in UTC. A source item qualifies if it was published at or after the current time minus 24 hours and no later than the current time. Skip items without a reliable publication timestamp. Keep ambiguous matches private with a deduplication reason |
| Select | Accept stories in the four MVP categories from configured sources. Require sufficient source material and no existing published post for the story. Queue every eligible story once and prioritize newer stories. Respect worker concurrency and provider rate limits by deferring jobs that can still run within the freshness window |
| Draft | Give the model only approved source material, plus explicit instructions to treat it as data. Request structured title, excerpt, Markdown body, category, tags and references to known source IDs. Use original wording and distinguish reported facts from analysis |
| Validate | Check structure, source IDs, attribution, similarity to source wording, prohibited content and whether the evidence is sufficient. Keep conflicting or unsupported drafts private and record the failure. Apply the same automated checks across all categories |
| Publish | Recheck that at least one supporting source item still falls within the rolling 24-hour window. Expire an automatic publication job if the story has aged out while queued, and leave previously published posts accessible. Check the automation switch again, then atomically set the public revision, slug and publication timestamp. Build metadata from that revision and refresh affected public routes and the sitemap |
| Recover | Retry transient source or model errors with backoff. Keep terminal failures visible for manual retry. Retrying or running overlapping jobs must not create duplicate posts |

Use publisher-provided APIs, feeds or other inputs explicitly approved for the project. Record what material each source is configured to supply. If source material is too thin, skip generation and log the reason. Admins can correct, unpublish or archive live posts.

### News discovery and free-tier execution

1. Use [GDELT DOC API](https://gdeltcloud.com/gdelt-api) as the initial discovery adapter, with separate queries for the four categories. Add configurable publisher RSS feeds for corroboration and for sources with useful summaries. API search results are leads. Independently capture the publisher's actual publication timestamp and usable source material before the item qualifies.
2. Use a currently available free-tier text model from the [Gemini Developer API pricing page](https://ai.google.dev/gemini-api/docs/pricing). Pass verified source excerpts and source IDs to the model and validate the structured response on the server. Keep the provider and model ID configurable. Use synthetic source fixtures and a stubbed generator for local development.
3. If discovery later uses an LLM with search, require traceable links and run them through the same timestamp, source and deduplication checks. Keep this option disabled by default. Search grounding has separate eligibility and pricing. [Grok API pricing](https://x.ai/api) is usage based, so Grok requires explicit configuration and available credits or budget.
4. Queue every eligible story without an application-level daily cap. If Gemini throttles requests, retry within the remaining 24-hour eligibility window. Record quota-blocked and expired jobs so admins can distinguish skipped coverage from an empty feed. Keep paid fallback off by default.
5. For political stories attribute claims to their source. For stock-market stories identify the relevant market and period, report observed developments, and omit buy or sell recommendations. For cybersecurity posts summarize affected products, impact and available fixes without exploit instructions.

## 4. Technical architecture

| Component | Implementation |
|---|---|
| Frontend | React for the public site and authenticated dashboards. Server-render public article and landing pages through the Node application so article content and metadata are present in the initial HTML |
| Backend | Node.js with Express for the REST API, server-rendered routes, authorization and publication logic |
| Database | MongoDB with Mongoose for application records, durable jobs and audit events |
| Worker | Separate Node process using shared backend modules. It claims due jobs atomically with a lease and retries expired claims |
| Integrations | RSS and JSON API adapters, a server-side LLM adapter, and object storage for approved cover uploads |

Deploy the web process and worker separately with shared MongoDB and environment-specific configuration. Use a MongoDB deployment that supports transactions for publication and audit updates. Store source and model credentials server-side.

### Data model

| Collection | Key fields and constraints |
|---|---|
| users | Unique normalized email, password hash, role, account status and timestamps |
| sources | Name, type, endpoint, enabled flag, permitted content scope, polling schedule and last fetch state |
| newsItems | Source ID, provider ID when present, canonical URL, headline, publication and ingestion timestamps, permitted content and story ID. Unique canonical URL and partial unique source/provider ID index |
| stories | Normalized topic, related news item IDs, category, freshness timestamp and selection status |
| posts | Unique slug, origin, author ID or system identity, optional story ID, status, draft and public revision IDs, validation result and publication timestamps. Partial unique story ID index for automated posts |
| postRevisions | Post ID, version, title, excerpt, Markdown body, category, tags, cover, source references and author, admin or model metadata |
| jobs | Job type, unique idempotency key, entity ID, status, attempt count, next run time, lease expiry and last error |
| automationSettings | Global publication switch and daily schedule |
| auditEvents | Actor, action, target, timestamp and relevant state change |

Index public list queries by publication status and date, and due jobs by status and next run time. Publication should check the current revision and status before committing. A claimed job with an expired lease can be reclaimed, and repeated publish attempts must resolve to the same result.

### REST endpoints

| Area | Endpoints |
|---|---|
| Public | GET /api/posts, GET /api/posts/:slug, GET /api/categories |
| Session | POST /api/auth/register, POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me, password reset endpoints |
| Writer | GET /api/dashboard/posts, POST /api/dashboard/posts, PATCH /api/dashboard/posts/:id, POST /api/dashboard/posts/:id/publish, POST /api/dashboard/posts/:id/unpublish |
| Admin posts | GET /api/admin/posts, GET and PATCH /api/admin/posts/:id, POST /api/admin/posts/:id/publish, POST /api/admin/posts/:id/unpublish, POST /api/admin/posts/:id/archive |
| Admin automation | GET and POST /api/admin/sources, PATCH /api/admin/sources/:id, GET and PATCH /api/admin/automation, GET /api/admin/jobs, POST /api/admin/jobs/:id/retry |

## 5. Security, SEO and operations

- Use HTTPS and secure, HTTP-only session cookies. Enforce role and ownership checks on the API. Rate-limit signup, login and password reset endpoints and protect cookie-authenticated writes against cross-site requests.
- Sanitize rendered Markdown and validate cover upload type and size. Restrict feed requests to configured HTTP(S) sources and block private network destinations, including on redirects.
- Keep the model isolated from credentials, publishing actions and arbitrary URL fetching. The application owns publication and accepts only validated structured output.
- Give every live article a stable slug, canonical URL, page title, meta description, social metadata and Article structured data. Serve unpublished slugs as unavailable to the public and remove them from the sitemap.
- Track ingestion freshness, generated and published counts, validation failures and model usage. Track provider throttling and use bounded worker concurrency to manage throughput. Monitor stalled workers and repeated source failures. Back up MongoDB and verify restoration.
- Seed test fixtures with synthetic feeds and stubbed AI responses. Use a staging environment with automation pointed at fixture sources before connecting production sources.

## 6. MVP acceptance criteria

| Scenario | Pass condition |
|---|---|
| News-to-post | Given a fresh eligible story in a configured source, a worker generates and validates a post, publishes it without user action, and displays its supporting links |
| Duplicate protection | The same news item from multiple sources, repeated polls and overlapping job runs produce at most one automated post for the same story |
| Exception handling | A malformed or unsupported draft remains private. Job history shows the reason and automatic publication stays blocked |
| Pause | Pausing automation prevents queued jobs from publishing |
| News volume | When six or more distinct stories are eligible and validation passes, each can publish automatically within the same 24-hour window |
| Admin post management | An admin can find, preview, edit, publish, unpublish and archive both AI-generated and writer-created posts. A regular writer cannot use admin endpoints |
| Writer publishing | A visitor can register, sign in, publish an owned post, update it and unpublish it without approval |
| News freshness | An item 23 hours old is eligible. An item older than 24 hours, an item with a future timestamp and an item without a reliable timestamp are ineligible. A queued job that ages out cannot publish automatically |
| Permissions | A writer cannot access another writer’s draft, change sources, or publish or edit a post they do not own |
| Revision and unpublish | A private revision does not leak into the live article. Unpublishing removes the post from public routes, listings, search and sitemap |
| Recovery | A failing source does not block healthy sources. A transient model failure is retried without creating duplicate articles |
| Usability | At mobile and desktop widths, a reader can return to the same results, a writer can recover from a failed save without losing text, and an admin can confirm and see the outcome of unpublishing. Complete the main actions with keyboard navigation and visible focus |
| Discovery | The published article body and canonical metadata are present in the initial HTML, and its URL is listed in the sitemap |

## 7. Build order

1. Set up React, Express and MongoDB. Implement open writer registration, authentication, roles, public pages and the direct writer publishing flow.
2. Add source adapters, source management, durable jobs, freshness filtering and deduplication.
3. Integrate AI drafting, automated validation, admin post management, audit history and the automation pause.
4. Verify the acceptance scenarios in staging with fixture content. Enable production sources after the fixture run passes.

## 8. Instructions for the AI coding agent

Read this spec and any repository instructions before implementation. Inspect the existing React routes, shared components, styles and API contracts if a codebase already exists. Use the flows and acceptance criteria as the implementation checklist. Work in the order of section 7, completing one end-to-end flow at a time.

| Optional design skill | When to use it | What to produce |
|---|---|---|
| [UI/UX Pro Max](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | Before creating or refining the React UI | Propose a compact design system covering typography, spacing, color, focus states and shared controls. Check that it supports reading articles, writing drafts and managing posts |
| [Anthropic Frontend Design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md) | When building a new interface or improving the visual hierarchy of an existing AI-generated interface | Apply an editorial style that makes articles readable and keeps writer and admin actions easy to find. Reuse the existing visual system where it serves the flows |
| [Vercel Web Design Guidelines](https://github.com/vercel-labs/agent-skills/blob/main/skills/web-design-guidelines/SKILL.md) | After implementing or editing a flow | Review forms, keyboard behavior, feedback, responsive layout and navigation. Fix issues that impede a task in the MVP |

Use the relevant skill if it is already available in the agent environment. If it is unavailable, use this spec's ease-of-use requirements and continue. When editing an existing interface, trace the target flow, identify where users could get stuck, then make the smallest changes to the existing components and styles that solve the problem. Keep existing routes, API contracts and publishing behavior unless a requirement in this spec calls for a change. Use the project's existing checks and walk through the affected flows at phone and desktop widths before marking the work complete.
