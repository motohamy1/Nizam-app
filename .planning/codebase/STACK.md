# Technology Stack

**Analysis Date:** 2026-12-24

## Languages

**Primary:**
- TypeScript - Application and backend code under `app/`, `components/`, `hooks/`, `utils/`, and `convex/`
- TSX - React Native screens and components, for example `app/_layout.tsx` and `components/AIGoalGeneratorModal.tsx`

**Secondary:**
- JavaScript - Metro and ESLint configuration in `metro.config.js` and `eslint.config.js`
- JSON - Expo/EAS, TypeScript, package, and MCP configuration

## Runtime

**Environment:**
- Expo SDK `58.0.20` with React Native `0.88.0` in `package.json`
- React `19.3.0` and React DOM `19.3.0`
- Node.js `18` is used in CI; the workflow is at `.github/workflows/build.yml`
- Java `17` is used for Android builds in `.github/workflows/build.yml`

**Package Manager:**
- npm
- Lockfile: `package-lock.json`

**Platforms:**
- iOS via Expo; bundle identifier is `com.motohamy.nizamapp` in `app.json`
- Android via Expo; package is `com.motohamy.nizamapp` in `app.json`
- Static web export; `app.json` configures `expo.web.output` as `static`
- Android local development/build and production APK profiles are configured in `eas.json`

## Frameworks

**Core:**
- Expo `58.0.20` - Native, web, build, and device integrations
- Expo Router `58.0.27` - File-based navigation from `app/`, with the entry point `expo-router/entry` in `package.json`
- React Navigation `7.x` - Underlying bottom tabs and navigation primitives
- React Native `0.88.0` - iOS, Android, and React Native Web UI
- Convex `1.32.0` - Reactive database, mutations, queries, actions, file storage, cron jobs, and HTTP routes

**Testing:**
- No dedicated test runner or test framework configuration was detected
- ESLint is the only configured validation tool

**Build/Dev:**
- Metro - Bundling via `metro.config.js`
- EAS CLI `>=18.3.0` - Cloud/local builds and submission via `eas.json`
- Expo development client - Enabled by the `development` EAS profile in `eas.json`
- ESLint `9.25.0` with `eslint-config-expo` `58.0.4` - Linting via `eslint.config.js`

## Key Dependencies

**Core UI and Navigation:**
- `@react-navigation/native` `7.1.8` and `@react-navigation/bottom-tabs` `7.4.0` - Navigation support
- `expo-router` `58.0.27` - Route tree and typed routes
- `react-native-safe-area-context` `5.10.1` - Safe-area layout
- `react-native-gesture-handler` `3.3.0` - Gesture handling
- `react-native-reanimated` `4.7.1` and `react-native-worklets` `0.13.0` - Animations and native worklets
- `react-native-keyboard-controller` `1.25.1` - Keyboard-aware layouts
- `react-native-svg` `15.16.0` - SVG rendering
- `react-native-webview` `14.0.1` - Embedded web content

**Fonts and Visuals:**
- `@expo-google-fonts/cairo`, `@expo-google-fonts/plus-jakarta-sans`, and `@expo-google-fonts/archivo-black` - App fonts
- `expo-linear-gradient`, `expo-blur`, `expo-image`, and `expo-symbols` - Styling and visual assets
- `expo-vector-icons` - Icon components
- `ogl` - Additional graphics support

**Device and System Integrations:**
- `expo-notifications` `58.1.12` - Local and background notifications
- `expo-task-manager` and `expo-background-fetch` - Scheduled/background work
- `expo-audio` - Recording and audio playback
- `expo-secure-store` - Secure native credential/session storage
- `@react-native-async-storage/async-storage` `2.2.0` - Offline and settings persistence
- `@react-native-community/netinfo` `12.0.1` - Connectivity detection
- `expo-file-system` - Binary uploads and file access
- `expo-image-picker` and `expo-document-picker` - Media selection
- `expo-localization` - Locale/device integration
- `expo-haptics` - Haptic feedback
- `expo-constants` - Runtime/app configuration

**Backend and Security:**
- `convex` `1.32.0` - All backend and realtime data access
- `bcryptjs` `3.0.3` - Password hashing and verification in `convex/auth.ts`
- `fast-text-encoding` and `react-native-get-random-values` - Runtime polyfills

**TypeScript Tooling:**
- `typescript` `6.0.3`
- `@types/react` `19.3.0`
- `@types/node` `26.2.0`
- Strict root TypeScript configuration in `tsconfig.json`

## Configuration

**Environment:**
- Public Convex endpoints are read from `EXPO_PUBLIC_CONVEX_URL` and `EXPO_PUBLIC_CONVEX_SITE_URL`
- EAS preview and production profiles set public Convex endpoints in `eas.json`
- Convex server integrations read `GROQ_API_KEY` and `GEMINI_API_KEY` in `convex/`
- The app falls back to a dummy Convex URL when `EXPO_PUBLIC_CONVEX_URL` is absent in `app/_layout.tsx` and `utils/backgroundTask.ts`
- No `.env` file contents are included in this mapping

**Build:**
- `app.json` - Expo app metadata, plugins, permissions, Android/iOS settings, web output, and typed routes
- `eas.json` - EAS CLI, build profiles, public Convex endpoint variables, and Android build type
- `metro.config.js` - Metro resolver customization
- `tsconfig.json` - Strict TypeScript settings and `@/*` project alias
- `convex/tsconfig.json` - Convex function ESNext and DOM environment
- `eslint.config.js` - Expo flat ESLint configuration

## Platform Requirements

**Development:**
- Node.js/npm for JavaScript dependencies
- Expo CLI-compatible environment
- Android SDK and JDK 17 for Android native builds
- Xcode is required for local iOS builds on macOS
- Convex project access for deployment and generated API data

**Production:**
- Android APK builds and iOS app bundles through Expo/EAS
- Static web hosting for Expo Router static output
- Convex cloud deployment for queries, mutations, storage, actions, and HTTP routes

---

*Stack analysis: 2026-12-24*
