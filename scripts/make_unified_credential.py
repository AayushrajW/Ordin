import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import asyncio
from datetime import datetime, timezone, timedelta
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine
from api.config import Settings
from infra.passwords import hash_password

async def setup():
    cfg = Settings()
    engine = create_async_engine(cfg.owner_dsn)
    async with engine.begin() as conn:
        # Find SHO Rahul Desai
        rahul = (await conn.execute(sa.text("SELECT id, post_id FROM app_user WHERE display_name LIKE 'SHO Rahul%'"))).mappings().one()
        user_id = rahul["id"]
        post_id = rahul["post_id"]
        
        # We will configure SHO Rahul Desai with:
        # Email: admin@ordin.gov.in (and also support admin@gmail.com)
        # Password: admin
        pw_hash = hash_password("admin", enforce_quality=False)
        
        # Delete any separate admin@gmail.com user created by admin.py so we can assign the email cleanly to SHO Rahul Desai
        await conn.execute(sa.text("DELETE FROM app_user WHERE lower(email) = 'admin@gmail.com' AND id != :u"), {"u": user_id})
        
        # Update SHO Rahul Desai to have the login credentials and clearance 3
        now = datetime.now(timezone.utc)
        await conn.execute(sa.text("""
            UPDATE app_user 
            SET email = 'admin@ordin.gov.in',
                password_hash = :h,
                clearance_level = 3,
                clearance_valid_to = :future,
                is_active = true,
                locked_until = NULL,
                failed_attempts = 0
            WHERE id = :u
        """), {"h": pw_hash, "u": user_id, "future": now + timedelta(days=365)})
        
        # Enable administrative portal on the post
        await conn.execute(sa.text("""
            UPDATE post
            SET is_administrative = true
            WHERE id = :p
        """), {"p": post_id})
        
        # Find all cases in the system
        cases = (await conn.execute(sa.text("SELECT id, reference FROM case_record"))).mappings().all()
        kavya = (await conn.execute(sa.text("SELECT id FROM app_user WHERE display_name LIKE 'SI Kavya%'"))).scalar_one()
        
        print("Cases found in DB:", [c["reference"] for c in cases])
        
        for c in cases:
            # 1. Add active case assignment (makes disclosure ORIGINAL)
            existing_ass = (await conn.execute(sa.text("""
                SELECT id FROM case_assignment WHERE case_id = :c AND user_id = :u AND valid_to IS NULL
            """), {"c": c["id"], "u": user_id})).scalar_one_or_none()
            if not existing_ass:
                await conn.execute(sa.text("""
                    INSERT INTO case_assignment (id, case_id, user_id, valid_from, valid_to, assigned_by)
                    VALUES (gen_random_uuid(), :c, :u, :past, NULL, :kavya)
                """), {"c": c["id"], "u": user_id, "past": now - timedelta(days=10), "kavya": kavya})
            
            # 2. Add lawful active access grant (ensures cross-jurisdiction cases like VRN-S are allowed by policy)
            existing_grant = (await conn.execute(sa.text("""
                SELECT id FROM access_grant WHERE case_id = :c AND grantee_id = :u AND expires_at > :now
            """), {"c": c["id"], "u": user_id, "now": now})).scalar_one_or_none()
            if not existing_grant:
                await conn.execute(sa.text("""
                    INSERT INTO access_grant (id, grantee_id, case_id, purpose, expires_at, granted_by)
                    VALUES (gen_random_uuid(), :u, :c, 'lead investigation & oversight', :future, :kavya)
                """), {"u": user_id, "c": c["id"], "future": now + timedelta(days=365), "kavya": kavya})

        print("\n=== SUCCESS: Unified Presentation Credential Created ===")
        print("Email       : admin@ordin.gov.in")
        print("Password    : admin")
        print("Display Name: SHO Rahul Desai")
        print("Post        : Station House Officer (with Administrative privileges)")
        print("Clearance   : Level 3 (Full access to Normal + Sealed cases)")
        print("All Cases   : VRN-N/2026/0001 (VRN/26/0142), VRN-S/2026/0002, VRN-N/2026/0003")
        print("All Features: Full Workbench, Verify/Sign/Reject, Redact, Admin, Search, Export")
    await engine.dispose()

if __name__ == "__main__":
    asyncio.run(setup())
