"""Who runs Kira (can open its email settings at /kira/email). Run from the Kira folder:

    python -m backend.app.kira_admin list
    python -m backend.app.kira_admin grant someone@example.com
    python -m backend.app.kira_admin revoke someone@example.com
"""
import sys

from sqlalchemy import select

from . import platform
from .platform import Identity


def main(argv: list[str]) -> int:
    platform.PlatformBase.metadata.create_all(bind=platform.engine)
    platform._migrate()
    with platform.PlatformSessionLocal() as db:
        if argv[:1] == ["list"]:
            for i in db.scalars(select(Identity).where(Identity.platform_admin.is_(True))):
                print(i.email)
            return 0
        if len(argv) == 2 and argv[0] in ("grant", "revoke"):
            identity = db.scalar(select(Identity).where(Identity.email == argv[1].strip().lower()))
            if identity is None:
                print("No one with that email has signed in to Kira yet.")
                return 1
            identity.platform_admin = argv[0] == "grant"
            db.commit()
            print(f"{identity.email} {'can now' if identity.platform_admin else 'can no longer'} open Kira's email settings (/kira/email).")
            return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
