# External Integrations

**Analysis Date:** 2026-12-24

## APIs & External Services

**Convex Backend:**
- Convex Cloud - Reactive database, auth-like user records, queries, mutations, actions, file storage, cron jobs, and HTTP endpoints
  - Client: `convex/react` and `ConvexReactClient`
  - Server: `convex/server`
  - URL config: `EXPO_PUBLIC_CONVEX_URL`
  - Site URL config: `EXPO_PUBLIC_CONVEX_SITE_URL`
  - Initialization: `app/_layout.tsx`
  - EAS values: `eas.json`

**Groq API:**
- Used for speech-to-text and text generation chat/completion
  - SDK/Client: Direct `fetch` calls
  - Endpoints: `https://api.groq.com/openai/v1/audio/transcriptions` and `https://api.groq.com/openai/v1/chat/completions`
  - Auth: `GROQ_API_KEY`
  - Implementation: `convex/audio.ts`, `convex/aiNotes.ts`, `convex/aiGoals.ts`, and `convex/spongyAI.ts`

**Google Gemini API:**
- Used for audio transcription, text generation, cleanup, and AI goal/note workflows
  - SDK/Client: Direct `fetch` calls to the Generative Language API
  - Endpoint: `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`
  - Auth: `GEMINI_API_KEY`
  - Implementation: `convex/audio.ts`, `convex/aiNotes.ts`, `convex/aiGoals.ts`, `convex/spongyAI.ts`, and `convex/http.ts`

**Aladhan Prayer Times API:**
- Provides daily prayer timings for configured coordinates and calculation method
  - SDK/Client: Direct `fetch`
  - Endpoint: `https://api.aladhan.com/v1/timings/{date}`
  - Auth: None detected
  - Implementation: `utils/prayerTimes.ts`

**Google Fonts CDN:**
- Web font loading for Cairo and Plus Jakarta Sans
  - SDK/Client: Direct `<link>` and stylesheet loading
  - Auth: None
  - Implementation: `app/+html.tsx` and `utils/globalFont.ts`

**Exa MCP:**
- Development MCP configuration is present for Exa
  - Config: `config/mcporter.json`
  - Endpoint: `https://mcp.exa.ai/mcp`
  - Auth: Not configured in the file
  - Runtime usage: Not detected outside the MCP configuration

## Data Storage

**Databases:**
- Convex database
  - Connection: `EXPO_PUBLIC_CONVEX_URL`
  - Client: Convex generated API and `convex/react`
  - Schema: `convex/schema.ts`
  - Primary entities: users, todos, project categories/subcategories/projects/resources/checklists, yearly goals/achievements/templates, monthly blueprints, topic nodes/edges, insights, day sessions, activity logs, Spongy widgets/messages/memories, and checklist item tables

**Local Client Storage:**
- `@react-native-async-storage/async-storage` is used for cached app data and offline sync queues
  - Implementation: `utils/offlineStorage.ts`, `utils/localDatabase.ts`, and `src/utils/asyncStorage.ts`
- Expo Secure Store stores authentication/session-adjacent values on native platforms
  - Implementation: `hooks/useAuth.tsx`
- Web auth/storage falls back to `localStorage`; native fallback uses an in-memory map
  - Implementation: `hooks/useAuth.tsx`

**File Storage:**
- Convex storage for profile pictures and audio/voice messages
  - Upload URL generation: `convex/auth.ts` and Convex mutations
  - Storage fields: `profilePictureId`, `profilePictureUrl`, `audioStorageId`, and `spongyMessages.audioStorageId`
  - Schema: `convex/schema.ts`
- Expo FileSystem uploads voice binaries directly to Convex HTTP endpoints
  - Implementation: `utils/voiceUpload.ts`
- Local device files are used for recording and media selection through Expo modules

**Caching:**
- In-memory caches and AsyncStorage-backed offline snapshots
  - Implementation: `utils/offlineStorage.ts`, `utils/localDatabase.ts`, `hooks/useOfflineQuery.ts`, and `hooks/useOfflineFirstData.ts`
- Convex realtime subscriptions provide server snapshot and optimistic update handling

## Authentication & Identity

**Auth Provider:**
- Custom account system backed directly by Convex
  - Implementation: `convex/auth.ts`, `hooks/useAuth.tsx`, and `app/auth.tsx`
  - Anonymous users: Created by `createAnonymousUser`; client stores the Convex user ID
  - Email/password: Sign-up and sign-in mutations in `convex/auth.ts`
  - Password storage: `bcryptjs` hashes passwords before storing
  - Session model: The client stores the selected Convex user ID rather than an external auth provider token
  - Native secure storage: `expo-secure-store`
  - Web storage: `localStorage`
  - Account linking: Anonymous accounts can be upgraded through sign-up with `anonymousId`
  - Sign-out: Creates a fresh anonymous Convex user

**Auth Boundaries:**
- Queries and mutations receive a client-supplied `userId`/document IDs; no Convex identity-provider integration was detected
- Public mutations and queries are not protected by Convex Auth, Clerk, or Supabase authentication in the files reviewed

## Monitoring & Observability

**Error Tracking:**
- No third-party error tracking SDK detected

**Logs:**
- Console logging in app and Convex functions
- Convex function logs and scheduled job execution are expected through the Convex Cloud deployment
- GitHub Actions creates release artifacts and GitHub releases

## CI/CD & Deployment

**Hosting:**
- Expo/EAS for native builds
- Static Expo web export
- Convex Cloud for backend deployment

**CI Pipeline:**
- GitHub Actions workflow: `.github/workflows/build.yml`
- Trigger: Version tags matching `v*` or manual dispatch
- Android environment: Ubuntu, Node.js 18, JDK 17, and Android SDK
- Build: `npx eas-cli build --platform android --profile production --local`
- Output: `app-production-release.apk`
- Release: GitHub release creation/upload for tag builds
- Secrets: `EXPO_TOKEN` and `GITHUB_TOKEN` are consumed by GitHub Actions

**EAS Configuration:**
- Development client profile
- Internal preview APK profile
- Production APK profile with remote app-version source and auto-increment
- iOS simulator development profile
- Configuration: `eas.json`

## Environment Configuration

**Required public variables:**
- `EXPO_PUBLIC_CONVEX_URL`
- `EXPO_PUBLIC_CONVEX_SITE_URL`

**Required Convex server variables:**
- `GROQ_API_KEY`
- `GEMINI_API_KEY`

**Secrets location:**
- Convex deployment environment variables for Groq/Gemini server keys
- GitHub Actions repository secrets for `EXPO_TOKEN` and `GITHUB_TOKEN`
- EAS configuration contains public deployment URLs and project metadata, not secret API keys

## Webhooks & Callbacks

**Incoming:**
- Convex HTTP voice endpoints in `convex/http.ts`
  - `POST /api/voice/orchestrate`
  - `POST /api/voice/transcribe`
  - `OPTIONS` CORS handlers for both routes
- No third-party webhook receivers detected

**Outgoing:**
- Groq and Gemini API calls from Convex actions
- Aladhan prayer-times HTTP calls from `utils/prayerTimes.ts`
- Convex file upload/download HTTP calls from `utils/voiceUpload.ts` and `hooks/useSpongyOfflineQueue.ts`
- GitHub release callbacks are handled through GitHub Actions/CLI rather than app webhooks

---

*Integration audit: 2026-12-24*
