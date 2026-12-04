# AI Agency

Your AI digital agency. You post a business to the CEO. A team of AI agents researches it and prepares:

- a short German pitch text explaining why the business needs a website
- a PDF preview of how its website could look
- an internal pricing note for you only

The agency never contacts businesses. Nothing moves forward without your approval.

## Build status

| Phase | Contents | Status |
|---|---|---|
| 1 | Database, owner login, dashboard, CEO chat, business intake, project board, approval system, settings, Docker | **Done** |
| 2 | Agent engine (Claude Code on your subscription), CEO, Team Leader, Researcher, Team & Logs page | **Done** |
| 3 | Photo uploads, Planner, Web Designer (PDF), Copywriter, Editor, pricing note, presentation for approval | **Done** |
| 4 | Isometric virtual office driven by live agent events | **Done** |
| 5 | Hardening: daily backups + restore, two-factor login, retry failed tasks, GDPR deletion, system status | **Done** |

### What happens when you post a business (optionally with photos)

1. **CEO** hands the project to the Team Leader and confirms to you.
2. **Researcher** checks whether the business really has no website and writes a sourced profile.
3. **Planner** writes a design brief: colours, fonts, sections, German draft texts, which photo goes where, and suggested add-ons.
4. **Web Designer** builds the homepage mockup. It looks at its own screenshots to check desktop and mobile, then submits. The mockup is rendered into a **PDF proposal**: cover, desktop pages, smartphone view and next steps, in German. It is never published.
5. **Copywriter** writes the **German pitch text** (120–200 words).
6. **Editor** checks both: German spelling, facts, layout and the mobile view. It can send work back, at most twice.
7. **Team Leader** writes the **internal pricing note**. It picks add-ons from your price list; the prices are calculated by code, not by the AI.
8. **CEO** presents the PDF and the text in your **Approvals** screen and summarises everything in the chat.

You approve, request changes or reject. If you request changes, your comment goes back through the CEO to the team.

---

## Install on Windows (first time, about 20 minutes)

### 1. Check your PC
- Windows 10 (22H2) or Windows 11, 64-bit
- At least 8 GB RAM (16 GB recommended)
- About 10 GB of free disk space

### 2. Install WSL2 (the Linux layer Docker needs)
Right-click **Start**, choose **Terminal (Admin)** or **PowerShell (Admin)**, and run:

```powershell
wsl --install
```

Restart your PC when it asks you to.

### 3. Install Docker Desktop
1. Download it from <https://www.docker.com/products/docker-desktop/> and install it with the default options.
2. Start Docker Desktop and wait until it shows **"Engine running"**.

If Docker says virtualization is disabled, turn on "Intel VT-x" or "AMD-V/SVM" in your PC's BIOS settings.

### 4. Install Git
Download it from <https://git-scm.com/download/win> and install it with the default options.

### 5. Download the agency
Open **PowerShell** (no admin needed). Replace `<your-github-name>` with your GitHub username:

```powershell
cd $HOME
git clone https://github.com/<your-github-name>/ai-agency.git
cd ai-agency
copy .env.example .env
notepad .env
```

In Notepad, change `POSTGRES_PASSWORD=agency` to a password of your own, then save and close.

### 6. Start it
```powershell
docker compose up -d --build
```

The first start takes a few minutes. When it's finished, open **<http://localhost:3000>** in your browser and create your owner password.

The app is reachable only from your own computer, not from other devices on your network.

### 7. Connect your Claude subscription (for the agents)
The agents run on your own Claude Pro/Max subscription through Claude Code, so there's no extra AI cost. Connect it once:

```powershell
docker compose run --rm agents claude setup-token
```

1. It shows a link. Open it in your browser, log in to Claude and allow access.
2. Copy the code shown in the browser back into PowerShell, if it asks for one.
3. It then prints a long token starting with `sk-ant-oat…`. Copy it.
4. Open `.env` in Notepad and paste it after `CLAUDE_CODE_OAUTH_TOKEN=`. Save the file.
5. Restart: `docker compose up -d`.

The sidebar should now show **"Engine running"**. Post a business in **CEO Chat** and watch **Team & Logs**.

Keep `.env` private: the token lets anyone use your Claude subscription. It is valid for one year. To revoke it, go to claude.ai → Settings.

**About usage limits:** the agents share your plan's normal usage limits with your own Claude chats. If a limit is reached, the agents show **"Waiting for capacity"** and continue on their own later. To save usage, set `AGENT_MODEL_OVERRIDE=sonnet` in `.env`.

### Everyday use (easiest)

In the `ai-agency` folder, double-click:
- **Start Agency.bat** – starts Docker Desktop if needed, starts the agency and opens the dashboard.
- **Stop Agency.bat** – stops it. Your data is kept.
- **Update Agency.bat** – downloads my newest version and restarts.

Tip: right-click **Start Agency.bat → Send to → Desktop (create shortcut)**.

### Everyday use (commands)

| What | Command (run in the `ai-agency` folder) |
|---|---|
| Start | `docker compose up -d` |
| Stop | `docker compose down` |
| Update to the newest version | `git pull` then `docker compose up -d --build` |
| See what the agents are doing | **Team & Logs** page, or `docker compose logs -f agents` |

`docker compose down` keeps your data. It's stored in a Docker volume called `ai-agency_dbdata`. Never run `docker compose down -v`, because the `-v` deletes all of your data.

### Optional: try the approval screen with demo data
```powershell
docker compose run --rm migrate npx tsx scripts/seed-demo.ts
```

This adds one project clearly marked **[DEMO]**. It is not real agent work.

---

## Virtual Office

The **Virtual Office** page shows your seven AI employees in an isometric office:
- glass offices for the CEO and Team Leader
- an open workspace
- a meeting room and a presentation room
- a lounge

Pan, zoom and rotate with the mouse or by touch, and click anyone to see what they're doing.

**Every movement comes from real records:**
- **Sitting at the desk** with screens on: the agent is running right now. The bubble shows its actual last action, such as the web search it just ran or the design it's checking.
- **Walking to a colleague:** it just handed over work or sent a message (task assignment, report, finished work).
- **CEO in the presentation room:** it just presented finished work in your approval screen.
- **Hourglass:** waiting for Claude usage capacity. **Warning sign:** a task failed.
- **Faded, "Offline":** the agent engine isn't running.

Character model: "RobotExpressive" by Tomás Laulhé, CC0 (public domain). Furniture and rooms are generated in code. See `public/office/CREDITS.txt`.

## Finding businesses automatically (Searcher)

On the **Leads** page, fill in *what* and *where* (e.g. "hair salons", "Koblenz") and click **Ask the CEO**. You can also just tell the CEO in the chat.

The CEO passes it to the Team Leader, who has the **Searcher** run Google Maps searches. The Searcher keeps only businesses that have **no website, or only a Facebook/Instagram/directory page**. It skips closed businesses and ones you already have.

The results appear on the **Leads** page. Tick the ones worth a proposal and click **Start projects**; only then does the full package start. **Dismiss** removes the rest.

How it works: the searches run through the **Google Maps Scraper Kit v2.3.2** (MIT licence, github.com/Mahanaicoach/google-maps-scraper-kit). It runs as its own `scraper` container, built unchanged from that release. It isn't reachable from your network, and it doesn't collect emails or social media profiles.

**Please note:**
- **Scraping Google Maps is against Google's terms of service.** If you search a lot, Google may temporarily slow down or block your internet connection, and normal Google searches may then show captchas. That's why the agency allows at most **6 searches per day and 60 results per search** (change with `SCRAPER_MAX_SEARCHES_PER_DAY` and `SCRAPER_MAX_RESULTS_PER_SEARCH` in `.env`).
- Business phone numbers and addresses can be personal data (e.g. for sole traders). Use them only to prepare proposals, and dismiss leads you don't need.
- The first `docker compose up -d --build` after this update also builds the scraper, which takes a few extra minutes.

## Security, backups and maintenance

### Two-factor login (recommended)
Go to **Settings → Security → Two-factor login → Set up**:
1. Scan the QR code with an authenticator app (Google Authenticator, Microsoft Authenticator, 2FAS, Aegis…).
2. Enter the 6-digit code to confirm.
3. **Save the 8 recovery codes** that appear. Each one logs you in once if you lose your phone.

From then on, logging in needs your password plus the current code from the app.

### Backups
The `backup` container saves the database and all photos/PDFs every day into the **`backups`** folder next to `docker-compose.yml`, and keeps 14 days (change it with `BACKUP_KEEP_DAYS` in `.env`). **Settings → System status** shows when the last backup was made.

Copy that folder to a USB stick or cloud drive from time to time. A backup on the same PC doesn't help if the PC breaks.

| What | Command |
|---|---|
| Back up right now | `docker compose exec backup /scripts/backup.sh once` |
| List backups | `docker compose exec backup /scripts/restore.sh` |
| Restore a backup (**replaces all current data**) | `docker compose stop web agents`, then `docker compose exec backup /scripts/restore.sh 2026-12-24_0300`, then `docker compose up -d` |

### When something fails
- A failed task shows a **Try again** button on the project page and on **Team & Logs**.
- **Settings → System status** checks the database, the agent engine, your Claude sign-in, the PDF browser, storage and backups. Each problem says what to fix.

### Deleting a business's data (GDPR)
If a business asks you to delete its data, open the project, go to **Delete all data** and type the business name to confirm. This permanently removes the business, its photos, PDFs, texts, messages and logs. The history only records that a deletion happened, without any details.

### Troubleshooting on Windows
- **"Docker Desktop is starting…" never finishes:** restart Windows. Make sure virtualization is on (Task Manager → Performance → CPU → "Virtualization: Enabled").
- **Port 3000 already in use:** another program uses it. Change `127.0.0.1:3000:3000` in `docker-compose.yml` to `127.0.0.1:3001:3000` and open http://localhost:3001.
- **The dashboard doesn't open (localhost:3000 not reachable):** Docker Desktop isn't running. Double-click **Start Agency.bat**, or start Docker Desktop and run `docker compose up -d`.
- **"no configuration file provided":** you're not in the project folder. Run `cd $HOME\ai-agency` first.
- **"claude is not recognized":** Claude Code isn't installed on Windows. Use `docker compose run --rm agents claude setup-token` instead.
- **The agents do nothing:** check Settings → System status. Usually the Claude sign-in token is missing (step 7) or the engine is stopped (`docker compose up -d`).
- **Line endings:** the repository forces Linux line endings (`.gitattributes`), so the scripts work inside Docker even on Windows. If you downloaded the code as a ZIP instead of with `git clone`, use `git clone`.

## Photos

Upload photos when you post a business, or later on the project page (JPG/PNG/WebP, up to 15, 15 MB each). Only you and the agents can see them. The Planner and Web Designer decide where they fit.

Upload photos before the Planner starts (that is, within the first minutes), so they're included in the first design. Photos you add later are used when you request changes.

Photos taken from a business's Instagram or Google Maps belong to the business or the photographer. Using them in a preview shown only to that business is generally low-risk. Ask for permission before using them on a real website.

## How the agents work

- Every agent is a separate Claude Code process. It is started for one task, with its own instructions (`src/agents/prompts.ts`) and its own model.
- **Agents only act through tools.** Claude Code's file, shell and other built-in tools are switched off (`--tools`). Only the Researcher gets web search and web page reading.
- **Design mockups are rendered in a locked-down browser:** JavaScript is off, and nothing outside is loaded except Google Fonts and your uploaded photos.
- Company actions go through a private tool server (`src/agents/mcp-server.ts`). It offers each agent only its own tools, listed in `src/agents/roster.ts`. A tool outside an agent's list is refused and logged as "blocked".
- **Agents wake up when there's work:** an unread message, or a task assigned by the Team Leader.
- **Every run and every tool call is recorded.** It appears on the Team & Logs page, and Phase 4's virtual office will animate from exactly these records.
- **Problems:** a failed task is retried up to 3 times, then escalated up the hierarchy (Researcher → Team Leader → CEO → you). A usage limit pauses the agent instead of failing.
- **Safety cap:** at most 20 runs per agent per hour by default (`AGENT_MAX_RUNS_PER_HOUR`). This stops agents from endlessly messaging each other.

## How the rules are enforced

- **You only talk to the CEO.** Message routing is checked in code (`src/lib/hierarchy.ts`) and again by the database, which refuses any message that breaks the hierarchy.
- **Only the CEO can present work to you,** and only you can decide. The approval code (`src/lib/approvals.ts`) is the only place decisions are written, and it is only called after your login is checked.
- **Approvals can't be changed afterwards.** Decisions, messages and activity events are append-only. The database blocks edits and deletions of them.
- **Approvals are tied to one version.** If the team makes a new version of a design, your approval of the old version doesn't count for it.
- **Building or publishing a website** needs your explicit authorization. It is only possible once the latest design *and* the latest text are approved.

## For developers

- Stack: Next.js 15 (App Router), TypeScript, Tailwind CSS 4, PostgreSQL 16 (`postgres` driver), Zod. Plain SQL migrations live in `db/migrations`.
- Local development without Docker:
  ```bash
  npm install
  DATABASE_URL=postgres://... npm run migrate
  npm run dev
  ```
- Tests: `TEST_DATABASE_ADMIN_URL=postgres://user@localhost:5432/postgres npm test`. Each run creates a temporary database and deletes it afterwards.
- The engine tests use `tests/fake-claude.ts`, a scripted stand-in for the `claude` command. It talks to the real tool server and database without using AI, so the full chain is tested without spending subscription usage.
- Run the engine locally: `DATABASE_URL=... npm run engine` (needs Claude Code installed and logged in).
