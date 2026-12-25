"""Departments and locations: nested lists that transactions are tagged with."""
from .gqlhelp import books, cats
from .test_transactions import a_transaction


def by_name(c, name):
    return next(a for a in cats.accounts(c).json() if a["name"] == name)


def make(client, kind, name, parent_id=None):
    res = books.create_dimension(client, json={"kind": kind, "name": name, "parent_id": parent_id})
    assert res.status_code == 200, res.text
    return res.json()


def test_departments_and_locations_nest_and_stay_unique(client):
    sales = make(client, "department", "Sales")
    east = make(client, "department", "East Coast", sales["id"])
    assert east["parent_id"] == sales["id"]
    assert [d["name"] for d in books.dimensions(client, "kind=department").json()] == ["East Coast", "Sales"]
    assert books.dimensions(client, "kind=location").json() == []

    assert books.create_dimension(client, json={"kind": "department", "name": "sales"}).status_code == 400
    assert books.create_dimension(client, json={"kind": "department", "name": "  "}).status_code == 400
    assert books.create_dimension(client, json={"kind": "team", "name": "X"}).status_code == 400
    # A location can't sit under a department, and nothing can sit under itself.
    assert books.create_dimension(client, json={"kind": "location", "name": "NY", "parent_id": sales["id"]}).status_code == 404
    assert books.update_dimension(client, sales['id'], json={"parent_id": east["id"]}).status_code == 400
    renamed = books.update_dimension(client, east['id'], json={"name": "Northeast", "parent_id": None}).json()
    assert (renamed["name"], renamed["parent_id"]) == ("Northeast", None)


def test_a_bank_transaction_can_be_tagged_and_its_category_line_carries_it(client):
    sales = make(client, "department", "Sales")
    ny = make(client, "location", "New York")
    t = a_transaction(client)
    res = books.update_transaction(client, t['id'], json={"department_id": sales["id"], "location_id": ny["id"], "confirm": False})
    assert res.status_code == 200, res.text
    cat = (t["category"] or {}).get("id") or by_name(client, "Uncategorized Expense")["id"]
    lines = cats.activity(client, f"account_id={cat}").json()["lines"]
    line = next(l for l in lines if l["transaction_id"] == t["id"])
    assert (line["department_id"], line["location_id"]) == (sales["id"], ny["id"])
    assert books.dimensions(client, "kind=department").json()[0]["line_count"] >= 1

    cleared = books.update_transaction(client, t['id'], json={"department_id": None, "confirm": False})
    assert cleared.status_code == 200
    line = next(l for l in cats.activity(client, f"account_id={cat}").json()["lines"] if l["transaction_id"] == t["id"])
    assert line["department_id"] is None and line["location_id"] == ny["id"]
    assert books.update_transaction(client, t['id'], json={"department_id": ny["id"]}).status_code == 404


def test_hand_made_lines_carry_tags_and_can_be_retagged(client):
    sales = make(client, "department", "Sales")
    ops = make(client, "department", "Ops")
    software = by_name(client, "Software & SaaS")
    checking = by_name(client, "Mercury Checking")
    res = books.create_journal(client, json={"date": "2026-11-05", "kind": "pay_out", "lines": [
        {"account_id": software["id"], "debit": 20, "department_id": sales["id"]},
        {"account_id": checking["id"], "credit": 20},
    ]})
    entry = books.journal_entry(client, res.json()['id']).json()
    assert entry["lines"][0]["department_id"] == sales["id"]
    line_id = entry["lines"][0]["id"]
    assert books.update_journal_line(client, line_id, json={"department_id": ops["id"]}).status_code == 200
    assert books.journal_entry(client, entry['id']).json()["lines"][0]["department_id"] == ops["id"]


def test_the_pnl_drills_down_by_department_with_direct_amounts_like_kira(client):
    sales = make(client, "department", "Sales")
    east = make(client, "department", "East", sales["id"])
    ops = make(client, "department", "Ops")
    software = by_name(client, "Software & SaaS")
    checking = by_name(client, "Mercury Checking")
    for dept, amount in ((east["id"], 30), (ops["id"], 12)):
        books.create_journal(client, json={"date": "2026-11-05", "kind": "pay_out", "lines": [
            {"account_id": software["id"], "debit": amount, "department_id": dept},
            {"account_id": checking["id"], "credit": amount},
        ]})
    # Every department, nested ones listed under their parent; each counts what's tagged to it directly.
    pnl = books.pnl(client, "months=1&end=2026-11-30&by=department").json()
    assert pnl["periods"] == ["Ops", "Sales", "East", "Unassigned"]
    opex = next(b for b in pnl["blocks"] if b.get("key") == "opex" or b.get("title") == "Operating Expenses")
    row = next(r for r in opex["rows"] if r["account_id"] == software["id"])
    assert row["values"][:3] == [12, 0, 30]

    # Choosing some adds Other (tagged to one that wasn't chosen), unless hidden.
    picked = books.pnl(client, f"months=1&end=2026-11-30&by=department&ids={east['id']}&hide_unassigned=true").json()
    assert picked["periods"] == ["East", "Other"]
    row = next(r for b in picked["blocks"] if b.get("rows") for r in b["rows"] if r["account_id"] == software["id"])
    assert row["values"] == [30, 12]
    picked = books.pnl(client, f"months=1&end=2026-11-30&by=department&ids={east['id']}&hide_unassigned=true&hide_other=true").json()
    assert picked["periods"] == ["East"]
    assert books.pnl(client, "by=team").status_code == 400


def test_a_party_with_a_consistent_department_tags_its_new_transactions(client):
    sales = make(client, "department", "Sales")
    items = books.transactions(client, "limit=500").json()["items"]
    by_party = {}
    for t in items:
        if t["party"]:
            by_party.setdefault(t["party"]["id"], []).append(t)
    party_txns = next(v for v in by_party.values() if len(v) >= 2)
    for t in party_txns[:2]:
        assert books.update_transaction(client, t['id'], json={"department_id": sales["id"], "confirm": False}).status_code == 200
    raw = party_txns[0]["raw_description"]
    res = books.create_transaction(client, json={"raw_description": raw, "amount": -12.34, "source_account_code": "1000"})
    assert res.status_code == 200, res.text
    new = res.json()
    new = new.get("transaction", new)
    assert (new.get("party") or {}).get("id") == party_txns[0]["party"]["id"]
    assert new["department_id"] == sales["id"]


def test_deleting_a_department_untags_and_moves_its_children_up(client):
    sales = make(client, "department", "Sales")
    east = make(client, "department", "East", sales["id"])
    t = a_transaction(client)
    books.update_transaction(client, t['id'], json={"department_id": sales["id"], "confirm": False})
    assert books.delete_dimension(client, sales['id']).status_code == 200
    rows = books.dimensions(client, "kind=department").json()
    assert [(r["name"], r["parent_id"]) for r in rows] == [("East", None)]
    assert books.transaction(client, t['id']).json()["department_id"] is None
    assert books.delete_dimension(client, sales['id']).status_code == 404


def test_csv_imports_tag_departments_and_locations_and_make_missing_ones(client):
    make(client, "department", "Sales")
    csv_text = "date,description,amount,department,location\n2026-11-06,KIRA TEST CSV ONE,-15.00,sales,Kuala Lumpur\n"
    res = books.import_csv(client, json={"csv_text": csv_text, "source_account_code": "1000"})
    assert res.status_code == 200, res.text
    item = res.json()["items"][0]
    depts = {d["name"]: d["id"] for d in books.dimensions(client, "kind=department").json()}
    locs = {d["name"]: d["id"] for d in books.dimensions(client, "kind=location").json()}
    assert list(depts) == ["Sales"] and list(locs) == ["Kuala Lumpur"]
    assert (item["department_id"], item["location_id"]) == (depts["Sales"], locs["Kuala Lumpur"])


def test_a_transaction_cannot_be_filed_to_the_account_it_came_from(client):
    t = a_transaction(client)
    res = books.update_transaction(client, t['id'], json={"category_account_id": t["source_account"]["id"]})
    assert res.status_code == 400


def test_a_department_or_location_page_lists_its_tagged_lines_and_charts_them_like_kira(client):
    """Kira' /department/<id> and /location/<id>: description kept, the P&L lines tagged with it or anything under
    it, and a twelve-month chart (a department's spending, a location's profit); comments keyed by kind and id."""
    from .gqlhelp import gql

    hq = make(client, "location", "HQ")
    branch = make(client, "location", "Branch", hq["id"])
    other = make(client, "location", "Elsewhere")
    eng = make(client, "department", "Engineering")
    described = books.update_dimension(client, hq["id"], json={"description": "Head office"}).json()
    assert described["description"] == "Head office"
    software = by_name(client, "Software & SaaS")
    checking = by_name(client, "Mercury Checking")
    for amount, loc in ((30, branch["id"]), (12, hq["id"]), (99, other["id"])):
        res = books.create_journal(client, json={"date": "2026-11-05", "kind": "pay_out", "lines": [
            {"account_id": software["id"], "debit": amount, "location_id": loc, "department_id": eng["id"]},
            {"account_id": checking["id"], "credit": amount},
        ]})
        assert res.status_code == 200, res.text

    q = (
        "query($location_id: Int, $department_id: Int, $dimension: String) { category_activity(location_id: $location_id, "
        "department_id: $department_id, dimension: $dimension) { total lines { amount location_id } } }"
    )
    under_hq = gql(client, q, {"location_id": hq["id"]}).data["category_activity"]
    # The bank side isn't a P&L line; Kira lists a location's lines by their effect on profit (an expense is -).
    assert sorted(l["amount"] for l in under_hq["lines"]) == [-30, -12]
    every = gql(client, q, {"dimension": "location"}).data["category_activity"]
    assert sorted(l["amount"] for l in every["lines"]) == [-99, -30, -12]
    # A department's lines are its spending (+).
    spent = gql(client, q, {"department_id": eng["id"]}).data["category_activity"]
    assert sorted(l["amount"] for l in spent["lines"]) == [12, 30, 99]

    # Kira' location chart: each kind's effect on profit and the total; the department chart: one series per part.
    chart = client.get("/api/dimension-chart", params={"kind": "location", "id": hq["id"], "end": "2026-11", "months": 2}).json()
    expenses = next(f for f in chart["flows"] if f["key"] == "expenses")
    assert chart["months"] == ["2026-10", "2026-11"] and expenses["values"][-1] == -42 and chart["total"][-1] == -42
    assert [(c["name"], c["total"][-1]) for c in chart["children"]] == [(branch["name"], -30)]
    deps = client.get("/api/dimension-chart", params={"kind": "department", "id": "root", "end": "2026-11", "months": 2}).json()
    assert [(s_["name"], s_["values"][-1]) for s_ in deps["series"]] == [(eng["name"], 141)]
    assert client.get("/api/dimension-chart", params={"kind": "team"}).status_code == 400

    loc = client.get("/api/category-trend", params={"location_id": hq["id"], "end": "2026-11"}).json()
    assert loc["kind"] == "activity" and loc["points"][-1]["value"] == -42  # a location's profit
    dep = client.get("/api/category-trend", params={"department_id": eng["id"], "end": "2026-11"}).json()
    assert dep["points"][-1]["value"] == 141  # a department's spending
    assert client.get("/api/category-trend", params={"dimension": "team"}).status_code == 400

    assert cats.add_comment(client, f"location:{hq['id']}", json={"text": "Looks right"}).status_code == 200
    assert [c["text"] for c in cats.comments(client, f"location:{hq['id']}").json()] == ["Looks right"]
    assert cats.comments(client, f"department:{hq['id']}").status_code == 404
