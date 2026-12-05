# Free hosting: ghazlabayas.duckdns.org

**Cost: 0.** Oracle Cloud gives a small server free forever ("Always Free"), and DuckDNS gives a free address.
Later, when you buy **ghazlabayas.com**, you point it to the same server. Nothing is moved and no orders are lost.

There are 5 parts and they take about 1 hour in total. A computer is easier than a phone for part 5.

---

## Part 1: The free address (DuckDNS), 3 minutes
1. Go to **duckdns.org** and sign in (with Google, for example).
2. In the **sub domain** box type `ghazlabayas` and press **add domain**.
   If it says it's taken, try `ghazl-abayas` or `ghazlabaya`.
3. At the top of the page there's a **token** (a long code). Keep this page open. You'll need the token in part 5.

## Part 2: Gmail app password (so the store can send codes), 5 minutes
1. Sign in to the Gmail the store will send emails from. It can be your own Gmail.
2. Go to **myaccount.google.com** → **Security** → turn on **2-Step Verification**.
3. Go to **myaccount.google.com/apppasswords**, type the name `Ghazl store`, and press **Create**.
4. Google shows a **16-letter password**. Copy it. You'll need it in part 5.

## Part 3: GitHub (where the store's code lives), 5 minutes
1. Make a free account at **github.com**.
2. Press **+** then **New repository**:
   - Name: `ghazl-store`
   - Choose **Public**. The code has no passwords or keys in it, and those stay on the server only.
   - Don't tick "Add a README".
   - Press **Create repository**.
3. Tell Claude your GitHub username. Claude uploads the code for you.

## Part 4: Oracle Cloud account, 10–15 minutes
1. Go to **oracle.com/cloud/free** and press **Start for free**.
2. Fill in your details.
   - **Home Region:** choose one close to Bahrain, like **Saudi Arabia West (Jeddah)**, **UAE East (Dubai)** or **UAE Central (Abu Dhabi)**. ⚠️ You can't change this later.
   - They ask for a card **only to verify you**. The free tier doesn't charge it, and you'll see a small hold that comes back.
3. If it says "out of capacity" or refuses the card, try again later or use a different card. This happens sometimes.

## Part 5: Create the server, 15 minutes + 10 minutes waiting
1. Before you start, open the file **`deploy/oracle-setup.sh`** and fill in the **6 lines at the top**:
   - `DUCKDNS_NAME`: the name from part 1, e.g. `ghazlabayas`
   - `DUCKDNS_TOKEN`: the token from part 1
   - `ADMIN_EMAIL`: your Gmail. Only this email can open the admin panel.
   - `REPO_URL`: `https://github.com/YOUR-GITHUB-NAME/ghazl-store.git`
   - `GMAIL`: the Gmail from part 2
   - `GMAIL_APP_PASSWORD`: the 16-letter password from part 2
2. In Oracle: menu ☰ → **Compute** → **Instances** → **Create instance**.
   - **Name:** `ghazl`
   - **Image and shape**, press **Edit**:
     - Image: **Canonical Ubuntu** (22.04 or 24.04)
     - Shape: anything marked **"Always Free-eligible"**. Use **VM.Standard.E2.1.Micro**, or **VM.Standard.A1.Flex** if it's available (it's faster).
   - **Networking:** leave the defaults. Make sure **"Assign a public IPv4 address"** is **Yes**.
   - **SSH keys:** press **Save private key** and keep the file somewhere safe. You won't need it normally.
   - Open **Show advanced options** → **Management** → choose **Paste cloud-init script**, and paste the **whole** `oracle-setup.sh` file (with your 6 lines filled in).
   - Press **Create**.
3. **Open the web ports.** Oracle blocks them until you allow them:
   - On the instance page, click the **Subnet** link, then **Security Lists** → **Default Security List** → **Add Ingress Rules**.
   - Source CIDR: `0.0.0.0/0`, IP Protocol: **TCP**, Destination Port Range: `80,443`
   - Press **Add Ingress Rules**.
4. Wait about **10 minutes**. The server installs everything by itself.
5. Open **https://ghazlabayas.duckdns.org**. 🎉

## After it opens
1. Go to **https://ghazlabayas.duckdns.org/admin** → **Log in** → **Create account** with the same Gmail you put in `ADMIN_EMAIL`.
2. Type the 6-digit code that arrives in your Gmail. Check Spam too.
3. In the admin panel:
   - **Settings → Login codes:** it should already say email is working ✓. Send yourself a test.
   - **Settings → Payments:** upload your QR, type your IBAN, and turn off **Test mode**.
   - Add your real products and photos, and hide the sample products.
4. Place one small real order yourself from your phone, start to finish.

## What the server does by itself
- **HTTPS (the 🔒 padlock):** added and renewed automatically.
- **Backup every night at 3am:** orders, customers and photos, last 14 days, saved on the server.
- **Updates:** when Claude pushes new code to your GitHub, the store updates itself within 10 minutes.
- **Restarts:** if the store or the server restarts, it comes back on by itself.

## When you buy ghazlabayas.com later
Tell Claude. It's a few steps: point the domain to the server's IP, and change the address in the server settings.

## If something doesn't open
- **Wait the full 10 minutes** first.
- **Check the ports** from part 5, step 3.
- **Check the address:** on duckdns.org, the IP next to your name should match the **Public IP** on the Oracle instance page.
- Still stuck? Send Claude a screenshot.
