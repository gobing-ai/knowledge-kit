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

## 3. Mint `~/.config/kk/drive-token.json` (once)

```bash
KK_DRIVE_CLIENT_SECRET="$HOME/Public/client_secret_....json" bun run h3:drive:login
bun run h3:drive:check   # confirms Drive accepts it; prints free quota
```

`login` runs a loopback PKCE consent (`127.0.0.1` on an ephemeral port, `drive.file` scope) and writes a Google `authorized_user` credential (client id/secret, refresh token, access token, expiry) with mode `0600`. `drive_client.py` refreshes the ~1 h access token itself before it expires and rewrites the file atomically, so long `populate` runs and scheduled jobs need no re-mint.

Re-run `login` only when Drive reports `token refresh refused (… invalid_grant)`: you revoked the app, changed your password, or the OAuth consent screen is still in **Testing** status (Google expires Testing-mode refresh tokens after 7 days; publish the app to **In production** to avoid weekly re-consent).

A legacy file holding only `access_token` still works until that token expires; then `login` again.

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

# From the repo root; extra flags (e.g. --receipt) pass through.
KK_H3_MODELS_DIR="$MODELS_DIR" KK_DRIVE_CACHE_FOLDER_ID="<your-drive-folder-id>" \
  bun run h3:cache:populate --receipt populate.json
```

### 5a. Wan2.1 snapshot (0453 R2)

`python/wan21-i2v-models.json` pins the whole `Wan-AI/Wan2.1-I2V-14B-480P-Diffusers` snapshot that
`WanImageToVideoPipeline.from_pretrained` reads — **34 files, 90.1 GB** (transformer 14 shards,
UMT5-XXL text encoder 5 shards, CLIP image encoder, VAE and the configs). It shares the H3 Drive
folder: object names never collide.

```bash
MODELS_DIR=/Volumes/RTK9210-FLASH/kk-wan21-models
HF_HOME=/Volumes/RTK9210-FLASH/hf-cache hf download Wan-AI/Wan2.1-I2V-14B-480P-Diffusers \
  --revision b184e23a8a16b20f108f727c902e769e873ffc73 --exclude "assets/*" "examples/*" "README.md" \
  --local-dir "$MODELS_DIR"

# From the repo root.
KK_WAN21_MODELS_DIR="$MODELS_DIR" KK_DRIVE_CACHE_FOLDER_ID="<your-drive-folder-id>" \
  bun run wan21:cache:populate --receipt populate-wan21.json
```

A Colab VM needs ~90 GB free on `/content` for the restore; the worker falls back to the hub download
(cache `"local"`) when the restore fails for any reason, so a small disk shows up as a cold download,
never as a refused run.

---

## 6. How `video-gen` Delivers Credentials to Colab (0463)

- `createComfyuiH3Provider` (`src/visual-provider.ts`) checks `KK_DRIVE_TOKEN_FILE` (default `~/.config/kk/drive-token.json`) and `KK_DRIVE_CACHE_FOLDER_ID` before allocating a Colab VM.
- `runColabJob` (`src/colab-runner.ts`) runs no `colab drivemount` for any job type (0453 R2), uploads the token file to `/content/kk-drive-token.json`, and passes `KK_DRIVE_TOKEN_FILE=/content/kk-drive-token.json` + `KK_DRIVE_CACHE_FOLDER_ID` via `--env` (the token secret itself never appears in argv, logs, or receipts).
- The uploaded file is the full refreshable credential, so a long cold restore on the VM refreshes on its own; its exposure is bounded by the `drive.file` scope and the unlink below. Revoke at <https://myaccount.google.com/permissions> if a VM is ever suspect.
- `colab_wan21_i2v.py` does the same: with a staged token it restores `wan21-i2v-models.json` through `comfyui_model_cache.restore` into `/content/kk-wan21`; without one (or on any cache failure) it downloads from the hub and reports `cache: "local"`, so Wan needs no credential to run.
- `colab_comfyui_h3.py` sets `chmod 600` on `/content/kk-drive-token.json`, unlinks it in `finally`, and bootstraps `Comfy-Org/ComfyUI` at the pinned commit (`ensure_comfyui`) when `$KK_COMFYUI_ROOT/main.py` is absent.
