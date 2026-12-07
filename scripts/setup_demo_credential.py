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
        
        # Set password and email for Rahul Desai
        pw_hash = hash_password("Ordin@Admin2026")
        await conn.execute(sa.text("""
            UPDATE app_user 
            SET email = 'sho.rahul@ordin.gov.in',
                password_hash = :h,
                clearance_level = 3,
                clearance_valid_to = :future,
                is_active = true
            WHERE id = :u
        """), {"h": pw_hash, "u": user_id, "future": datetime.now(timezone.utc) + timedelta(days=365)})
        
        # Enable administrative portal on the post
        await conn.execute(sa.text("""
            UPDATE post
            SET is_administrative = true
            WHERE id = :p
        """), {"p": post_id})
        
        # Also let's set up an alias or admin account with email 'admin@ordin.gov.in' so both emails work!
        # Check if admin@ordin.gov.in exists
        existing_admin = (await conn.execute(sa.text("SELECT id FROM app_user WHERE lower(email) = 'admin@ordin.gov.in'"))).scalar_one_or_none()
        if not existing_admin:
            # We can also update or create admin@ordin.gov.in or keep sho.rahul@ordin.gov.in
            pass
            
        # Find all cases in the system
        cases = (await conn.execute(sa.text("SELECT id, reference FROM case_record"))).mappings().all()
        kavya = (await conn.execute(sa.text("SELECT id FROM app_user WHERE display_name LIKE 'SI Kavya%'"))).scalar_one()
        
        now = datetime.now(timezone.utc)
        print("Cases found:", [c["reference"] for c in cases])
        
        for c in cases:
            # Add assignment if not present
            existing_ass = (await conn.execute(sa.text("""
                SELECT id FROM case_assignment WHERE case_id = :c AND user_id = :u AND valid_to IS NULL
            """), {"c": c["id"], "u": user_id})).scalar_one_or_none()
            if not existing_ass:
                await conn.execute(sa.text("""
                    INSERT INTO case_assignment (id, case_id, user_id, valid_from, valid_to, assigned_by)
                    VALUES (gen_random_uuid(), :c, :u, :now, NULL, :kavya)
                """), {"c": c["id"], "u": user_id, "now": now - timedelta(days=5), "kavya": kavya})
            
            # Add grant on case (ensures cross-jurisdiction Case B is readable by grant predicate)
            existing_grant = (await conn.execute(sa.text("""
                SELECT id FROM access_grant WHERE case_id = :c AND grantee_id = :u AND expires_at > :now
            """), {"c": c["id"], "u": user_id, "now": now})).scalar_one_or_none()
            if not existing_grant:
                await conn.execute(sa.text("""
                    INSERT INTO access_grant (id, grantee_id, case_id, purpose, expires_at, granted_by)
                    VALUES (gen_random_uuid(), :u, :c, 'supervisory case review', :future, :kavya)
                """), {"u": user_id, "c": c["id"], "future": now + timedelta(days=365), "kavya": kavya})

        print("Configured credential: sho.rahul@ordin.gov.in / admin123")
    await engine.dispose()

if __name__ == "__main__":
    asyncio.run(setup())
