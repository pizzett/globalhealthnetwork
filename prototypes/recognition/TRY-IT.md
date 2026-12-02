# Try the recognition claim with your iPhone

About 15 minutes the first time. You need your Windows PC (with Node, which
you already have for the app) and your iPhone, on any network.

The phone has to reach the prototype over HTTPS, so the PC runs the prototype
and a free Cloudflare "quick tunnel" gives it a temporary public https address.
Nothing is deployed and nothing needs a Cloudflare login.

## 1. One-off setup

Open PowerShell and install the tunnel tool:

```
winget install --id Cloudflare.cloudflared
```

Close and reopen PowerShell afterwards so it can find `cloudflared`.

Get the prototype: either check out the branch in your copy of the repository
(`git fetch` then `git checkout claude/project-thread-2fsf7q`, or `main` once
the pull request is merged), or unzip `recognition-prototype.zip` from the
project files. Either way you want the `prototypes\recognition` folder.

## 2. Start it (each time)

PowerShell window 1:

```
cd <path to>\prototypes\recognition
npm start
```

Leave it running. It prints an **admin token**; note it for the claim log.

PowerShell window 2:

```
cloudflared tunnel --url http://localhost:8787
```

After a few seconds it prints an address like
`https://some-random-words.trycloudflare.com`. That is your address for this
session. It changes every time you restart the tunnel.

## 3. Get a completion on your iPhone

1. On the PC, open your tunnel address in a browser. The page shows a QR code.
2. Scan it with the iPhone **Camera** app. It opens the **EachOne holder** in
   Safari. (Stay in Safari. Don't use "Add to Home Screen": a Home Screen icon
   has separate storage, so your key and completions wouldn't be there when the
   camera opens a link.)
3. Under **Complete a test course**, leave the name as **Jane Citizen**, course
   **Clean hands, version 2.1**, completed **Today**, and tap
   **Complete and get my credential**.

Your phone now holds a key that can't be copied out, and a completion signed
by the test issuer and bound to that key.

## 4. Make the claim

1. On the PC, click **On your computer: mock LMS**. This is "Northside
   Hospital", an employer whose LMS has a Hand hygiene program with Course A
   and Course B.
2. Leave the learner as **Citizen, Jane** and click **Launch Course B**. A QR
   code appears.
3. Scan that QR code with the iPhone Camera. The holder shows Northside's
   request and your Clean hands completion. Tap **Share and sign**.
4. Within two seconds the PC shows "Your completion was recognised", and the
   program badge on the left changes to **passed**. The SCORM calls box shows
   Course B setting `cmi.core.lesson_status = passed`.

Can't scan? Course B also shows a six-character code. In the holder, use
**Type a code**.

## 5. Try to break it

Click **Launch Course B** again for a fresh QR code before each one. Once the
phone holds several completions, pick the one you're testing on the phone's
claim screen.

| Try | How | You should see |
| --- | --- | --- |
| A friend's phone | Holder: open **Tester options**, pick "Sign with a different phone's key" | "belongs to a different phone" |
| Altered credential | **Tester options**: "Send a credential with the name changed" | "wasn't issued by EachOne, or it has been changed" |
| Course not approved | Mock LMS: Requirement **Manual handling**, then claim with your Clean hands completion | "doesn't accept this course" |
| Replay | After a successful claim, scan the **same** QR code again (or tap back in Safari and retry) | "already been used" |
| Wrong person | Mock LMS: change the name to **Mate, Bob** | "doesn't match the name your LMS holds" |
| Name variants that should pass | Name **Citizen, J** or **JANE CITIZEN** | recognised |
| Old version | Holder: complete **Clean hands, version 1.0**, then claim and pick it | "needs a newer version" |
| Organisation's 12-month rule | Holder: complete Clean hands 2.1 "18 months ago" | "older than your organisation's rule allows" |
| Expired | Holder: "30 months ago (expired)" | "Your completion has expired" |
| QR code expires | Wait three minutes without scanning | Course B replaces the code by itself |
| Lost phone | Holder: **Reset (as if the phone was lost)**, then claim | No completions on this phone: retake the course (REC-19) |
| Revoked | Open `/admin/` on the PC, enter the admin token, copy a credential ID from the log, revoke it, then claim with it | "withdrawn by EachOne" |

In every failure the LMS badge stays at **incomplete**, never **passed**.

## 6. See the claim log

Open `<tunnel address>/admin/` on the PC and enter the admin token. Every
claim is there with the LMS name and ID, the course and version, the result
and the reason, plus the approved-list entries with who approved them.

## 7. Optional: a real LMS (SCORM Cloud)

SCORM Cloud has a free trial account at https://cloud.scorm.com. With the
server and tunnel running:

```
cd <path to>\prototypes\recognition
npm run package -- --server https://some-random-words.trycloudflare.com
```

Upload `dist\course-b-northside-test-hand-hygiene.zip` to SCORM Cloud as a new
course and launch it. SCORM Cloud passes your account name as the learner
name, so complete a test course in the holder **with that same name** first.
After a successful claim, SCORM Cloud's registration report shows the course
as passed.

The package has the tunnel address built in, so rebuild and re-upload it if
you restart the tunnel. Don't delete the `.keys` folder between building the
package and running it: the package checks results with the key made there.

## Stopping

Press Ctrl+C in both PowerShell windows. Completions stay in Safari on the
phone; claim sessions are forgotten when the server stops.
