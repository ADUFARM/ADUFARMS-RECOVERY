"""Run the whole test suite against a real, throwaway local PostgreSQL (needs: pip install pgserver 'psycopg[binary]').

    python tools/run_tests_postgres.py            # all tests
    python tools/run_tests_postgres.py -k payment # extra pytest arguments are passed through

Nothing here touches your real data: it starts its own temporary server and deletes it afterwards.
"""
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import pgserver

ROOT = Path(__file__).resolve().parent.parent

with tempfile.TemporaryDirectory(prefix="adufarms-pg-") as data_dir:
    server = pgserver.get_server(Path(data_dir), cleanup_mode="stop")
    env = dict(os.environ, DATABASE_URL=server.get_uri(), ADUFARMS_ALLOW_DB_RESET="1")
    env.pop("POSTGRES_URL", None)
    try:
        code = subprocess.call([sys.executable, "-m", "pytest", "-q", "--no-header", "-p", "no:cacheprovider", *sys.argv[1:]],
                               cwd=ROOT, env=env)
    finally:
        server.cleanup()
sys.exit(code)
