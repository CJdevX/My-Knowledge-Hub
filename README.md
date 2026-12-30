# My Knowledge Hub

A personal knowledge management web application for capturing, organizing, searching, and reading posts from Facebook, Telegram, websites, and manual notes—backed by MongoDB for metadata and Google Docs / Google Drive for long-term document storage.

## Tech Stack

- **Frontend:** React, Vite, responsive CSS (`frontend/`)
- **Backend:** Node.js, Express 5, express-session (`backend/`)
- **Database:** MongoDB & Mongoose
- **Cloud Storage & Auth:** Google OAuth 2.0 (Web Server Flow), Google Docs API, Google Drive API, AES-256-GCM token encryption

## Features

- **Content Capture (`CapturePage`):** Paste a URL to extract title, full article/post content, `#hashtag` tags, and images (with manual editing fallback when platforms like Facebook restrict automated previews).
- **Positional Google Docs Embedding:** Embeds images inline inside the created Google Doc at exact `[[image:N]]` marker positions (or via **Insert at cursor**), automatically converting WebP/AVIF images to JPEG for Google Docs compatibility.
- **Knowledge Library (`LibraryPage`):** Search by keyword or `#tag`, filter by status, platform, category, favorites, archived state, and date range, and sort by newest or oldest.
- **In-App Reader & Management (`PostDetailPage`):** Read Google Docs content and inline images directly in the app, edit metadata/tags/content (syncing updates to Google Docs), archive/restore entries, or delete from both MongoDB and Google Drive.
- **Dashboard (`DashboardPage`):** Server-aggregated stats, recent saved items, recently accessed items, top tags, categories, and Google Storage status.

## Setup

### 1. Environment Variables

Copy `backend/.env.example` to `backend/.env` and fill in your values:

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/my_knowledge_hub

GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_REDIRECT_URI=http://localhost:5000/api/google/callback

TOKEN_ENCRYPTION_KEY=64_char_hex_key
SESSION_SECRET=your_session_secret

FRONTEND_URL=http://localhost:5173
```

Generate a 64-character hex `TOKEN_ENCRYPTION_KEY` in PowerShell:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 2. Install & Run (PowerShell)

**Terminal 1 – Backend (`backend/`):**

```powershell
npm install
npm run dev
```

**Terminal 2 – Frontend (`frontend/`):**

```powershell
npm install
npm run dev
```

Open `http://localhost:5173`, go to **Settings**, and connect your Google account.

## Main API Endpoints

- **Google OAuth:** `GET /api/google/auth`, `GET /api/google/callback`, `GET /api/google/status`, `POST /api/google/disconnect`, `GET /api/google/accounts`
- **Posts:** `POST /api/posts`, `GET /api/posts`, `GET /api/posts/search`, `GET /api/posts/:id`, `PUT /api/posts/:id`, `PATCH /api/posts/:id/archive`, `PATCH /api/posts/:id/restore`, `DELETE /api/posts/:id` (also mounted under `/api/v1/posts`)
- **Archive & Media:** `POST /api/v1/posts/:id/archive`, `GET /api/v1/posts/:id/content`, `GET /api/v1/posts/:id/doc-images/:objectId`, `GET /api/v1/posts/:id/images/:imageId`
- **Dashboard:** `GET /api/dashboard/stats`, `GET /api/dashboard/recent`
