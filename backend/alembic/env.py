"""Alembic environment. Run from the repository root: alembic -c backend/alembic.ini upgrade head"""
import sys
from pathlib import Path

from alembic import context

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.app.core.database import engine  # noqa: E402
from backend.app.models import Base  # noqa: E402

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata, compare_type=True)
    with context.begin_transaction():
        context.run_migrations()
