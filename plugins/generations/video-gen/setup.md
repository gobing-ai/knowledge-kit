# MiniMax H3 Colab + Google Drive Setup Runbook

Step-by-step operator setup for running `comfyui-minimax-h3` on Google Colab with verified Google Drive weight caching (`drive.file` scope).

---

## 1. Authenticate Colab CLI (`colab`)

1. Unlock the macOS login keychain so `colab` can store its OAuth refresh token (avoids Keychain error `-25308` / `errSecInteractionNotAllowed` in SSH/tmux shells):

   ```bash
   security unlock-keychain ~/Library/Keychains/login.keychain-db
   colab usage
   ```

   Approve the browser OAuth prompt and paste the authorization code.

2. Verify non-interactive auth and compute-unit balance (need ≥ 7 CCU for a cold + warm A100 pair):

   ```bash
   colab usage </dev/null
   ```

---

## 2. Create the Drive Cache Folder & OAuth Client

1. **Drive folder:** Create an empty folder in Google Drive for the H3 cache. Copy its **Folder ID** (the last path segment of `https://drive.google.com/drive/folders/<FOLDER_ID>`).
2. **Google Cloud project:**
   - Enable the **Google Drive API**.
   - Configure the **OAuth consent screen** (if publishing status is **Testing**, add your Google account email under **Test users**, otherwise Google returns `403 access_denied`).
   - Create an **OAuth client ID** of type **Desktop app** and download `client_secret_*.json`.

---

## 3. Mint `~/.config/kk/drive-token.json`

The Drive access token lasts ~1 hour and `drive_client.py` does not refresh it automatically, so mint a fresh token right before `populate` or a live run.

### Option A — Loopback PKCE helper (recommended; avoids `gcloud` `:8085` IPv4/IPv6 conflicts)

Save and run a stdlib Python helper that binds `127.0.0.1` on an ephemeral port, opens the OAuth URL (`drive.file` scope), and writes `~/.config/kk/drive-token.json` with mode `0600`:

```python
python3 - << 'EOF'
import base64, hashlib, http.server, json, os, pathlib, secrets, sys, urllib.parse, urllib.request, webbrowser

CLIENT_SECRET_PATH = pathlib.Path(os.environ["CLIENT_SECRET_JSON"]).expanduser()
TOKEN_OUT = pathlib.Path.home() / ".config/kk/drive-token.json"
SCOPE = "https://www.googleapis.com/auth/drive.file"

cfg = json.loads(CLIENT_SECRET_PATH.read_text(encoding="utf-8"))["installed"]
verifier = secrets.token_urlsafe(64)
challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
state = secrets.token_urlsafe(24)
result = {}

class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        params = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        if "code" in params:
            result["code"] = params["code"][0]
            result["state"] = params.get("state", [""])[0]
            body, code = b"<h2>Authorization received. You can close this tab.</h2>", 200
        else:
            result["error"] = params.get("error", ["unknown"])[0]
            body, code = b"<h2>Authorization failed.</h2>", 400
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *args):
        return

server = http.server.HTTPServer(("127.0.0.1", 0), Handler)
redirect_uri = f"http://127.0.0.1:{server.server_address[1]}"
url = cfg.get("auth_uri", "https://accounts.google.com/o/oauth2/auth") + "?" + urllib.parse.urlencode({
    "client_id": cfg["client_id"], "redirect_uri": redirect_uri, "response_type": "code",
    "scope": SCOPE, "code_challenge": challenge, "code_challenge_method": "S256",
    "state": state, "access_type": "offline", "prompt": "consent",
})
print("Open this URL in your browser:\n\n" + url + "\n", flush=True)
webbrowser.open(url)
while "code" not in result and "error" not in result:
    server.handle_request()
server.server_close()
if "error" in result or result.get("state") != state:
    sys.exit(f"OAuth failed: {result}")

payload = urllib.parse.urlencode({
    "code": result["code"], "client_id": cfg["client_id"], "client_secret": cfg["client_secret"],
    "redirect_uri": redirect_uri, "grant_type": "authorization_code", "code_verifier": verifier,
}).encode("utf-8")
with urllib.request.urlopen(urllib.request.Request(cfg.get("token_uri", "https://oauth2.googleapis.com/token"), data=payload, method="POST"), timeout=30) as r:
    token_data = json.loads(r.read().decode("utf-8"))

out = {"access_token": token_data["access_token"]}
if "refresh_token" in token_data:
    out["refresh_token"] = token_data["refresh_token"]
TOKEN_OUT.parent.mkdir(parents=True, exist_ok=True)
with os.fdopen(os.open(TOKEN_OUT, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
    json.dump(out, f)
print(f"OK: wrote {TOKEN_OUT} (mode 600, expires_in={token_data.get('expires_in')}s)")
EOF
```

Run with `CLIENT_SECRET_JSON=~/Public/client_secret_....json`.

### Option B — `gcloud` ADC

Use `$HOME` (not `~` after `=`, which `zsh` does not expand):

```bash
gcloud auth application-default login \
  --client-id-file="$HOME/Public/client_secret_....json" \
  --scopes=https://www.googleapis.com/auth/drive.file,https://www.googleapis.com/auth/cloud-platform && \
install -m 600 /dev/null ~/.config/kk/drive-token.json && \
printf '{"access_token":"%s"}' "$(gcloud auth application-default print-access-token)" > ~/.config/kk/drive-token.json
```

*(If `localhost:8085` 404s due to IPv6 `::1` vs IPv4 `127.0.0.1`, replace `localhost:8085` with `127.0.0.1:8085` in the browser URL or use Option A.)*

---

## 4. Configure `KK_DRIVE_CACHE_FOLDER_ID`

Add under `plugins.generations.video-gen.env` in `~/.config/kk/config.yaml`:

```yaml
plugins:
  generations:
    video-gen:
      env:
        KK_DRIVE_CACHE_FOLDER_ID: "<your-drive-folder-id>"
```

(`apps/cli/src/invoke.ts` `pluginEnvFromConfig` injects this into `video-gen`'s process env automatically.)

---

## 5. Download Pinned Weights & Populate the Drive Cache

The 4 pinned safetensors files in `python/comfyui-h3-models.json` total **40.07 GB**. If your root SSD is tight, point `HF_HOME` and `--local-dir` at an external volume:

```bash
MODELS_DIR=/Volumes/RTK9210-FLASH/kk-h3-models
HF_HOME=/Volumes/RTK9210-FLASH/hf-cache hf download Comfy-Org/MiniMax-H3 \
  diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors \
  text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors \
  vae/minimax_h3_video_vae_int8_convrot.safetensors \
  vae/minimax_h3_audio_vae_fp32.safetensors \
  --revision 4b53a35191437de05370da548e59aeabe2a5a09a \
  --local-dir "$MODELS_DIR"

KK_DRIVE_CACHE_FOLDER_ID="<your-drive-folder-id>" \
  python3 plugins/generations/video-gen/python/comfyui_model_cache.py \
  populate \
  --manifest plugins/generations/video-gen/python/comfyui-h3-models.json \
  --dest "$MODELS_DIR" \
  --receipt populate.json
```

---

## 6. How `video-gen` Delivers Credentials to Colab (0463)

- `createComfyuiH3Provider` (`src/visual-provider.ts`) checks `KK_DRIVE_TOKEN_FILE` (default `~/.config/kk/drive-token.json`) and `KK_DRIVE_CACHE_FOLDER_ID` before allocating a Colab VM.
- `runColabJob` (`src/colab-runner.ts`) skips `colab drivemount` for `comfyui-minimax-h3`, uploads the token file to `/content/kk-support/drive-token.json`, and passes `KK_DRIVE_TOKEN_FILE=/content/kk-support/drive-token.json` + `KK_DRIVE_CACHE_FOLDER_ID` via `--env` (the token secret itself never appears in argv, logs, or receipts).
- `colab_comfyui_h3.py` sets `chmod 600` on `/content/kk-support/drive-token.json`, unlinks it in `finally`, and bootstraps `Comfy-Org/ComfyUI` at the pinned commit (`ensure_comfyui`) when `$KK_COMFYUI_ROOT/main.py` is absent.
