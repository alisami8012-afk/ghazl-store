# Going live on ghazlabayas.com

> **Want it free?** See [CLOUDFLARE.md](CLOUDFLARE.md) — free hosting on Cloudflare (recommended), or [deploy/ORACLE.md](deploy/ORACLE.md) for a free Oracle Cloud server.

Plan: the code goes on **GitHub** → **Render.com** runs it (with a disk for orders and photos) → the domain **ghazlabayas.com** points to Render.
You'll need about one hour. Costs: the domain (~10–15 USD a year), Render Starter (~7 USD a month + ~0.50 USD for the 2 GB disk).

## 1. Buy the domain
1. Go to a registrar (Namecheap, Cloudflare Registrar, GoDaddy…). Search **ghazlabayas.com**.
2. If it's free, buy it. If it's taken, pick another (e.g. ghazl-abayas.com or ghazlabayas.bh), and change `ghazlabayas.com` in `render.yaml` to match.

## 2. Put the code on GitHub
1. Create a free account at github.com → **New repository** → name it `ghazl-store` → **Private** → Create.
2. Upload every file from the project folder (**not** `node_modules`, `data`, `uploads` or `.env`) using **Add file → Upload files**.
   *(Or attach the empty repo to this Claude session and Claude can push the code for you.)*

## 3. Create the site on Render
1. Create an account at render.com (sign in with GitHub).
2. **New → Blueprint** → choose the `ghazl-store` repo. Render reads `render.yaml`.
3. It asks for the secret values. You can leave them empty now and fill them in later (Service → **Environment**):

| Setting | What to put |
|---|---|
| `ADMIN_EMAILS` | your own Gmail — the only account that can open `/admin` |
| `SMTP_USER` | the store Gmail address |
| `SMTP_PASS` | a Gmail **app password** (Google account → 2-Step Verification ON → myaccount.google.com/apppasswords) |
| `TAP_SECRET_KEY`, `TAP_PUBLIC_KEY`, `TAP_MERCHANT_ID` | from your Tap account — leave empty until Tap approves you |

4. Click **Apply**. After a few minutes you get a link like `ghazl-abayas.onrender.com` — the store already works there.

> **Email first!** Set `SMTP_USER` and `SMTP_PASS` before you share the site. Without email, customers can't get their sign-up and login codes.

## 4. Connect the domain
1. Render → your service → **Settings → Custom Domains**. `ghazlabayas.com` and `www.ghazlabayas.com` are already listed. Render shows the DNS records to add.
2. At your domain registrar → **DNS**:
   - `A` record, host `@`, value = the IP Render shows (currently `216.24.57.1`)
   - `CNAME` record, host `www`, value = `ghazl-abayas.onrender.com`
3. Wait 10 min – a few hours. Render turns on HTTPS (the lock icon) by itself. `www.` redirects to `ghazlabayas.com`.

## 5. First login as the owner
1. Open **https://ghazlabayas.com/admin** → **Log in** → **Create account** with the email you put in `ADMIN_EMAILS`.
2. Enter the 6-digit code from your Gmail. (If email isn't set up yet: Render → **Logs**, the code is printed there.)
3. You're in the admin panel. Only that email can open it. To add another admin, set `ADMIN_EMAILS` to `email1,email2`.

## 6. Before you announce it
In the admin panel → **Home**, the "Store setup" list must be all ✓:
- **Payments:** either connect Tap, **or** go to Settings → Payments and turn **Test mode off** (then customers see BenefitPay QR and transfer only).
- **Email** connected (Settings → Login codes → send a test email).
- Your **real products and photos** added, and the sample products hidden or deleted.
- Place one real small order yourself, from your phone, start to finish.

## 7. When Tap approves you
Put the three Tap keys in Render → Environment (or Admin → Settings → Payments → Tap keys). In the Tap dashboard, register the domain `ghazlabayas.com` and set the webhook to `https://ghazlabayas.com/pay/webhook`.

## Backups
Render → the disk → **Snapshots** are taken daily. You can also download `/var/data/data/store.db` from Render's **Shell** now and then.
