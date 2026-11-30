# Render deployment notes

This project is an Express + Vite application. Render should run it as a **Web Service**, not a static site.

## Render settings
- Runtime: Node
- Build command: `npm install && npm run build`
- Start command: `npm start`
- Health check path: `/api/campaign`
- Environment: `NODE_ENV=production`
- Add `GEMINI_API_KEY` only if Gemini features are used.
- Set `APP_URL` to the final Render URL.

The included `render.yaml` configures a persistent disk at `/opt/render/project/src/data`, because the app currently stores registrations in `data/vivah-utsav.json`. Without persistent storage, local JSON data can be lost on redeploy/restart. A persistent disk requires a paid Render plan and allows one service instance; for scaling, migrate registrations to a managed database.

## Google/Firebase admin login
The server allowlist is restricted to `babujagdishjewellers@gmail.com`. In Firebase Authentication, enable Google sign-in and add the exact Render hostname under Authentication > Settings > Authorized domains. Ensure the Firebase project used by the frontend is the intended project. The account must be allowed by that Firebase project.

## Before production
1. Add the real secrets in Render Environment; never commit private service-account keys.
2. Confirm Firebase Auth provider and authorized domain.
3. Test customer registration, duplicate-mobile prevention, admin login, Sheets sync, and lucky draw.
4. Do not treat a successful build as proof that third-party authentication/Sheets are configured.
