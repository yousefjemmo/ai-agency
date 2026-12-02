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
| 2 | Agent engine (Claude Code on your subscription), CEO, Team Leader, Researcher | Next |
| 3 | Planner, Web Designer (PDF), Copywriter, Editor, pricing note | |
| 4 | Isometric virtual office driven by live agent events | |
| 5 | Hardening: tests, backups, error recovery | |

In Phase 1 the agents are shown as **offline**, because they don't exist yet. Messages and businesses you post now are saved, and the CEO will pick them up in Phase 2.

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

### Everyday use

| What | Command (run in the `ai-agency` folder) |
|---|---|
| Start | `docker compose up -d` |
| Stop | `docker compose down` |
| Update to the newest version | `git pull` then `docker compose up -d --build` |
| See what's happening | `docker compose logs -f web` |

`docker compose down` keeps your data. It's stored in a Docker volume called `ai-agency_dbdata`. Never run `docker compose down -v`, because the `-v` deletes all of your data.

### Optional: try the approval screen with demo data
```powershell
docker compose run --rm migrate npx tsx scripts/seed-demo.ts
```

This adds one project clearly marked **[DEMO]**. It is not real agent work.

---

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
