# Automatic course access from Graphy: setup guide

Students used to get access by having their email typed into
`src/auth/allowedEmails.ts`. That list has been replaced: when someone
enrolls on Graphy, their email and plan are now saved automatically in
Firestore, and the app checks that record when they log in.

## What changed in this folder

**New: backend (Firebase Cloud Function)**
- `functions/`: the `enrollmentWebhook` function that Graphy calls on each new enrollment. It saves `enrollments/{email}` with the plan and expiry date.
- `functions/src/plans.ts`: plan durations, and which Graphy product ID maps to which plan. **Edit this.**
- `firestore.rules`: each student can read only their own enrollment record; nobody can write from the browser.
- `firebase.json`, `.firebaserc`: Firebase CLI config (project `hms-gannwheel`).
- `scripts/student-access.ps1`: manually grant or revoke access (free access, refunds).
- `scripts/migrate-existing-students.ps1`: one-time import of the old `allowedEmails.ts` list.

**Changed: frontend**
- `src/auth/firebase.ts`: also exports Firestore (`db`).
- `src/auth/AuthProvider.tsx`: after login, listens to the student's `enrollments` record and exposes `access` (active / expired / revoked / none) and `enrollment` (plan, expiry).
- `src/components/ProtectedRoute.tsx`: shows an "Access not available" screen when there's no active plan.
- `src/pages/Login.tsx`: no longer checks the hard-coded list.
- `src/auth/allowedEmails.ts`: deleted.
- `vercel.json`: SPA rewrite so refreshing `/login` doesn't give a 404 on Vercel.
- `package.json`: added the `deploy:backend` script. `.gitignore`: ignores `functions/lib`. `eslint.config.js`: ignores `functions/`.

## Setup: do these in order

> **Don't push to GitHub until step 6 is done.** Otherwise the live site
> will show "Access not available" to everyone, because the enrollments
> list will still be empty.

### 1. Firebase console (one time)
1. Upgrade `hms-gannwheel` to the **Blaze** plan. Cloud Functions require it; at this usage it should stay within the free monthly quota. Set a small budget alert (e.g. ₹100).
2. **Build → Firestore Database → Create database** → Production mode → location `asia-south1`.

### 2. Install and log in
```powershell
npm install
npm install -g firebase-tools
firebase login
firebase use        # should show hms-gannwheel
```

### 3. Set the webhook secret
```powershell
[guid]::NewGuid().ToString("N")     # copy the output, keep it private
firebase functions:secrets:set ENROLLMENT_WEBHOOK_SECRET
```

### 4. Set the plans
Edit `functions/src/plans.ts`: the days per plan, and `DEFAULT_PLAN`.

### 5. Deploy the backend
```powershell
npm run deploy:backend
```
Copy the **Function URL** it prints (e.g.
`https://asia-south1-hms-gannwheel.cloudfunctions.net/enrollmentWebhook`).
If the very first deploy fails with a permissions error, wait 2–3 minutes and rerun.

### 6. Import the existing students
Check the emails and plans in `scripts/migrate-existing-students.ps1`, then:
```powershell
$env:ENROLL_URL = "FUNCTION_URL"
$env:ENROLL_KEY = "SECRET"
powershell -ExecutionPolicy Bypass -File .\scripts\migrate-existing-students.ps1
```
Confirm the `enrollments` collection in Firestore shows them.

### 7. Test locally
```powershell
npm run build
npm run dev
```
An enrolled email should reach the dashboard; any other email should see "Access not available".

### 8. Push (Vercel redeploys automatically)
```powershell
git add .
git commit -m "Automatic access from Graphy enrollments"
git push
```

### 9. Connect Graphy
**Graphy → Dashboard → Integrations → Webhooks → New Webhook**
- URL: `FUNCTION_URL?key=SECRET`
- Events: **only New Enrollment** (not Init Transaction, which fires before payment)

### 10. Test a real enrollment
Enroll a spare email, then run `firebase functions:log` and look for
"Access granted". Copy the Graphy `productId` from the log into
`COURSE_TO_PLAN` in `plans.ts` (one entry per product/plan), then run
`npm run deploy:backend` again.

## Day-to-day

- New Graphy enrollments get access automatically. Access ends when the plan's days run out, and renewing early adds time on top.
- Graphy has no refund event, so revoke access by hand:
  ```powershell
  .\scripts\student-access.ps1 -Email "student@gmail.com" -Revoke
  .\scripts\student-access.ps1 -Email "friend@gmail.com" -Plan lifetime   # free access
  ```
- Function logs: `firebase functions:log`.
