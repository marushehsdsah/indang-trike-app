# Free deployment

Everything runs on free tiers with no credit card:

| Part | Service | Free-tier notes |
| --- | --- | --- |
| Database | [MongoDB Atlas](https://www.mongodb.com/cloud/atlas/register) M0 | 512 MB, permanent. |
| Backend (API + live updates) | [Render](https://render.com) free web service | Sleeps after 15 idle minutes; the first request then takes about a minute (the app waits up to 70 s). 750 instance hours a month covers one service. |
| Maps | [OpenFreeMap](https://openfreemap.org) | No key, account, or limit. |
| App | Local Gradle build (or EAS Build) | An APK installed straight onto phones. |

## 1. Database: MongoDB Atlas

1. Create a free account and an **M0** cluster. Pick AWS **Singapore
   (ap-southeast-1)**, closest to the Render region below.
2. **Database Access** → add a database user with a generated password.
3. **Network Access** → add `0.0.0.0/0`. Render's free services have no fixed
   outbound address, so the database user's password is what protects it.
4. **Connect → Drivers** → copy the connection string and add the database
   name before the `?`:
   `mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/indang_trike_db?retryWrites=true&w=majority`

## 2. Backend: Render

The repository contains `render.yaml`, which describes the service: it builds
from the repository root, installs only `indang-trike-backend`'s dependencies,
runs `node server.js`, and checks `/api/health`.

1. Push the code to GitHub (Render deploys from the repository).
2. In Render: **New → Blueprint**, choose this repository and branch.
3. When asked for `MONGO_URL`, paste the Atlas connection string.
4. After the deploy, open `https://<service>.onrender.com/api/health`; it shows
   `{"ok":true}` once the database is connected.

Each push to the branch redeploys automatically.

The admin web dashboard (God view) is for superadmin accounts, and the app's
admin screens for superadmins and TODA admins; both roles are set on the
account in the database, not by a server setting (see
[Superadmins and admins](god-view.md#superadmins-and-admins)). When moving from
the old `GOD_VIEW_ADMIN_PHONES` list, seed a superadmin into the database (and
give each existing admin account its TODA) right before deploying, so no one
is locked out. A superadmin is a new account with a username and no email
(`scripts/staff-account.js create`); the accounts on that list stay as they are. Then
delete the variable from the API service. The dashboard is a
separate Render Static Site (`indanggo-god-view` in `render.yaml`); see
[God view](god-view.md) for creating it and the mobile app rollout. The local
`.env.backend` file is not uploaded.

### Staff usernames: updating from before them

Staff (admins and superadmins) log in with a username, not their mobile
number ([Superadmins and admins](god-view.md#superadmins-and-admins)). When
deploying that update over a database whose staff have none yet, keep them
from being locked out:

1. **Before pushing**, give every staff account its username in the
   production database. With production's `MONGO_URL` in `.env.backend` (or
   the environment) for this only:

   ```sh
   node scripts/staff-account.js list
   node scripts/staff-account.js set-username 09171234567 alitoda.admin --apply
   ```

   Each run names the database first; without `--apply` nothing is written.
   This is safe while the old server runs: it ignores the new field, and the
   script builds no indexes. If the connection times out with
   `queryTxt ETIMEOUT`, the network's DNS cannot look up Atlas addresses; use
   another DNS (for example 8.8.8.8) for that command.
2. **Push.** The server swaps the old mobile number index (unique across every
   account) for one that skips accounts without a number when it starts, so
   staff accounts may have none. Then redeploy God view, and build and share
   the new app: the old app's login field takes digits only, so staff need
   the new one. Passengers and drivers on the old app are not affected.
3. **Tell each staff member their username.** `list` shows any account still
   without one. New staff accounts are made with `create` (no number needed).

To roll back to the code from before usernames, first put the old index
back: in Atlas, drop the `users` index `phone_1` and create it again as
`{ phone: 1 }`, unique. That works only while every account has a number.

## 3. App: standalone APK

A standalone build bundles the JavaScript, so it needs no Metro and no PC; it
talks to the Render backend over HTTPS. The backend address is fixed at build
time through `EXPO_PUBLIC_API_URL`. A release build stops with "Release build
stopped: …" when it is missing, is not `https://`, or points at this PC or the
local network (`metro.config.js`), since phones could never reach the server;
development builds are not checked.

Locally in WSL (toolchain as in [development-build.md](development-build.md)):

```bash
export JAVA_HOME=$(echo ~/.local/android/jdk-17*) ANDROID_HOME=~/.local/android/sdk
export PATH="$JAVA_HOME/bin:$PATH"
export EXPO_PUBLIC_API_URL=https://<service>.onrender.com
npx expo prebuild --platform android --no-install
cd android
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64
```

The APK is `android/app/build/outputs/apk/release/app-release.apk`. Copy it to
a phone and open it to install (allow installing from that source). It is signed
with the development key, which is fine for sideloading but not for the Play
Store; a Play Store release needs `eas build --profile production` or an upload
key.

With EAS instead: `npx eas-cli env:create --name EXPO_PUBLIC_API_URL --value
https://<service>.onrender.com --environment preview`, then
`npx eas-cli build --profile preview --platform android`.

## Keeping it awake (optional)

To avoid the one-minute wake-up, a free uptime monitor (for example
cron-job.org or UptimeRobot) can request `/api/health` every 10 minutes. One
always-on service stays within Render's 750 free hours a month.
