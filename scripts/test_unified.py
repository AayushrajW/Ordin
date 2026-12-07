import httpx
import asyncio

async def test_unified():
    async with httpx.AsyncClient(base_url="http://127.0.0.1:8000") as client:
        # 1. Login
        r = await client.post("/auth/login", json={"email": "admin@ordin.gov.in", "password": "admin"})
        print("LOGIN STATUS:", r.status_code)
        cookie = r.headers.get("set-cookie")
        headers = {"cookie": cookie.split(";")[0]} if cookie else {}
        
        # 2. Check /session
        s = await client.get("/session", headers=headers)
        sub = s.json()
        print("SUBJECT:", sub["display_name"], "| Title:", sub["title"], "| Clearance:", sub["clearance_level"], "| Admin:", sub["is_administrative"])
        
        # 3. Check /cases
        c = await client.get("/cases", headers=headers)
        cases = c.json()
        print(f"CASES (Count: {len(cases)}):")
        for case in cases:
            case_id = case["id"]
            summ = (await client.get(f"/cases/{case_id}/summary", headers=headers)).json()
            docs = (await client.get(f"/cases/{case_id}/documents", headers=headers)).json()
            print(f"  - {case['reference']} ({case['state']}, {case['access_class']}) -> Route: {summ['route']}, Disclosure: {summ['disclosure']}, Docs: {len(docs)}")
            
        # 4. Check admin capability
        admin_res = await client.get("/admin/users", headers=headers)
        print("ADMIN /admin/users STATUS:", admin_res.status_code, "| Accounts found:", len(admin_res.json()) if admin_res.status_code == 200 else "N/A")
        
        # 5. Check search
        search_res = await client.get("/search?q=complaint", headers=headers)
        search_data = search_res.json()
        print("SEARCH STATUS:", search_res.status_code, "| Results keys:", list(search_data.keys()) if isinstance(search_data, dict) else len(search_data))

if __name__ == "__main__":
    asyncio.run(test_unified())
