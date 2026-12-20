# ReliefCheck – AI-Powered Disaster News Verification (DIS01)

Submit a report → duplicate check → credibility score with uncertainty labels → live dashboard with community confirm/dispute.
Stack: plain HTML/CSS/JS (ES modules) + Firebase Auth + Cloud Firestore. No build step.

## 1. Firebase setup (about 5 minutes)
1. Go to https://console.firebase.google.com → **Add project**.
2. **Build → Authentication → Get started**. Enable **Email/Password** and **Google**.
3. **Build → Firestore Database → Create database** (production mode, pick a nearby region such as `asia-south1`).
4. **Firestore → Rules**: paste the contents of `firestore.rules` → **Publish**.
5. **Project settings → Your apps → Web (</>)**: register an app and copy the config into `firebase-config.js`.
6. **Authentication → Settings → Authorized domains**: `localhost` is there by default; add your hosting domain later.

## 2. Run locally
ES modules need http, not file://
```
cd reliefcheck
python3 -m http.server 5500      # or: npx serve .
```
Open http://localhost:5500

## 3. Deploy (optional)
```
npm i -g firebase-tools
firebase login
firebase init        # choose existing project; keep firebase.json as is
firebase deploy
```

## How the analysis works (`analysis.js`)
- **Credibility score (5–97):** starts at 50, then adds or subtracts for source quality, concrete details (figures, time, place), attribution to officials, viral wording, all caps and excessive punctuation.
- **Labels:** Likely reliable (72+), Unconfirmed (45–71), Likely misleading (below 45). Each result shows its confidence level and every signal behind the score.
- **Duplicates:** word-overlap (Jaccard) similarity against existing reports; 50% or more is linked to the original.
- This is a transparent heuristic, not a trained model. It estimates; it does not prove anything.

## Upgrading to a real AI model
Add a Cloud Function (callable) that sends the report to Gemini or Claude and returns `{score, label, signals}`. Call it from `app.js` in place of `analyze()` and keep the heuristic as a fallback. Keep API keys in the function, never in the browser.

## Security notes
- Rules require sign-in, validate size and author, and let a user change only their own vote.
- The Firebase web config is not a secret; the rules protect your data.
- Scores are computed client-side, so a determined user could tamper with them. For production, move scoring into a Cloud Function and have the rules reject client-written scores.
