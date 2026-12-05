# Free hosting on Cloudflare

**Cost: 0.** Your store gets a free address like **`ghazlabayas.ghazl.workers.dev`**.
Later you can buy **ghazlabayas.com** from Cloudflare (about 10 USD a year) and connect it in 2 clicks. Nothing moves and nothing is lost.

How it works:
- The website files are served by Cloudflare all over the world.
- The orders, accounts and photos are kept in a database that Cloudflare stores for you.
- There's no server to look after. It never sleeps and comes back on by itself.

There are 5 parts, about 30 minutes in total. A computer is easier than a phone for parts 4 and 5.

---

## Part 1: Gmail app password (so the store can send login codes), 5 minutes
1. Sign in to the Gmail the store will send emails from. It can be your own.
2. **myaccount.google.com** → **Security** → turn on **2-Step Verification**.
3. Open **myaccount.google.com/apppasswords**, type `Ghazl store`, and press **Create**.
4. Copy the 16 letters. **Don't send them to anyone.** You'll paste them into Cloudflare in part 5.

## Part 2: GitHub (where the store's code lives), 5 minutes
1. Make a free account at **github.com**.
2. Press **+** then **New repository**.
   - Name: `ghazl-store`
   - **Private** is fine.
   - Press **Create repository**.
3. Tell Claude your GitHub username and Claude uploads the code.
   (Or upload it yourself: unzip `ghazl-store.zip`, then on the repository page use **Add file → Upload files** and drag in everything inside the folder, except `node_modules` if it's there.)

## Part 3: Cloudflare account, 3 minutes
1. Go to **dash.cloudflare.com/sign-up**. It's free and no card is needed.
2. Confirm your email.

## Part 4: Put the store on Cloudflare, 5 minutes
1. In Cloudflare: **Workers & Pages** → **Create** → **Import a repository** (under "Workers").
2. **Connect GitHub**, allow access to `ghazl-store`, then choose it.
3. Leave the settings as they are:
   - Project name: `ghazlabayas`
   - Deploy command: `npx wrangler deploy`
4. Press **Deploy** and wait 1–2 minutes.
   If Cloudflare asks you to choose your **workers.dev subdomain**, type something short like `ghazl`. It becomes part of your address.

## Part 5: Your private settings, 3 minutes
In Cloudflare: **Workers & Pages** → **ghazlabayas** → **Settings** → **Variables and Secrets** → **Add**:

| Type | Name | Value |
|---|---|---|
| Text | `ADMIN_EMAILS` | your Gmail. Only this account can open the admin panel |
| Text | `SMTP_USER` | the Gmail from part 1 |
| **Secret** | `SMTP_PASS` | the 16-letter app password from part 1 |

Press **Deploy** (or **Save and deploy**).

## 🎉 Open your store
- The address is on the Worker's page, something like **`https://ghazlabayas.ghazl.workers.dev`**.
- Go to **/admin** at the end of that address → **Log in** → **Create account** with the Gmail you put in `ADMIN_EMAILS`. The 6-digit code arrives in your Gmail (check Spam too).
- In the admin panel:
  - **Settings → Payments:** upload your QR, type your IBAN, and turn off **Test mode**.
  - Add your real products and photos, and hide the sample products.
  - Place one small real order from your phone, start to finish.

---

## Good to know
- **Updates:** when new code goes on your GitHub, Cloudflare updates the store by itself within a couple of minutes. Your orders and products stay.
- **Your own domain later:** Cloudflare → **Domain Registration** → buy `ghazlabayas.com`. Then Worker → **Settings → Domains & Routes → Add → Custom domain** → `ghazlabayas.com`.
- **Free-plan limits:** about 100,000 visits a day, and a few GB of storage for orders and photos. That's plenty for a store this size. Check Cloudflare's pricing page for the current numbers.
- **If something goes wrong:** Worker → **Logs** shows errors. Send Claude a screenshot.
