# Hosting School ERP (free: school PC / server + Cloudflare Tunnel)

```
Teachers / parents / students (internet, phones)
        │  https://erp.yourschool.in
        ▼
  Cloudflare (free)  ── encrypted tunnel ──►  School PC / server
                                              ├─ School ERP  (Windows service, http://localhost:5080)
                                              └─ SQL Server Express (free)  SchoolErp_Central, SchoolErp_SCH00001 …
```

Everything here is free except an optional domain name (~₹800/year). No router or port-forwarding changes are needed,
and nothing on the server is opened to the internet directly.

---

## 1. What you need

| Item | Notes |
|---|---|
| **A Windows PC or server** that stays on during school hours | Windows 10/11 or Windows Server, 64-bit. **8 GB RAM or more** (6 GB is too little: SQL Server runs out of memory). SSD recommended. A UPS avoids database damage on power cuts. |
| **SQL Server 2022 Express** (free) | Download "SQL Server 2022 Express" from Microsoft → *Basic* install. Instance name `SQLEXPRESS`. Also install **sqlcmd** (included with SQL Server tools, or "sqlcmd" from Microsoft). |
| **.NET 10 Hosting Bundle** (free) | From https://dotnet.microsoft.com/download/dotnet/10.0 → *ASP.NET Core Runtime 10 – Hosting Bundle*. |
| **Cloudflare account** (free) | Only for internet access (step 5). |

Node.js and Visual Studio are **not** needed on the server.

---

## 2. Build the package (on the development PC)

```powershell
powershell -ExecutionPolicy Bypass -File "D:\ERP School\deploy\Publish.ps1"
```

This builds the screens and the API and writes `D:\ERP School\deploy\out\SchoolERP-<date>.zip` (application,
install script, backup script, this guide). Copy the zip to the server (USB / network) and **extract** it.

---

## 3. Install on the server

Open **PowerShell as Administrator** in the extracted folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\Install-Server.ps1
```

Useful options:

| Option | Meaning |
|---|---|
| `-SqlServer ".\SQLEXPRESS"` | SQL Server instance (default `.\SQLEXPRESS`) |
| `-Port 5080` | Local port (default 5080) |
| `-AllowLan` | Also open it to other PCs in the school network: `http://<server-ip>:5080` |
| `-SqlMaxMemoryMB 2048` | Cap SQL Server's memory (recommended: about a quarter of the RAM) |
| `-BackupTime "21:00"` / `-NoBackupTask` | Nightly backup time, or no backup task |

The script installs everything as described at its top: application in `C:\SchoolERP\app`, data (photos, backups) in
`C:\SchoolERP\data`, the Windows service **School ERP** (starts with Windows, restarts itself), SQL access for the
service, and a nightly backup. On the **first** install it creates `C:\SchoolERP\app\appsettings.Production.json` with a
new random sign-in key. **Keep a copy of that file in a safe place** (without it, everyone has to sign in again).

Check: open **http://localhost:5080** on the server.

---

## 4. First start: your school's data

**A. Start fresh** – open http://localhost:5080 → *Register your school*. Note the School Code.

**B. Move the data from the development PC** (keeps everything entered so far):

1. On the development PC (SQL2022), back up both databases:
   ```powershell
   sqlcmd -S "DESKTOP-BOS5QL8\SQL2022" -E -Q "BACKUP DATABASE SchoolErp_Central TO DISK='D:\ERP-Move\SchoolErp_Central.bak' WITH INIT"
   sqlcmd -S "DESKTOP-BOS5QL8\SQL2022" -E -Q "BACKUP DATABASE SchoolErp_SCH00001 TO DISK='D:\ERP-Move\SchoolErp_SCH00001.bak' WITH INIT"
   ```
   (create `D:\ERP-Move` first and give SQL Server write access, or use its default Backup folder). Also copy
   `D:\ERP School\uploads\` (photos).
2. On the server, **stop** the service (`Stop-Service SchoolERP`), copy the `.bak` files to `C:\SchoolERP\data\backups`
   and restore (the `MOVE` paths put the files in SQL Express's data folder; check it with `RESTORE FILELISTONLY`):
   ```powershell
   $d = "C:\Program Files\Microsoft SQL Server\MSSQL16.SQLEXPRESS\MSSQL\DATA"
   sqlcmd -S .\SQLEXPRESS -E -Q "RESTORE DATABASE SchoolErp_Central FROM DISK='C:\SchoolERP\data\backups\SchoolErp_Central.bak' WITH REPLACE, MOVE 'SchoolErp_Central' TO '$d\SchoolErp_Central.mdf', MOVE 'SchoolErp_Central_log' TO '$d\SchoolErp_Central_log.ldf'"
   sqlcmd -S .\SQLEXPRESS -E -Q "RESTORE DATABASE SchoolErp_SCH00001 FROM DISK='C:\SchoolERP\data\backups\SchoolErp_SCH00001.bak' WITH REPLACE, MOVE 'SchoolErp_SCH00001' TO '$d\SchoolErp_SCH00001.mdf', MOVE 'SchoolErp_SCH00001_log' TO '$d\SchoolErp_SCH00001_log.ldf'"
   ```
3. Copy the photos into `C:\SchoolERP\data\uploads\` (the `SCH00001` folder goes directly inside).
4. Run `Install-Server.ps1` again: it gives the service access to the restored databases and starts it.

**Then lock it down:** in `C:\SchoolERP\app\appsettings.Production.json` set `"AllowRegistration": false` and restart:
```powershell
Restart-Service SchoolERP
```

---

## 5. Internet access with Cloudflare Tunnel

**Quick test (temporary address, no account):**
```powershell
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:5080
```
It prints an address like `https://random-words.trycloudflare.com`, valid while that window is open. Good for a demo,
not for daily use.

**Permanent address (free Cloudflare account + your domain):**
1. Add your domain (e.g. `yourschool.in`) to Cloudflare (free plan) and change the domain's nameservers to the two
   Cloudflare gives you (at the company where you bought the domain).
2. Cloudflare dashboard → **Zero Trust** → **Networks → Tunnels** → **Create a tunnel** → *Cloudflared* → name
   `school-erp` → choose **Windows**. Copy the command shown (`cloudflared.exe service install <long token>`) and run it
   in an **Administrator** PowerShell on the server. The tunnel now runs as a Windows service.
3. In the tunnel → **Public Hostname** → add: subdomain `erp`, domain `yourschool.in`, service **HTTP**,
   URL `localhost:5080`. Save.
4. Open **https://erp.yourschool.in** from any phone. Cloudflare provides the HTTPS certificate.

School ERP reads the visitor's real IP from the tunnel (for the login limit and login log); nothing else is needed.

**Only inside the school (no internet):** install with `-AllowLan` and use `http://<server-ip>:5080` from other PCs.

---

## 6. Updating to a new version

1. Development PC: run `Publish.ps1` again → new zip.
2. Server: extract it and run `Install-Server.ps1` again (as Administrator).

The settings file, the databases and the photos are kept. New tables / procedures are applied automatically when the
service starts (it reads the `Database\` scripts in the package). Take a backup first (step 7) to be safe.

---

## 7. Backups

* Every night at 21:00: `C:\SchoolERP\data\backups\<date_time>\` – one `.bak` per database plus `uploads.zip`
  (photos). 14 days are kept. The log is `backup.log` in the same folder.
* **Keep a copy away from the server** (fire, theft, disk failure): add `-CopyTo "E:\ERP-Backups"` (USB disk) or a
  OneDrive / Google Drive folder to the scheduled task, or copy the folder weekly.
* Run a backup now: `powershell -ExecutionPolicy Bypass -File C:\SchoolERP\app\Backup-SchoolErp.ps1`
* Restore: stop the service, `RESTORE DATABASE <name> FROM DISK='...\<name>.bak' WITH REPLACE`, unzip `uploads.zip`
  into `C:\SchoolERP\data\uploads`, start the service.

---

## 8. Security checklist before going live

- [ ] `appsettings.Production.json` has the random `Jwt:Key` written by the installer (the API refuses to start with the
      development key) – and a copy is stored safely.
- [ ] `"AllowRegistration": false` after your school is registered.
- [ ] Decide on student sign-in with **roll number + date of birth** (`"AllowStudentDobLogin"`): convenient for parents,
      but anyone who knows both can sign in. Set it to `false` to allow only username + password.
- [ ] Change the demo passwords (`admin / Admin@123`, `kavitha`, `suresh`) or start fresh without the demo data.
- [ ] Windows updates on, a Windows password on the server, only staff have access to it.
- [ ] Backups copied off the server regularly.

---

## 9. Troubleshooting

| Problem | What to do |
|---|---|
| Service does not start | *Event Viewer → Windows Logs → Application* (source **SchoolERP**). Or run it by hand to see the message: `cd C:\SchoolERP\app; $env:ASPNETCORE_ENVIRONMENT='Production'; .\SchoolErp.Api.exe` |
| "Jwt:Key is missing or is the development sample" | `appsettings.Production.json` is missing or has the sample key: delete it and run `Install-Server.ps1` again. |
| "Login failed for user NT SERVICE\SchoolERP" | Run `Install-Server.ps1` again (it creates the SQL login and database access). |
| Port 5080 already used | Install with `-Port 5090` (and change the tunnel's URL to match). |
| Slow / "insufficient system memory" | Not enough RAM: close other programs, use `-SqlMaxMemoryMB`, add RAM (8 GB+). |
| Works on the server, not from the internet | Check the tunnel is *Healthy* in the Cloudflare dashboard and its URL is `localhost:5080`. |
| A new version shows old screens | Press Ctrl + F5 once (the screens are cached; `index.html` is always re-checked). |

---

## Other ways to host

* **Windows VPS** (rented cloud server, paid monthly): same steps as above on the VPS; always online, no school PC
  needed. Point the Cloudflare tunnel (or the VPS's own HTTPS) at it.
* **Azure App Service + Azure SQL**: possible, but every school registered creates a new database, which falls outside
  the free tier, and the free web tier sleeps and is CPU-limited.
* Free shared ASP.NET hosts (one small database, no `CREATE DATABASE`) cannot run School ERP.

## AMC (Annual Maintenance Contract)

The application refuses every request of a school whose AMC has expired (and of a school with no AMC at all), so
**issue the licence before or right after installing / updating a school server**. Everything is checked on the
server; school users cannot see or change it.

**Vendor key (once).** The key pair already exists: the private key is `D:\ERP School\vendor-only\amc-private.pem`,
its public key is built into the API (`Services/Amc.cs`). Move the private key to the vendor's own machine (keep a
backup on an encrypted drive) and never copy it to a school server. Only if the key is lost or leaked:
`SchoolErp.Api.exe amc keygen --out new-private.pem`, paste the printed public key into `AmcLicence.PublicKeyPem`,
rebuild, deploy to every server and re-issue every school's licence.

**Issue / renew** (on the vendor machine; `ConnectionStrings:CentralDb` in that copy's appsettings must reach the
school's central database; for an on-premises school run it on their server with the key on a USB drive):

    SchoolErp.Api.exe amc issue --school SCH00001 --purchase 2026-11-20 --expiry 2027-11-20 --key amc-private.pem --invoice INV-2026-001 --amount 15000
    SchoolErp.Api.exe amc issue --school SCH00001 --purchase 2026-11-20 --start 2027-11-21 --expiry 2028-11-20 --key amc-private.pem --invoice INV-2027-014 --amount 15000

`issue` means the payment is cleared: it signs the licence and makes it the current AMC (the old one stays as
history). Running servers apply it within 10 minutes, an expired school within a minute (or restart the service).

    SchoolErp.Api.exe amc pending --school SCH00001 --purchase 2026-11-20 --start 2027-11-21 --expiry 2028-11-20   (payment not cleared: recorded only)
    SchoolErp.Api.exe amc status  --school SCH00001                                                              (history; * = current)

What users see: from 30 days before expiry a renewal reminder, from 7 days a warning, after the expiry date a lock
page ("Your AMC has expired … Please contact the administrator to renew your AMC.") and no access until renewal.

### Centralized AMC console (vendor server only)

The console manages every school's AMC on one screen. Run it on the **vendor's own server** (the cloud server that
hosts the central database, or a separate machine that can reach it) — never on a school's on-premises server.

1. Build with the console: `cd frontend; npm run build:console` (school servers keep using `npm run build` /
   `Publish.ps1`, which leave the console out).
2. In that server's `appsettings.Production.json`:

        "Vendor": {
          "ConsoleEnabled": true,
          "AmcPrivateKeyPath": "C:\\SchoolERP-Vendor\\amc-private.pem",
          "AllowedIps": [ "203.0.113.10" ]
        }

   `AllowedIps` is optional (your office's public IP; behind Cloudflare the real client IP is used). Keep the key
   file readable only by the service account.
3. Add a Super Admin: `SchoolErp.Api.exe amc admin-add --user superadmin --name "Vendor Admin" --password <strong password>`.
4. Open `https://<console server>/amc-console` and sign in.

On-premises schools: their server reads its AMC from its own central database. Either keep their central database
reachable from the console server (`ConnectionStrings:CentralDb`), or issue / renew their licence there with the
command line (`amc issue …`) after the payment is confirmed in the console.


---

## API gateway: request monitor and IP control (optional)

```
internet -> Cloudflare -> tunnel -> Gateway (http://localhost:5080) -> School ERP (http://localhost:5090, this PC only)
                                        |-> SchoolErp_Monitor (requests, totals, IP rules)
```

Install after `Install-Server.ps1` (Administrator PowerShell, extracted package folder):

```powershell
powershell -ExecutionPolicy Bypass -File .\Install-Gateway.ps1
```

* The gateway takes over the public port, so the tunnel and the address stay the same.
* School ERP then refuses every request that does not come through the gateway.
* IP control starts in **Test**: nobody is refused. Enforce only after the office address is approved (a static IP is best).
* **Update:** run `Install-Server.ps1`, then `Install-Gateway.ps1`. **Remove:** `Install-Gateway.ps1 -Remove`.
* **Locked out?** On the server, as Administrator:
  `New-Item C:\ProgramData\SchoolERP\ip-unlock.flag` opens the admin areas and console at once (blocked addresses stay blocked).
  Sign in, set the mode to Test, then delete the file.
* If the gateway stops, the application is not reachable: Windows restarts the service by itself.
* Plan 16 GB RAM for a live server (SQL Server + School ERP + gateway).
