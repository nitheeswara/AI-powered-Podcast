# AI Podcast Backend

## Local Verification

### Activate the virtual environment
```powershell
.\.venv\Scripts\Activate.ps1
```

### Install requirements
```powershell
cd backend
pip install -r requirements.txt
```

### Run the backend
```powershell
cd backend
python -m uvicorn main:app --reload --port 8000
```

### Verify FFmpeg
```powershell
ffmpeg -version
```

If `ffmpeg -version` fails, set `FFMPEG_BINARY` in `backend/.env` to the full `ffmpeg.exe` path.

### Check health and config status
```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
Invoke-RestMethod http://127.0.0.1:8000/debug/config-status
```

`/debug/config-status` now performs a live OpenAI probe. `openai_reachable` can be `false` even when `OPENAI_API_KEY` is present if the account is rate-limited, out of quota, unauthorized, or the OpenAI API is temporarily unavailable.

### Test episodes
```powershell
$body = @{
  topic = "AI for small businesses"
  audience = "startup founders"
  tone = "practical"
  duration_minutes = 1
} | ConvertTo-Json

Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8000/episodes/create -ContentType 'application/json' -Body $body
```

## Firestore Notes

Firestore requires both of these to be ready before the backend can create episode documents:
- the Cloud Firestore API must be enabled
- the Firestore database must be created for the project

## Firestore Troubleshooting

### API disabled
Enable `firestore.googleapis.com` for the correct Google Cloud project, then wait a minute and retry.

### DB not created
Create the Firestore database in Firebase Console or Google Cloud Console before calling `/episodes/create`.

### Permission denied
Grant the service account the required Firestore permissions for the target project.
