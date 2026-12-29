"""The API as it is, without the per-visitor request limit (every test comes from one address)."""
import sys
sys.path.insert(0, ".")
import uvicorn
from app.throttle import limiter
limiter.enabled = False
from app.main import app
uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]) if len(sys.argv) > 1 else 8000, log_level="warning")
