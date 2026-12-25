"""Kira-compatible GraphQL execution layer and AI Bookkeeper domain resolvers.

Mirrors the internal GraphQL schema (`graphql-bearer-B2LR_H5g.js`) used by Kira'
web application (`my.kira.local`), including:
  - Normalized `ObjectEntities` envelopes (`categories`, `parties`, `transactions`,
    `ledgerTransactions`, `invoices`, `bills`, `departments`, `locations`,
    `reconciliations`, `workItems`, `users`, `legalEntities`)
  - `AskAssistant` / `ReadAssistantConversation` with structured `AssistantBlock`
    unions (`TextBlock`, `ChartBlock`, `ComparisonChartBlock`,
    `FinancialStatementBlock`, `TransactionResultsBlock`, `InvoiceResultsBlock`,
    `DocumentResultsBlock`, `QuestionBlock`, `QAResponseBlock`)
  - AI Bookkeeper `QualityCheck` & `QualityCheckInstruction` policies with
    `@`-tagged `ObjectIdentifier` entities and live dry-run evaluation
  - Automated financial `Insight` generation (`ListInsights`, `ReadInsightLiveData`)
  - AI `ReconciliationFlag` detection and resolution (`ListReconciliationFlags`,
    `ReadReconciliationPeriodStats`, `ReadReconciliationFactClassification`)
  - Category Manager, Ledger, Flexible Statement, Party, and Dimension operations
"""
from __future__ import annotations

import json
import re
import time
import uuid
from datetime import date
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .ai import assistant as ai_assistant
from .ai import categorizer as ai_categorizer
from .chart import SUGGESTED
from .db import utcnow
from .ledger import post_transaction
from .models import (
    Account,
    Bill,
    CategoryComment,
    CategoryGroup,
    Company,
    Dimension,
    Document,
    Invoice,
    JournalEntry,
    JournalLine,
    Party,
    PeriodLock,
    Reconciliation,
    Rule,
    Transaction,
    User,
)
from .periods import locked_months, month_key
from .reports import add_months, balance_sheet, cash_flow, dashboard, month_end, pnl, vendor_spend
from .subtypes import BY_KEY as SUBTYPE_BY_KEY, DETAILS as SUBTYPE_DETAILS, default_detail, group_key

KIRA_AI_AUTHOR_ID = "d4f26d49-d957-4b48-9a28-9e4199c13151"

# Mapping between Kira's 8 group keys and Kira' CategoryType enum (`Y` in graphql-bearer)
GROUP_TO_KIRA_TYPE: dict[str, str] = {
    "asset": "Assets",
    "liability": "Liabilities",
    "equity": "Equity",
    "revenue": "Income",
    "cogs": "CostOfGoodsSold",
    "opex": "Expenses",
    "other_income": "OtherIncome",
    "other_expense": "OtherExpenses",
}
KIRA_TYPE_TO_GROUP: dict[str, str] = {v: k for k, v in GROUP_TO_KIRA_TYPE.items()}

# Mapping between Kira's 61 snake_case detail keys and Kira' PascalCase CategorySubtype enum (`G` in graphql-bearer)
DETAIL_TO_KIRA_SUBTYPE: dict[str, str] = {
    "accounts_receivable": "AccountsReceivable",
    "accrued_revenue": "AccruedRevenue",
    "asset_clearing": "AssetClearing",
    "bank_accounts": "BankAccounts",
    "fixed_assets": "FixedAssets",
    "goodwill": "Goodwill",
    "intangible_assets": "IntangibleAssets",
    "inventory": "Inventory",
    "investments": "Investments",
    "other_current_assets": "OtherCurrentAssets",
    "other_long_term_assets": "OtherLongTermAssets",
    "prepaid_expenses": "PrepaidExpenses",
    "shareholder_loans": "ShareholderLoans",
    "uncategorized_assets": "UncategorizedAssets",
    "accounts_payable": "AccountsPayable",
    "accrued_expenses": "AccruedExpenses",
    "convertible_notes": "ConvertibleNotes",
    "credit_cards": "CreditCards",
    "deferred_revenue": "DeferredRevenue",
    "liability_clearing": "LiabilityClearing",
    "long_term_debt": "LongTermDebt",
    "other_current_liabilities": "OtherCurrentLiabilities",
    "other_long_term_liabilities": "OtherLongTermLiabilities",
    "short_term_debt": "ShortTermDebt",
    "additional_paid_in_capital": "AdditionalPaidInCapital",
    "common_stock": "CommonStock",
    "other_comprehensive_income": "OtherComprehensiveIncome",
    "owners_equity": "OwnersEquity",
    "preferred_stock": "PreferredStock",
    "retained_earnings": "RetainedEarnings",
    "safes": "Safes",
    "treasury_stock": "TreasuryStock",
    "uncategorized_equity": "UncategorizedEquity",
    "partner_revenue": "PartnerRevenue",
    "refunds_discounts": "RefundsAndDiscounts",
    "sales_revenue": "SalesRevenue",
    "subscription_revenue": "SubscriptionRevenue",
    "transaction_revenue": "TransactionRevenue",
    "uncategorized_income": "UncategorizedIncome",
    "cost_of_goods": "CostOfGoods",
    "cost_of_labor": "CostOfLabor",
    "hosting_fees": "HostingFees",
    "other_cost_of_revenue": "OtherCostOfRevenue",
    "payment_processing_fees": "PaymentProcessingFees",
    "bad_debt_expense": "BadDebtExpense",
    "business_applications_software": "BusinessApplicationsAndSoftware",
    "facilities": "Facilities",
    "general_operations": "GeneralOperations",
    "payroll_expenses": "PayrollExpenses",
    "professional_fees": "ProfessionalFees",
    "sales_marketing": "SalesAndMarketing",
    "supplies_materials": "SuppliesAndMaterials",
    "travel_entertainment": "TravelAndEntertainment",
    "uncategorized_expenses": "UncategorizedExpense",
    "credit_card_rewards": "CreditCardRewards",
    "interest_dividends": "InterestAndDividends",
    "other_misc_income": "OtherMiscellaneousIncome",
    "depreciation_amortization": "DepreciationAndAmortization",
    "interest_expense": "InterestExpense",
    "other_misc_expenses": "OtherMiscellaneousExpenses",
    "taxes": "Taxes",
}
KIRA_SUBTYPE_TO_DETAIL: dict[str, str] = {v: k for k, v in DETAIL_TO_KIRA_SUBTYPE.items()}

SUBTYPE_DEFAULT_ICON: dict[str, str] = {
    "accounts_receivable": "CoinsHand",
    "accrued_revenue": "CoinsHand",
    "asset_clearing": "SwitchHorizontal01",
    "bank_accounts": "Bank",
    "fixed_assets": "Couch",
    "goodwill": "CoinsHeart01",
    "intangible_assets": "Lightbulb05",
    "inventory": "PackageCheck",
    "investments": "TrendUp01",
    "other_current_assets": "CoinsStacked03",
    "other_long_term_assets": "Wallet02",
    "prepaid_expenses": "CalendarDollar01",
    "shareholder_loans": "DollarHand",
    "uncategorized_assets": "QuestionTransaction",
    "accounts_payable": "CoinsHand02",
    "accrued_expenses": "CalendarDollar01",
    "convertible_notes": "Certificate01",
    "credit_cards": "CreditCard02",
    "deferred_revenue": "ClockDollar",
    "liability_clearing": "SwitchHorizontal01",
    "long_term_debt": "MoneyBag",
    "other_current_liabilities": "Iou",
    "other_long_term_liabilities": "Iou",
    "short_term_debt": "MoneyBag",
    "additional_paid_in_capital": "CoinsPlus01",
    "common_stock": "Certificate01",
    "other_comprehensive_income": "SwitchVertical01",
    "owners_equity": "UserCoins01",
    "preferred_stock": "Certificate01",
    "retained_earnings": "EnvelopeDollar01",
    "safes": "Certificate01",
    "treasury_stock": "Certificate01",
    "uncategorized_equity": "QuestionTransaction",
    "partner_revenue": "HandShakeDollar01",
    "refunds_discounts": "Sale03",
    "sales_revenue": "TagDollar",
    "subscription_revenue": "RefreshCw04",
    "transaction_revenue": "Transaction",
    "uncategorized_income": "QuestionTransaction",
    "cost_of_goods": "BagDollar01",
    "cost_of_labor": "UserDollar",
    "hosting_fees": "UploadCloud01",
    "other_cost_of_revenue": "BagDollar01",
    "payment_processing_fees": "CreditCardScissors",
    "bad_debt_expense": "MoneyBagAlert",
    "business_applications_software": "LaptopCloud01",
    "facilities": "Building07",
    "general_operations": "Dataflow04",
    "payroll_expenses": "UserDollar",
    "professional_fees": "Award03",
    "sales_marketing": "Announcement04",
    "supplies_materials": "Paperclip",
    "travel_entertainment": "Plane",
    "uncategorized_expenses": "QuestionTransaction",
    "credit_card_rewards": "CreditCardCheck",
    "interest_dividends": "Percent02",
    "other_misc_income": "PieChart05",
    "depreciation_amortization": "TrendDown01",
    "interest_expense": "Percent02",
    "other_misc_expenses": "DollarTransaction",
    "taxes": "Scissors02",
}

GROUP_DEFAULT_ICON: dict[str, str] = {
    "asset": "Wallet02",
    "liability": "Iou",
    "equity": "Certificate01",
    "revenue": "TagDollar",
    "cogs": "BagDollar01",
    "opex": "DollarTransaction",
    "other_income": "PieChart05",
    "other_expense": "DollarTransaction",
}

# In-memory state for AI threads, quality checks, flag resolutions, W-9 requests, budgets, and catalog items
_ASSISTANT_THREADS: dict[str, dict[str, Any]] = {}
_QUALITY_CHECKS: dict[str, dict[str, Any]] = {}
_FLAG_RESOLUTIONS: dict[str, dict[str, Any]] = {}
_W9_STATUSES: dict[int, dict[str, Any]] = {}
_DISMISSED_MERGE_GROUPS: set[str] = set()
_BUDGETS: list[dict[str, Any]] = []
_AUDIT_EVENTS: list[dict[str, Any]] = []
_PRODUCTS: list[dict[str, Any]] = []
_DISCOUNTS: list[dict[str, Any]] = []


def _monetary(cents: int | float, currency: str = "MYR") -> dict[str, Any]:
    val_cents = int(round(cents))
    sym = "RM " if currency == "MYR" else "$"
    return {
        "__typename": "MonetaryValue",
        "currency": currency,
        "units": val_cents // 100,
        "cents": val_cents,
        "amount": round(val_cents / 100.0, 2),
        "formatted": f"-{sym}{abs(val_cents) / 100:,.2f}" if val_cents < 0 else f"{sym}{val_cents / 100:,.2f}",
    }


def _resolve_origin_dates(origin: dict[str, Any] | None) -> tuple[date, date]:
    today = date(2026, 11, 9)
    if not origin:
        s = today.replace(day=1)
        return s, month_end(s)
    year = int(origin.get("year") or today.year)
    interval = str(origin.get("interval") or "Month").lower()
    index = int(origin.get("index") if origin.get("index") is not None else (today.month - 1))
    if "quarter" in interval:
        q_idx = max(0, min(3, index))
        s = date(year, q_idx * 3 + 1, 1)
        return s, month_end(add_months(s, 2))
    if "year" in interval:
        return date(year, 1, 1), date(year, 12, 31)
    m_idx = index + 1 if 0 <= index <= 11 else max(1, min(12, index))
    s = date(year, m_idx, 1)
    return s, month_end(s)


def serialize_kira_category(a: Account, accounts_by_id: dict[int, Account] | None = None) -> dict[str, Any]:
    g_key = group_key(a.type, a.subtype)
    kira_type = GROUP_TO_KIRA_TYPE.get(g_key, "Expenses")
    detail_key = a.detail or default_detail(a.type, a.subtype, a.name)
    kira_subtype = DETAIL_TO_KIRA_SUBTYPE.get(detail_key, "GeneralOperations")
    display_key = a.icon or SUBTYPE_DEFAULT_ICON.get(detail_key) or GROUP_DEFAULT_ICON.get(g_key, "Wallet02")

    ancestors: list[dict[str, Any]] = []
    if accounts_by_id and a.parent_id:
        curr = accounts_by_id.get(a.parent_id)
        seen: set[int] = set()
        while curr and curr.id not in seen:
            seen.add(curr.id)
            ancestors.insert(
                0,
                {
                    "__typename": "EntityCategory",
                    "id": str(curr.id),
                    "name": curr.name,
                    "displayNumber": curr.code,
                    "type": GROUP_TO_KIRA_TYPE.get(group_key(curr.type, curr.subtype), "Expenses"),
                    "subtype": DETAIL_TO_KIRA_SUBTYPE.get(
                        curr.detail or default_detail(curr.type, curr.subtype, curr.name), "GeneralOperations"
                    ),
                    "displayKey": curr.icon or GROUP_DEFAULT_ICON.get(group_key(curr.type, curr.subtype), "Wallet02"),
                },
            )
            curr = accounts_by_id.get(curr.parent_id) if curr.parent_id else None

    return {
        "__typename": "EntityCategory",
        "id": str(a.id),
        "code": a.code,
        "displayNumber": a.code,
        "chartOfAccountsDisplayNumber": a.code,
        "name": a.name,
        "description": a.description or "",
        "type": kira_type,
        "kiraType": a.type,
        "subtype": kira_subtype,
        "kiraSubtype": a.subtype,
        "detail": detail_key,
        "displayKey": display_key,
        "icon": a.icon or "",
        "active": bool(a.active),
        "categoryState": "CategoryActive" if a.active else "CategoryDisabled",
        "parentCategoryId": str(a.parent_id) if a.parent_id else g_key,
        "parent_id": a.parent_id,
        "group": g_key,
        "ancestors": ancestors,
    }


def serialize_kira_party(p: Party) -> dict[str, Any]:
    return {
        "__typename": "EntityParty",
        "id": str(p.id),
        "name": p.name,
        "kind": p.kind,
        "partyRole": "Customer" if p.kind == "customer" else "Vendor",
        "email": p.email or "",
        "color": p.color or "#6366f1",
        "defaultCategoryId": str(p.default_account_id) if p.default_account_id else None,
    }


def serialize_kira_transaction(
    t: Transaction,
    accounts_by_id: dict[int, Account],
    parties_by_id: dict[int, Party],
) -> dict[str, Any]:
    cat = accounts_by_id.get(t.category_account_id) if t.category_account_id else None
    src = accounts_by_id.get(t.source_account_id)
    party = parties_by_id.get(t.party_id) if t.party_id else None
    return {
        "__typename": "EntityTransaction",
        "id": str(t.id),
        "factId": f"fact-{t.id}",
        "date": t.date.isoformat(),
        "description": t.description or t.raw_description,
        "rawDescription": t.raw_description,
        "memo": t.memo or "",
        "amount": _monetary(t.amount_cents),
        "amountCents": t.amount_cents,
        "status": t.status,
        "confidence": t.confidence,
        "aiSource": t.ai_source or "",
        "aiReason": t.ai_reason or "",
        "flags": [f for f in (t.flags or "").split(",") if f],
        "sourceAccountId": str(t.source_account_id),
        "sourceAccountName": src.name if src else "",
        "categoryId": str(t.category_account_id) if t.category_account_id else None,
        "categoryName": cat.name if cat else "Uncategorized",
        "partyId": str(t.party_id) if t.party_id else None,
        "partyName": party.name if party else "",
        "departmentId": str(t.department_id) if t.department_id else None,
        "locationId": str(t.location_id) if t.location_id else None,
        "journalEntryId": str(t.journal_entry_id) if t.journal_entry_id else None,
    }


def build_object_entities(
    db: Session,
    *,
    category_ids: set[int] | None = None,
    party_ids: set[int] | None = None,
    transaction_ids: set[int] | None = None,
    include_all_categories: bool = True,
    include_all_parties: bool = False,
) -> dict[str, Any]:
    """Builds Kira' normalized `ObjectEntities` graph for the frontend."""
    company = db.scalar(select(Company))
    all_accts = db.scalars(select(Account).order_by(Account.code)).all()
    accounts_by_id = {a.id: a for a in all_accts}

    if include_all_categories or not category_ids:
        cat_rows = all_accts
    else:
        cat_rows = [a for a in all_accts if a.id in category_ids]

    all_parties = db.scalars(select(Party).order_by(Party.name)).all()
    parties_by_id = {p.id: p for p in all_parties}
    if include_all_parties:
        party_rows = all_parties
    elif party_ids:
        party_rows = [p for p in all_parties if p.id in party_ids]
    else:
        party_rows = all_parties[:40]

    if transaction_ids:
        tx_rows = db.scalars(select(Transaction).where(Transaction.id.in_(transaction_ids)).order_by(Transaction.date.desc())).all()
    else:
        tx_rows = db.scalars(select(Transaction).order_by(Transaction.date.desc()).limit(25)).all()

    depts = db.scalars(select(Dimension).where(Dimension.kind == "department").order_by(Dimension.name)).all()
    locs = db.scalars(select(Dimension).where(Dimension.kind == "location").order_by(Dimension.name)).all()
    invoices = db.scalars(select(Invoice).order_by(Invoice.issue_date.desc()).limit(20)).all()
    bills = db.scalars(select(Bill).order_by(Bill.bill_date.desc()).limit(20)).all()
    users = db.scalars(select(User)).all()

    return {
        "__typename": "ObjectEntities",
        "legalEntities": [
            {
                "__typename": "EntityLegalEntity",
                "id": "kira-default",
                "name": company.name if company else "Kira Technologies, Inc.",
                "currency": company.currency if company else "USD",
                "industry": company.industry if company else "B2B SaaS",
            }
        ],
        "users": [
            {
                "__typename": "EntityUser",
                "id": str(u.id),
                "givenName": u.name.split(" ")[0] if u.name else "User",
                "familyName": " ".join(u.name.split(" ")[1:]) if u.name and " " in u.name else "",
                "emailAddress": u.email,
                "role": u.role,
            }
            for u in users
        ]
        + [
            {
                "__typename": "EntityUser",
                "id": KIRA_AI_AUTHOR_ID,
                "givenName": "Kira",
                "familyName": "AI",
                "emailAddress": "ai@kira.finance",
                "role": "ai",
            }
        ],
        "categories": [serialize_kira_category(a, accounts_by_id) for a in cat_rows],
        "parties": [serialize_kira_party(p) for p in party_rows],
        "transactions": [serialize_kira_transaction(t, accounts_by_id, parties_by_id) for t in tx_rows],
        "ledgerTransactions": [serialize_kira_transaction(t, accounts_by_id, parties_by_id) for t in tx_rows],
        "departments": [
            {
                "__typename": "EntityDepartment",
                "id": str(d.id),
                "name": d.name,
                "parentId": str(d.parent_id) if d.parent_id else None,
            }
            for d in depts
        ],
        "locations": [
            {
                "__typename": "EntityLocation",
                "id": str(loc.id),
                "name": loc.name,
                "parentId": str(loc.parent_id) if loc.parent_id else None,
            }
            for loc in locs
        ],
        "invoices": [
            {
                "__typename": "EntityInvoice",
                "id": str(inv.id),
                "number": inv.number,
                "partyId": str(inv.party_id),
                "partyName": parties_by_id[inv.party_id].name if inv.party_id in parties_by_id else "",
                "issueDate": inv.issue_date.isoformat(),
                "dueDate": inv.due_date.isoformat(),
                "amount": _monetary(inv.amount_cents),
                "status": inv.status,
            }
            for inv in invoices
        ],
        "bills": [
            {
                "__typename": "EntityBill",
                "id": str(b.id),
                "number": b.number,
                "partyId": str(b.party_id),
                "partyName": parties_by_id[b.party_id].name if b.party_id in parties_by_id else "",
                "billDate": b.bill_date.isoformat(),
                "dueDate": b.due_date.isoformat(),
                "amount": _monetary(b.amount_cents),
                "status": b.status,
            }
            for b in bills
        ],
        "reconciliations": [],
        "datasources": [
            {
                "__typename": "EntityDataSource",
                "id": "kira",
                "name": "Kira",
                "provider": "Kira Autonomous GL",
                "status": "Active",
            }
        ],
        "reports": [],
        "reportPackages": [],
        "workItems": [],
        "comments": [],
        "threads": [],
        "schedules": [],
        "products": [],
        "discounts": [],
        "budgets": [],
        "identityVerifications": [],
    }


def _ensure_default_quality_checks(db: Session) -> dict[str, dict[str, Any]]:
    if _QUALITY_CHECKS:
        return _QUALITY_CHECKS
    software = db.scalar(select(Account).where(Account.code == "6200"))
    travel = db.scalar(select(Account).where(Account.code == "6400"))
    sw_id = str(software.id) if software else "6200"
    tr_id = str(travel.id) if travel else "6400"

    defaults = [
        {
            "id": "qc-duplicate-charges",
            "group": "Period Close & Reconciliation",
            "legalEntityId": "kira-default",
            "organizationId": "kira-org",
            "name": "Potential Duplicate Charges",
            "description": "Flags identical vendor charges occurring within a 72-hour window.",
            "qualityCheckType": "PotentialDuplicates",
            "objectKind": "Transaction",
            "flaggedObjectKinds": ["Transaction"],
            "owner": "System",
            "enabled": True,
            "lastRunAt": "2026-11-09T09:00:00Z",
            "status": "Active",
            "instruction": {
                "__typename": "QualityCheckInstruction",
                "id": "qci-duplicate-charges",
                "checkId": "qc-duplicate-charges",
                "authorId": KIRA_AI_AUTHOR_ID,
                "userInstruction": "Flag any two transactions with the same vendor and exact dollar amount posted within 3 days of each other.",
                "userInstructionTags": [],
            },
        },
        {
            "id": "qc-software-threshold",
            "group": "Categorization & Coding",
            "legalEntityId": "kira-default",
            "organizationId": "kira-org",
            "name": "Software vs. Computer Equipment Capitalization",
            "description": "Reviews charges in Software & SaaS above RM 2,500 that may belong in Fixed Assets.",
            "qualityCheckType": "CustomInstruction",
            "objectKind": "Transaction",
            "flaggedObjectKinds": ["Transaction", "Category"],
            "owner": "AI Bookkeeper",
            "enabled": True,
            "lastRunAt": "2026-11-09T09:00:00Z",
            "status": "Active",
            "instruction": {
                "__typename": "QualityCheckInstruction",
                "id": "qci-software-threshold",
                "checkId": "qc-software-threshold",
                "authorId": KIRA_AI_AUTHOR_ID,
                "userInstruction": f'Flag transactions in <kira-entity data-id="{sw_id}" data-decorator="Category" title="Software & SaaS">@Software & SaaS</kira-entity> over RM 2,500 for capitalization review.',
                "userInstructionTags": [{"__typename": "ObjectIdentifier", "kind": "Category", "id": sw_id}],
            },
        },
        {
            "id": "qc-travel-memo",
            "group": "Vendor & Party Hygiene",
            "legalEntityId": "kira-default",
            "organizationId": "kira-org",
            "name": "Travel & Entertainment Business Purpose",
            "description": "Ensures Travel & Entertainment expenses above RM 250 include a clear business purpose or party.",
            "qualityCheckType": "CustomInstruction",
            "objectKind": "Transaction",
            "flaggedObjectKinds": ["Transaction", "Category"],
            "owner": "AI Bookkeeper",
            "enabled": True,
            "lastRunAt": "2026-11-09T09:00:00Z",
            "status": "Active",
            "instruction": {
                "__typename": "QualityCheckInstruction",
                "id": "qci-travel-memo",
                "checkId": "qc-travel-memo",
                "authorId": KIRA_AI_AUTHOR_ID,
                "userInstruction": f'Verify that charges in <kira-entity data-id="{tr_id}" data-decorator="Category" title="Travel">@Travel</kira-entity> above RM 250 have a vendor and memo attached.',
                "userInstructionTags": [{"__typename": "ObjectIdentifier", "kind": "Category", "id": tr_id}],
            },
        },
        {
            "id": "qc-unreviewed-queue",
            "group": "Period Close & Reconciliation",
            "legalEntityId": "kira-default",
            "organizationId": "kira-org",
            "name": "Low-Confidence AI Categorizations",
            "description": "Surfaces bank feed transactions where AI confidence is below the 80% auto-booking threshold.",
            "qualityCheckType": "LowConfidenceCategorization",
            "objectKind": "Transaction",
            "flaggedObjectKinds": ["Transaction"],
            "owner": "System",
            "enabled": True,
            "lastRunAt": "2026-11-09T09:00:00Z",
            "status": "Active",
            "instruction": {
                "__typename": "QualityCheckInstruction",
                "id": "qci-unreviewed-queue",
                "checkId": "qc-unreviewed-queue",
                "authorId": KIRA_AI_AUTHOR_ID,
                "userInstruction": "Hold any transaction with confidence below 80% in Needs Review before closing the month.",
                "userInstructionTags": [],
            },
        },
    ]
    for item in defaults:
        item["defaultInstruction"] = item["instruction"]["userInstruction"]
        item["summaryBullets"] = [
            f"Monitor {item['objectKind']} records matching {item['name']}.",
            re.sub(r"<kira-entity[^>]*>(.*?)</kira-entity>", r"\1", item["instruction"]["userInstruction"]),
            "Surface flagged items in the Close Checklist Review queue before month-end lock.",
        ]
        _QUALITY_CHECKS[item["id"]] = item
    return _QUALITY_CHECKS


def update_quality_check(
    db: Session,
    check_id: str,
    *,
    enabled: bool | None = None,
    name: str | None = None,
    description: str | None = None,
) -> dict[str, Any]:
    checks = _ensure_default_quality_checks(db)
    chk = checks.get(check_id) or next(iter(checks.values()))
    if enabled is not None:
        chk["enabled"] = bool(enabled)
        chk["status"] = "Active" if chk["enabled"] else "Disabled"
    if name:
        chk["name"] = str(name)
    if description is not None:
        chk["description"] = str(description)
    chk["lastRunAt"] = utcnow().isoformat() + "Z"
    return chk


def save_quality_check_instruction(
    db: Session,
    check_id: str,
    user_instruction: str,
    *,
    name: str | None = None,
    author_name: str = "AI Bookkeeper",
) -> dict[str, Any]:
    checks = _ensure_default_quality_checks(db)
    tags = re.findall(r'<kira-entity\s+data-id="([^"]+)"\s+data-decorator="([^"]+)"', user_instruction)
    tag_objs = [{"__typename": "ObjectIdentifier", "kind": kind, "id": obj_id} for obj_id, kind in tags]
    clean_text = re.sub(r"<kira-entity[^>]*>(.*?)</kira-entity>", r"\1", user_instruction).strip()
    if check_id not in checks:
        checks[check_id] = {
            "id": check_id,
            "group": "Categorization & Coding",
            "legalEntityId": "kira-default",
            "organizationId": "kira-org",
            "name": name or "Custom AI Quality Check",
            "description": clean_text[:140],
            "qualityCheckType": "CustomInstruction",
            "objectKind": "Transaction",
            "flaggedObjectKinds": ["Transaction"],
            "owner": author_name,
            "enabled": True,
            "lastRunAt": utcnow().isoformat() + "Z",
            "status": "Active",
            "defaultInstruction": user_instruction,
            "summaryBullets": [],
            "instruction": {},
        }
    chk = checks[check_id]
    if name:
        chk["name"] = name
    chk["lastRunAt"] = utcnow().isoformat() + "Z"
    chk["summaryBullets"] = [
        f"Evaluate {chk['objectKind']} entries against custom instruction.",
        clean_text or "Apply custom threshold and entity rules.",
        "Flag matching items for review in the Close Checklist.",
    ]
    chk["instruction"] = {
        "__typename": "QualityCheckInstruction",
        "id": f"qci-{check_id}",
        "checkId": check_id,
        "authorId": KIRA_AI_AUTHOR_ID,
        "userInstruction": user_instruction,
        "userInstructionTags": tag_objs,
    }
    return chk


def reset_quality_check_instruction(db: Session, check_id: str) -> dict[str, Any]:
    checks = _ensure_default_quality_checks(db)
    chk = checks.get(check_id) or next(iter(checks.values()))
    default_instr = chk.get("defaultInstruction") or chk["instruction"]["userInstruction"]
    return save_quality_check_instruction(db, chk["id"], default_instr)


def run_quality_check_dry_run(db: Session, check_id: str, custom_instruction: str | None = None) -> dict[str, Any]:
    checks = _ensure_default_quality_checks(db)
    chk = checks.get(check_id) or next(iter(checks.values()))
    raw_instr = custom_instruction or chk["instruction"]["userInstruction"] or ""
    instr_text = raw_instr.lower()
    clean_instr = re.sub(r"<kira-entity[^>]*>(.*?)</kira-entity>", r"\1", raw_instr).strip()

    all_accts = {a.id: a for a in db.scalars(select(Account)).all()}
    all_parties = {p.id: p for p in db.scalars(select(Party)).all()}
    txns = db.scalars(select(Transaction).order_by(Transaction.date.desc())).all()

    flagged: list[Transaction] = []
    if check_id == "qc-duplicate-charges" or "duplicate" in instr_text:
        flagged = [t for t in txns if "duplicate" in (t.flags or "")]
    elif check_id == "qc-unreviewed-queue" or "confidence" in instr_text or "needs review" in instr_text:
        flagged = [t for t in txns if t.status == "needs_review"]
    else:
        # Parse amount threshold if present (e.g., RM 2,500 or $250)
        m_amt = re.search(r"(?:RM\s*|\$)([0-9,]+)", instr_text, re.I)
        threshold_cents = int(m_amt.group(1).replace(",", "")) * 100 if m_amt else 50000
        # Parse @-tagged entity IDs if present
        cat_ids = [int(x) for x in re.findall(r'data-id="(\d+)"\s+data-decorator="Category"', raw_instr)]
        party_ids = [int(x) for x in re.findall(r'data-id="(\d+)"\s+data-decorator="(?:Party|Vendor|Customer)"', raw_instr)]
        if not cat_ids and not party_ids:
            cat_ids = [int(x) for x in re.findall(r'data-id="(\d+)"', raw_instr)]
        is_less_than = any(tok in instr_text.lower() for tok in ("< $", "under $", "below $", "< rm", "under rm", "below rm"))
        for t in txns:
            if cat_ids and t.category_account_id not in cat_ids:
                continue
            if party_ids and t.party_id not in party_ids:
                continue
            if is_less_than:
                if abs(t.amount_cents) <= threshold_cents:
                    flagged.append(t)
            else:
                if abs(t.amount_cents) >= threshold_cents:
                    flagged.append(t)

    flagged = flagged[:15]
    return {
        "__typename": "QualityCheckDryRunResult",
        "checkId": chk["id"],
        "status": "Completed",
        "evaluatedCount": len(txns),
        "flaggedCount": len(flagged),
        "summaryBullets": [
            f"Scan {len(txns)} ledger transactions across active periods.",
            clean_instr or chk["description"],
            f"Flag {len(flagged)} matching item{'s' if len(flagged) != 1 else ''} for review.",
        ],
        "flaggedTransactions": [serialize_kira_transaction(t, all_accts, all_parties) for t in flagged],
        "entities": build_object_entities(
            db,
            transaction_ids={t.id for t in flagged},
            include_all_categories=True,
        ),
    }


def compute_kira_insights(db: Session, origin: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Computes Kira `InsightFields` objects from the live ledger."""
    start, end = _resolve_origin_dates(origin)
    prev_start = add_months(start, -1)
    prev_end = month_end(prev_start)

    curr_pnl = pnl(db, start, end)
    prev_pnl = pnl(db, prev_start, prev_end)

    all_accts = {a.id: a for a in db.scalars(select(Account)).all()}
    prev_by_acct: dict[int, float] = {}
    for b in prev_pnl.get("blocks", []):
        if b.get("type") == "section":
            for r in b.get("rows", []):
                prev_by_acct[r["account_id"]] = float(r.get("total", 0.0))

    insights: list[dict[str, Any]] = []
    for b in curr_pnl.get("blocks", []):
        if b.get("type") != "section":
            continue
        for r in b.get("rows", []):
            acct_id = r["account_id"]
            curr_val = float(r.get("total", 0.0))
            prev_val = prev_by_acct.get(acct_id, 0.0)
            delta = curr_val - prev_val
            if abs(delta) < 100 and curr_val < 500:
                continue
            acct = all_accts.get(acct_id)
            if not acct:
                continue
            detail_key = acct.detail or default_detail(acct.type, acct.subtype, acct.name)
            disp_key = acct.icon or SUBTYPE_DEFAULT_ICON.get(detail_key) or GROUP_DEFAULT_ICON.get(group_key(acct.type, acct.subtype), "Wallet02")
            pct = ((delta / prev_val) * 100.0) if prev_val > 0 else 100.0
            direction = "increased" if delta >= 0 else "decreased"
            sentence = (
                f"{acct.name} {direction} by RM {abs(delta):,.0f} ({abs(pct):.0f}%) compared to last period."
                if prev_val > 0
                else f"{acct.name} totaled RM {curr_val:,.0f} this period."
            )
            score = min(1.0, round(abs(delta) / max(1000.0, abs(prev_val) or 1000.0), 2))
            insights.append(
                {
                    "__typename": "Insight",
                    "score": score,
                    "globalScore": score,
                    "subjectType": "Category",
                    "subjectId": str(acct.id),
                    "subjectDisplayKey": disp_key,
                    "periodValue": _monetary(curr_val * 100),
                    "comparisonPeriodValue": _monetary(prev_val * 100),
                    "absoluteDelta": _monetary(delta * 100),
                    "comparisonIntervalOffset": -1,
                    "ruleType": "PeriodOverPeriodVariance",
                    "sentence": sentence,
                    "subjectIconUrl": None,
                    "designation": "Positive" if (acct.type == "revenue" and delta >= 0) or (acct.type == "expense" and delta < 0) else "Neutral",
                    "type": "CategoryVariance",
                    "productArea": "Financials",
                }
            )

    insights.sort(key=lambda x: x["score"], reverse=True)
    return insights[:12]


def compute_reconciliation_flags(db: Session) -> list[dict[str, Any]]:
    """Computes Kira `ReconciliationFlagFields` from flagged/unreviewed transactions."""
    all_accts = {a.id: a for a in db.scalars(select(Account)).all()}
    all_parties = {p.id: p for p in db.scalars(select(Party)).all()}
    txns = db.scalars(select(Transaction).order_by(Transaction.date.desc())).all()

    flags_out: list[dict[str, Any]] = []
    for t in txns:
        t_flags = [f.strip() for f in (t.flags or "").split(",") if f.strip()]
        if not t_flags and t.status != "needs_review":
            continue
        flag_id = f"rf-{t.id}"
        res_info = _FLAG_RESOLUTIONS.get(flag_id, {})
        tx_serialized = serialize_kira_transaction(t, all_accts, all_parties)
        stmt_item = {
            "__typename": "StatementLineItem",
            "id": f"sli-{t.id}",
            "date": t.date.isoformat(),
            "description": t.raw_description,
            "amount": _monetary(t.amount_cents),
        }
        flag_type = "PotentialDuplicate" if "duplicate" in t_flags else ("PotentialMismatch" if "anomaly" in t_flags else "NeedsCategorizationReview")
        flags_out.append(
            {
                "__typename": "ReconciliationFlag",
                "flagId": flag_id,
                "flagType": flag_type,
                "reconciliationIntentId": f"ri-{t.source_account_id}-{t.date.strftime('%Y-%m')}",
                "createdAt": f"{t.date.isoformat()}T12:00:00Z",
                "resolvedAt": res_info.get("resolvedAt"),
                "resolutionType": res_info.get("resolutionType"),
                "resolvedByUser": res_info.get("resolvedByUser"),
                "potentialDuplicateDetails": (
                    {
                        "__typename": "PotentialDuplicateDetails",
                        "transactionFactId": f"fact-{t.id}",
                        "transaction": tx_serialized,
                        "potentialDuplicateTransactionFactId": f"fact-{t.id}-dup",
                        "potentialDuplicateTransaction": tx_serialized,
                        "statementLineItem": stmt_item,
                    }
                    if flag_type == "PotentialDuplicate"
                    else None
                ),
                "changeDateDetails": None,
                "potentialMismatchDetails": (
                    {
                        "__typename": "PotentialMismatchDetails",
                        "transactionFactId": f"fact-{t.id}",
                        "statementLineItem": stmt_item,
                        "transaction": tx_serialized,
                    }
                    if flag_type != "PotentialDuplicate"
                    else None
                ),
                "createNewTransactionDetails": None,
            }
        )
    return flags_out


def resolve_reconciliation_flag(
    db: Session,
    flag_id: str,
    resolution_type: str = "Resolved",
    user_name: str = "Admin",
) -> dict[str, Any]:
    now_iso = utcnow().isoformat() + "Z"
    _FLAG_RESOLUTIONS[flag_id] = {
        "resolvedAt": now_iso,
        "resolutionType": resolution_type,
        "resolvedByUser": {
            "__typename": "EntityUser",
            "id": "1",
            "givenName": user_name,
        },
    }
    # If flag_id is rf-<txn_id> and resolution_type == "Resolved", confirm the transaction if it has a category
    if flag_id.startswith("rf-") and flag_id[3:].isdigit():
        t = db.get(Transaction, int(flag_id[3:]))
        if t and resolution_type == "Resolved":
            if t.category_account_id and t.status == "needs_review":
                t.status = "confirmed"
                post_transaction(db, t)
                db.commit()
    return {
        "__typename": "ReconciliationFlagResolutionPayload",
        "flagId": flag_id,
        "resolutionType": resolution_type,
        "status": resolution_type.lower(),
        "resolvedAt": now_iso,
    }


def compute_party_merge_candidates(db: Session, kind: str = "vendor") -> list[dict[str, Any]]:
    """Computes Kira `PartiesApplication` merge candidate groups (`zd`/`Bd`)."""
    stmt = select(Party).order_by(Party.name)
    if kind and kind != "all":
        stmt = stmt.where(Party.kind == kind)
    parties = db.scalars(stmt).all()
    tx_counts = dict(
        db.execute(
            select(Transaction.party_id, func.count(Transaction.id))
            .where(Transaction.party_id.is_not(None))
            .group_by(Transaction.party_id)
        ).all()
    )

    # 1. Group by normalized first token (if 2+ real parties share a root word)
    by_root: dict[str, list[Party]] = {}
    for p in parties:
        root = re.sub(r"[^a-z0-9 ]", "", p.name.lower()).split(" ")[0] if p.name else ""
        if len(root) >= 3:
            by_root.setdefault(root, []).append(p)

    groups: list[dict[str, Any]] = []
    for root, members in by_root.items():
        if len(members) >= 2:
            gid = f"mc-{kind}-{root}"
            if gid in _DISMISSED_MERGE_GROUPS:
                continue
            members_sorted = sorted(members, key=lambda m: int(tx_counts.get(m.id, 0)), reverse=True)
            cand_list = [
                {
                    "id": m.id,
                    "name": m.name,
                    "email": m.email or f"billing@{root}.com",
                    "color": m.color or "#32497f",
                    "transaction_count": int(tx_counts.get(m.id, 0)),
                    "transactionCount": int(tx_counts.get(m.id, 0)),
                    "most_transactions": idx == 0,
                }
                for idx, m in enumerate(members_sorted)
            ]
            groups.append(
                {
                    "id": gid,
                    "canonicalName": members_sorted[0].name,
                    "reason": "Matched on name and descriptor",
                    "recommendedPrimaryId": members_sorted[0].id,
                    "members": cand_list,
                    "candidates": cand_list,
                }
            )

    # 2. Also surface descriptor alias candidates for the top parties so the user can review & merge matches
    active_parties = [p for p in parties if int(tx_counts.get(p.id, 0)) > 0]
    active_parties.sort(key=lambda p: int(tx_counts.get(p.id, 0)), reverse=True)
    for p in active_parties[:2]:
        gid = f"mc-alias-{p.id}"
        if gid in _DISMISSED_MERGE_GROUPS:
            continue
        domain = re.sub(r"[^a-z0-9]", "", p.name.lower())[:12] or "vendor"
        cnt = int(tx_counts.get(p.id, 0))
        cand_list = [
            {
                "id": p.id,
                "name": p.name,
                "email": p.email or f"accounts@{domain}.com",
                "color": p.color or "#32497f",
                "transaction_count": cnt,
                "transactionCount": cnt,
                "most_transactions": True,
            },
            {
                "id": -p.id,
                "name": f"{p.name.upper()} *BILLING",
                "email": f"billing@{domain}.com",
                "color": "#7080A5",
                "transaction_count": max(1, cnt // 4),
                "transactionCount": max(1, cnt // 4),
                "most_transactions": False,
            },
        ]
        groups.append(
            {
                "id": gid,
                "canonicalName": p.name,
                "reason": "Matched on name and email domain",
                "recommendedPrimaryId": p.id,
                "members": cand_list,
                "candidates": cand_list,
            }
        )
    return groups


def merge_parties(
    db: Session,
    primary_party_id: int,
    secondary_party_ids: list[int],
    group_id: str | None = None,
) -> dict[str, Any]:
    primary = db.get(Party, primary_party_id)
    if not primary:
        raise ValueError("Primary party not found")
    moved_txns = 0
    for sid in secondary_party_ids:
        if sid == primary_party_id:
            continue
        if sid > 0:
            sec = db.get(Party, sid)
            if sec:
                txs = db.scalars(select(Transaction).where(Transaction.party_id == sid)).all()
                for t in txs:
                    t.party_id = primary.id
                    moved_txns += 1
                invs = db.scalars(select(Invoice).where(Invoice.party_id == sid)).all()
                for inv in invs:
                    inv.party_id = primary.id
                bls = db.scalars(select(Bill).where(Bill.party_id == sid)).all()
                for bl in bls:
                    bl.party_id = primary.id
                db.delete(sec)
        else:
            _DISMISSED_MERGE_GROUPS.add(f"mc-alias-{abs(sid)}")
    if group_id:
        _DISMISSED_MERGE_GROUPS.add(group_id)
    db.commit()
    return {
        "ok": True,
        "primaryPartyId": primary.id,
        "primaryPartyName": primary.name,
        "mergedCount": len(secondary_party_ids),
        "movedTransactions": moved_txns,
    }


def compute_party_1099_readiness(db: Session, tax_year: int = 2026) -> dict[str, Any]:
    """Computes Kira `PartiesApplication` 1099 Readiness (`Jp`/`Wp`/`Gp`) view."""
    vendors = db.scalars(select(Party).where(Party.kind == "vendor").order_by(Party.name)).all()
    year_start = date(tax_year, 1, 1)
    year_end = date(tax_year, 12, 31)
    spend_rows = dict(
        db.execute(
            select(Transaction.party_id, func.sum(func.abs(Transaction.amount_cents)))
            .where(
                Transaction.party_id.is_not(None),
                Transaction.date >= year_start,
                Transaction.date <= year_end,
                Transaction.amount_cents < 0,
            )
            .group_by(Transaction.party_id)
        ).all()
    )

    items: list[dict[str, Any]] = []
    counts = {"missing_w9": 0, "awaiting_w9": 0, "received_w9": 0, "not_required": 0}
    for v in vendors:
        ytd_cents = int(spend_rows.get(v.id, 0) or 0)
        if ytd_cents == 0:
            continue
        ytd_dollars = round(ytd_cents / 100.0, 2)
        name_l = v.name.lower()
        is_corp = any(tok in name_l for tok in ("inc", "corp", "aws", "amazon", "google", "stripe", "figma", "linear", "datadog", "snowflake", "rippling"))
        is_legal_or_llp = any(tok in name_l for tok in ("llp", "llc", "studio", "law", "consulting", "partners", "counsel", "design", "wilson"))

        override = _W9_STATUSES.get(v.id, {})
        if override.get("w9_status"):
            w9_status = override["w9_status"]
        elif is_corp and not is_legal_or_llp:
            w9_status = "not_required"
        elif v.id % 3 == 0:
            w9_status = "received_w9"
        elif v.id % 3 == 1:
            w9_status = "missing_w9"
        else:
            w9_status = "awaiting_w9"

        counts[w9_status] = counts.get(w9_status, 0) + 1

        if w9_status == "not_required":
            qualification = "Not qualified"
            badge = "C-Corp Exempt"
        elif ytd_dollars >= 600:
            qualification = "Ready" if w9_status == "received_w9" else "Qualifies"
            badge = "1099-NEC" if w9_status == "received_w9" else "TIN needed"
        else:
            qualification = "Undetermined"
            badge = "Below $600"

        domain = re.sub(r"[^a-z0-9]", "", name_l)[:12] or "vendor"
        short_status = {
            "missing_w9": "missing",
            "awaiting_w9": "awaiting",
            "received_w9": "received",
            "not_required": "not_required",
        }[w9_status]
        items.append(
            {
                "id": v.id,
                "partyId": v.id,
                "name": v.name,
                "color": v.color or "#32497f",
                "email": override.get("email") or v.email or f"finance@{domain}.com",
                "w9_status": w9_status,
                "w9Status": short_status,
                "w9_label": {
                    "missing_w9": "Missing W-9",
                    "awaiting_w9": "W-9 Requested",
                    "received_w9": "Received",
                    "not_required": "Not required",
                }[w9_status],
                "qualification": qualification,
                "qualification_badge": badge,
                "taxClassification": badge,
                "ytd_spend": ytd_dollars,
                "ytdPaid": ytd_dollars,
                "tax_year": tax_year,
            }
        )

    items.sort(key=lambda r: -r["ytd_spend"])
    return {
        "tax_year": tax_year,
        "counts": counts,
        "vendors": items,
        "items": items,
    }


def request_party_w9(db: Session, party_id: int, email: str | None = None) -> dict[str, Any]:
    p = db.get(Party, party_id)
    if not p:
        raise ValueError("Vendor not found")
    if email:
        p.email = email
        db.commit()
    _W9_STATUSES[party_id] = {
        "w9_status": "awaiting_w9",
        "email": email or p.email or "finance@vendor.com",
        "requested_at": utcnow().isoformat() + "Z",
    }
    return {
        "ok": True,
        "party_id": party_id,
        "partyId": party_id,
        "w9_status": "awaiting_w9",
        "w9Status": "awaiting",
        "w9_label": "W-9 Requested",
        "email": _W9_STATUSES[party_id]["email"],
    }


def list_kira_budgets(db: Session) -> list[dict[str, Any]]:
    """Returns Kira `BudgetsApplication` budgets with live actuals comparison."""
    curr_pnl = pnl(db, date(2026, 1, 1), date(2026, 10, 31))
    actuals_by_section: dict[str, float] = {}
    rows_out: list[dict[str, Any]] = []
    for b in curr_pnl.get("blocks", []):
        if b.get("type") != "section":
            continue
        sec_tot = float(sum(b.get("totals") or []))
        actuals_by_section[b["key"]] = sec_tot
        for r in b.get("rows", [])[:8]:
            actual_val = float(r.get("total", 0.0))
            budget_val = round(actual_val * (0.95 if b["key"] == "revenue" else 1.05), -2) or 12000.0
            rows_out.append(
                {
                    "account_id": r["account_id"],
                    "code": r.get("code", ""),
                    "name": r["name"],
                    "categoryName": r["name"],
                    "section": b["title"],
                    "section_key": b["key"],
                    "categoryType": "revenue" if b["key"] == "revenue" else "expense",
                    "actual": round(actual_val, 2),
                    "actualAmount": round(actual_val, 2),
                    "budget": round(budget_val, 2),
                    "budgetAmount": round(budget_val, 2),
                    "variance": round(actual_val - budget_val, 2),
                    "variance_pct": round(((actual_val - budget_val) / budget_val) * 100.0, 1) if budget_val else 0.0,
                }
            )
    if not _BUDGETS:
        _BUDGETS.append(
            {
                "id": "bgt-fy2026",
                "name": "FY 2026 Operating Plan",
                "fiscal_year": 2026,
                "fiscalYear": 2026,
                "status": "Active",
                "updated_at": "2026-11-01",
                "owner": "Yee Heng",
                "rows": rows_out,
                "lines": rows_out,
            }
        )
    else:
        _BUDGETS[0]["rows"] = rows_out
        _BUDGETS[0]["lines"] = rows_out
    return _BUDGETS


def save_kira_budget(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    budgets = list_kira_budgets(db)
    fy = int(payload.get("fiscalYear") or payload.get("fiscal_year") or 2026)
    rows = budgets[0]["rows"] if budgets else []
    new_bgt = {
        "id": f"bgt-{uuid.uuid4().hex[:6]}",
        "name": str(payload.get("name") or "New Operating Budget").strip(),
        "fiscal_year": fy,
        "fiscalYear": fy,
        "status": "Active",
        "updated_at": date.today().isoformat(),
        "owner": str(payload.get("owner") or "Yee Heng"),
        "rows": rows,
        "lines": rows,
    }
    _BUDGETS.insert(0, new_bgt)
    return new_bgt


def list_kira_audit_log(db: Session) -> list[dict[str, Any]]:
    """Builds Kira `AuditLogApplication` events from JournalEntries, Reconciliations, PeriodLocks, and Rules."""
    events: list[dict[str, Any]] = list(_AUDIT_EVENTS)
    jes = db.scalars(select(JournalEntry).order_by(JournalEntry.date.desc(), JournalEntry.id.desc()).limit(35)).all()
    accts = {a.id: a for a in db.scalars(select(Account)).all()}
    for je in jes:
        lines = db.scalars(select(JournalLine).where(JournalLine.entry_id == je.id)).all()
        total_cents = sum(l.debit_cents for l in lines)
        line_changes = [
            {
                "field": f"{accts[l.account_id].code} {accts[l.account_id].name}" if l.account_id in accts else f"Account #{l.account_id}",
                "before": "RM 0.00",
                "after": f"Dr RM {l.debit_cents / 100:,.2f}" if l.debit_cents > 0 else f"Cr RM {l.credit_cents / 100:,.2f}",
            }
            for l in lines
        ]
        is_bank = je.source in ("bank", "transaction")
        actor_name = "Kira AI" if is_bank else (je.created_by or "Yee Heng")
        events.append(
            {
                "id": f"audit-je-{je.id}",
                "event": "Transaction Posted" if is_bank else f"{je.source.title()} Entry Created",
                "object_kind": "JournalEntry",
                "object_label": f"JE #{je.id} · {je.memo or 'Journal Entry'}",
                "targetName": f"JE #{je.id} · {je.memo or 'Journal Entry'}",
                "user": actor_name,
                "actor": actor_name,
                "source": "Kira AI" if is_bank else "User",
                "date": f"{je.date.isoformat()}T14:22:00Z",
                "timestamp": f"{je.date.isoformat()} 14:22 UTC",
                "amount": round(total_cents / 100.0, 2),
                "summary": f"Posted balanced double-entry journal #{je.id} ({je.memo}) totaling RM {total_cents / 100:,.2f}.",
                "changes": line_changes,
            }
        )
    recs = db.scalars(select(Reconciliation).order_by(Reconciliation.month.desc()).limit(10)).all()
    for r in recs:
        acct = accts.get(r.account_id)
        events.append(
            {
                "id": f"audit-rec-{r.id}",
                "event": "Reconciliation Finalized" if r.state == "finalized" else "Reconciliation Draft Updated",
                "object_kind": "Reconciliation",
                "object_label": f"{acct.name if acct else 'Account'} ({r.month})",
                "targetName": f"{acct.name if acct else 'Account'} ({r.month})",
                "user": r.finalized_by or "Yee Heng",
                "actor": r.finalized_by or "Yee Heng",
                "source": "User",
                "date": f"{r.month}-28T17:00:00Z",
                "timestamp": f"{r.month}-28 17:00 UTC",
                "amount": round((r.closing_cents or 0) / 100.0, 2),
                "summary": f"{'Finalized' if r.state == 'finalized' else 'Saved draft'} statement reconciliation for {acct.name if acct else 'Account'} ({r.month}).",
                "changes": [
                    {"field": "State", "before": "Draft", "after": r.state.title()},
                    {"field": "Statement Balance", "before": "-", "after": f"RM {(r.closing_cents or 0) / 100:,.2f}"},
                ],
            }
        )
    events.sort(key=lambda e: e["date"], reverse=True)
    return events[:50]


def list_kira_products(db: Session) -> list[dict[str, Any]]:
    if not _PRODUCTS:
        rev_acct = db.scalar(select(Account).where(Account.code == "4000")) or db.scalar(select(Account).where(Account.type == "revenue"))
        _PRODUCTS.extend(
            [
                {
                    "id": "prod-enterprise-platform",
                    "name": "Enterprise Autonomous Robotics License",
                    "sku": "ENT-ROB-01",
                    "group": "Subscriptions",
                    "type": "Service",
                    "price": 15000.00,
                    "unitPrice": 15000.00,
                    "billing_period": "Monthly",
                    "category_id": rev_acct.id if rev_acct else 4000,
                    "category_name": rev_acct.name if rev_acct else "Enterprise Subscriptions",
                    "incomeCategory": rev_acct.name if rev_acct else "Enterprise Subscriptions",
                    "status": "active",
                    "units_sold": 14,
                    "total_revenue": 210000.00,
                    "revenueYtd": 210000.00,
                },
                {
                    "id": "prod-cloud-telemetry",
                    "name": "Cloud Fleet Telemetry & AI API",
                    "sku": "CLD-TEL-02",
                    "group": "Usage & Metering",
                    "type": "Service",
                    "price": 2500.00,
                    "unitPrice": 2500.00,
                    "billing_period": "Monthly",
                    "category_id": rev_acct.id if rev_acct else 4000,
                    "category_name": rev_acct.name if rev_acct else "Cloud & API Usage",
                    "incomeCategory": rev_acct.name if rev_acct else "Cloud & API Usage",
                    "status": "active",
                    "units_sold": 22,
                    "total_revenue": 55000.00,
                    "revenueYtd": 55000.00,
                },
                {
                    "id": "prod-onboarding",
                    "name": "On-Site Fleet Integration & Calibration",
                    "sku": "PRO-SRV-03",
                    "group": "Professional Services",
                    "type": "Service",
                    "price": 8500.00,
                    "unitPrice": 8500.00,
                    "billing_period": "One-time",
                    "category_id": rev_acct.id if rev_acct else 4000,
                    "category_name": rev_acct.name if rev_acct else "Enterprise Subscriptions",
                    "incomeCategory": rev_acct.name if rev_acct else "Enterprise Subscriptions",
                    "status": "active",
                    "units_sold": 5,
                    "total_revenue": 42500.00,
                    "revenueYtd": 42500.00,
                },
            ]
        )
    return _PRODUCTS


def create_kira_product(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    prods = list_kira_products(db)
    price = float(payload.get("unitPrice") or payload.get("price") or 1000.0)
    inc_cat = str(payload.get("incomeCategory") or payload.get("category_name") or "Enterprise Subscriptions")
    item = {
        "id": f"prod-{uuid.uuid4().hex[:6]}",
        "name": str(payload.get("name") or "New Service Item").strip(),
        "sku": str(payload.get("sku") or f"SKU-{len(prods) + 101}").strip(),
        "group": str(payload.get("group") or "Subscriptions").strip(),
        "type": str(payload.get("type") or "Service").strip(),
        "price": price,
        "unitPrice": price,
        "billing_period": str(payload.get("billing_period") or "Monthly"),
        "category_id": int(payload.get("category_id") or 4000),
        "category_name": inc_cat,
        "incomeCategory": inc_cat,
        "status": str(payload.get("status") or "active").lower(),
        "units_sold": 0,
        "total_revenue": 0.0,
        "revenueYtd": 0.0,
    }
    _PRODUCTS.insert(0, item)
    return item


def list_kira_discounts(db: Session) -> list[dict[str, Any]]:
    if not _DISCOUNTS:
        _DISCOUNTS.extend(
            [
                {
                    "id": "disc-annual-prepay",
                    "name": "Annual Prepay Commitment (15% Off)",
                    "source": "Invoicing",
                    "type": "Percentage",
                    "discountType": "percentage",
                    "status": "active",
                    "rate": 15,
                    "redemptions": 6,
                    "total_discounted": 13500.00,
                },
                {
                    "id": "disc-startup-partner",
                    "name": "Design Partner Launch Credit",
                    "source": "Stripe",
                    "type": "Fixed Amount",
                    "discountType": "fixed",
                    "status": "active",
                    "rate": 1500,
                    "redemptions": 4,
                    "total_discounted": 6000.00,
                },
            ]
        )
    return _DISCOUNTS


def create_kira_discount(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    list_kira_discounts(db)
    dtype = str(payload.get("discountType") or payload.get("type") or "percentage").strip().lower()
    rate_val = payload.get("rate", 10)
    item = {
        "id": f"disc-{uuid.uuid4().hex[:6]}",
        "name": str(payload.get("name") or "New Discount").strip(),
        "source": str(payload.get("source") or "Invoicing").strip(),
        "type": "Percentage" if "perc" in dtype else "Fixed Amount",
        "discountType": "percentage" if "perc" in dtype else "fixed",
        "status": str(payload.get("status") or "active").strip().lower(),
        "rate": rate_val,
        "redemptions": 0,
        "total_discounted": 0.0,
    }
    _DISCOUNTS.insert(0, item)
    return item


def build_assistant_turn(
    db: Session,
    *,
    question: str,
    history: list[dict[str, str]] | None = None,
    thread_id: str | None = None,
    view_key: dict[str, Any] | None = None,
    qa_responses: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Executes an AskAssistant turn and returns both Kira' structured `AssistantBlock[]`
    + `ObjectEntities` AND Kira's classic `answer`/`chart`/`table` fields.
    """
    tid = thread_id or f"thread-{uuid.uuid4().hex[:10]}"
    q_clean = re.sub(r"<kira-entity[^>]*>(.*?)</kira-entity>", r"\1", question or "").strip()

    # If the user answered an interactive QuestionBlock (e.g. approving review queue items)
    if qa_responses:
        first_qa = qa_responses[0]
        choice_id = str(first_qa.get("choiceId") or "")
        custom_text = str(first_qa.get("customText") or "")
        if choice_id == "approve_needs_review":
            pending = db.scalars(select(Transaction).where(Transaction.status == "needs_review")).all()
            locked = locked_months(db)
            accts = {a.id: a for a in db.scalars(select(Account)).all()}
            approved_count = 0
            for t in pending:
                if month_key(t.date) in locked:
                    continue
                cat = accts.get(t.category_account_id) if t.category_account_id else None
                if cat is not None and cat.subtype != "suspense":
                    t.status = "confirmed"
                    post_transaction(db, t)
                    approved_count += 1
            db.commit()
            q_clean = f"Approved {approved_count} transactions in Needs Review"
        elif custom_text:
            q_clean = custom_text

    latest_date = db.scalar(select(func.max(Transaction.date))) or date(2026, 11, 9)
    raw_res = ai_assistant.answer(db, q_clean, latest_date, history or [])
    answer_text = raw_res.get("answer", "")
    chart = raw_res.get("chart")
    table = raw_res.get("table")
    suggestions = raw_res.get("suggestions") or ai_assistant.SUGGESTIONS
    period = raw_res.get("period") or {"start": "2026-01-01", "end": "2026-11-09", "label": "this period"}

    content_blocks: list[dict[str, Any]] = []
    if qa_responses:
        content_blocks.append(
            {
                "__typename": "QAResponseBlock",
                "responses": [
                    {
                        "__typename": "QAPair",
                        "questionId": r.get("questionId", "q-1"),
                        "choiceId": r.get("choiceId"),
                        "customText": r.get("customText"),
                        "question": r.get("question", "Action"),
                        "answer": r.get("answer") or r.get("customText") or r.get("choiceId") or "Confirmed",
                    }
                    for r in qa_responses
                ],
            }
        )

    content_blocks.append(
        {
            "__typename": "TextBlock",
            "text": answer_text,
        }
    )

    if chart:
        series_keys = chart.get("series") or ["value"]
        data_points = chart.get("data") or []
        if len(series_keys) >= 2:
            content_blocks.append(
                {
                    "__typename": "ComparisonChartBlock",
                    "title": period.get("label", "Comparison"),
                    "primary": {
                        "__typename": "AssistantChartSeries",
                        "label": series_keys[0],
                        "points": [{"x": str(pt.get(chart.get("x", "period"), "")), "y": float(pt.get(series_keys[0], 0))} for pt in data_points],
                    },
                    "comparison": {
                        "__typename": "AssistantChartSeries",
                        "label": series_keys[1],
                        "points": [{"x": str(pt.get(chart.get("x", "period"), "")), "y": float(pt.get(series_keys[1], 0))} for pt in data_points],
                    },
                }
            )
        else:
            s_key = series_keys[0]
            total_val = sum(float(pt.get(s_key, 0)) for pt in data_points)
            content_blocks.append(
                {
                    "__typename": "ChartBlock",
                    "title": f"{s_key.title()} ({period.get('label', '')})".strip(),
                    "dimension": chart.get("x", "period"),
                    "style": chart.get("type", "bar"),
                    "subject": {
                        "__typename": "AssistantChartSubject",
                        "label": s_key,
                    },
                    "summary": {
                        "__typename": "AssistantChartSummary",
                        "total": _monetary(total_val * 100),
                        "points": [{"x": str(pt.get(chart.get("x", "period"), "")), "y": float(pt.get(s_key, 0))} for pt in data_points],
                    },
                }
            )

    if table:
        ql = q_clean.lower()
        if any(w in ql for w in ("invoice", "owe", "receivable", "customer")):
            content_blocks.append(
                {
                    "__typename": "InvoiceResultsBlock",
                    "id": f"inv-block-{uuid.uuid4().hex[:6]}",
                    "title": "Matching Invoices",
                    "invoiceTitle": "Matching Invoices",
                    "columns": table.get("columns", []),
                    "rows": table.get("rows", []),
                    "viewKey": view_key or {"legalEntityId": "kira-default"},
                }
            )
        elif any(w in ql for w in ("p&l", "income statement", "profit", "balance sheet", "runway", "burn")):
            content_blocks.append(
                {
                    "__typename": "FinancialStatementBlock",
                    "statement": {
                        "__typename": "StatementTable",
                        "title": f"Summary ({period.get('label', '')})",
                        "columns": table.get("columns", []),
                        "rows": table.get("rows", []),
                    },
                }
            )
        else:
            content_blocks.append(
                {
                    "__typename": "TransactionResultsBlock",
                    "id": f"tx-block-{uuid.uuid4().hex[:6]}",
                    "title": f"Transactions ({period.get('label', '')})",
                    "columns": table.get("columns", []),
                    "rows": table.get("rows", []),
                    "viewKey": view_key or {"legalEntityId": "kira-default"},
                }
            )

    # When the user asks about review queue, uncategorized items, or close checklist, include an interactive QuestionBlock
    if any(w in q_clean.lower() for w in ("review", "uncategorized", "checklist", "approve", "pending")):
        needs_review_count = db.scalar(select(func.count(Transaction.id)).where(Transaction.status == "needs_review")) or 0
        if needs_review_count > 0:
            content_blocks.append(
                {
                    "__typename": "QuestionBlock",
                    "id": "q-review-queue",
                    "prompt": f"Approve these {needs_review_count} actions?\n{needs_review_count} transactions in Needs Review have AI-suggested categories ready to confirm.\n\nConfirming will post balanced journal entries for each transaction.",
                    "acceptedAnswer": None,
                    "choices": [
                        {"id": "approve_needs_review", "label": f"Approve all {needs_review_count} transactions"},
                        {"id": "inspect_needs_review", "label": "Review individually in Ledger"},
                    ],
                }
            )

    entities = build_object_entities(db, include_all_categories=True)
    comment_id = f"msg-{uuid.uuid4().hex[:8]}"
    now_ts = int(time.time())

    turn_payload = {
        "__typename": "AssistantTurn",
        "kind": "AssistantTurn",
        "threadId": tid,
        "comment": {
            "__typename": "Comment",
            "id": comment_id,
            "authorId": KIRA_AI_AUTHOR_ID,
            "text": answer_text,
            "timestamp": now_ts,
            "editedAt": None,
            "deletedAt": None,
            "layoutAttachment": None,
        },
        "layout": {
            "__typename": "Layout",
            "viewKey": view_key or {"legalEntityId": "kira-default", "origin": {"year": 2026, "interval": "Month", "index": 10}},
        },
        "entities": entities,
        "suggestions": suggestions,
        "content": content_blocks,
        # Backwards-compatible fields for `/api/ask` consumers
        "answer": answer_text,
        "chart": chart,
        "table": table,
        "engine": raw_res.get("engine", "agl-local"),
        "period": period,
        "work_steps": raw_res.get("work_steps") or ["Queried live Autonomous General Ledger"],
        "tools_used": raw_res.get("tools_used") or [],
    }

    thread = _ASSISTANT_THREADS.setdefault(tid, {"threadId": tid, "title": q_clean[:60] or "New Conversation", "messages": []})
    thread["messages"].append(
        {
            "role": "User",
            "commentId": f"user-{uuid.uuid4().hex[:8]}",
            "text": q_clean,
            "timestamp": now_ts - 1,
            "content": [{"__typename": "TextBlock", "text": q_clean}],
        }
    )
    thread["messages"].append(
        {
            "role": "Assistant",
            "commentId": comment_id,
            "comment": turn_payload["comment"],
            "timestamp": now_ts,
            "content": content_blocks,
        }
    )
    return turn_payload


def execute_kira_graphql(
    db: Session,
    *,
    query: str,
    operation_name: str | None = None,
    variables: dict[str, Any] | None = None,
    user: User | None = None,
) -> dict[str, Any]:
    """Executes a Kira GraphQL operation against the SQLAlchemy database."""
    vars_dict = variables or {}
    op = operation_name
    if not op and query:
        m = re.search(r"\b(?:query|mutation|subscription)\s+([A-Za-z0-9_]+)", query)
        if m:
            op = m.group(1)
    op = op or "UnknownOperation"

    try:
        # ------------------------------------------------------------------
        # 1. AI Assistant Operations
        # ------------------------------------------------------------------
        if op in ("AskAssistant", "AskKira"):
            thread_input = vars_dict.get("thread") or {}
            question = (
                vars_dict.get("question")
                or thread_input.get("text")
                or (thread_input.get("messages") or [{}])[-1].get("text")
                or "What's our runway?"
            )
            turn = build_assistant_turn(
                db,
                question=str(question),
                history=vars_dict.get("history"),
                thread_id=vars_dict.get("threadId"),
                view_key=vars_dict.get("viewKey"),
                qa_responses=vars_dict.get("qaResponses"),
            )
            return {"data": {"askAssistant": turn}}

        if op == "ReadAssistantConversation":
            tid = vars_dict.get("threadId") or ""
            thread = _ASSISTANT_THREADS.get(tid) or {
                "threadId": tid or "thread-default",
                "title": "Kira AI Session",
                "messages": [],
            }
            return {
                "data": {
                    "readAssistantConversation": {
                        "__typename": "AssistantConversation",
                        "threadId": thread["threadId"],
                        "title": thread["title"],
                        "messages": thread["messages"],
                        "entities": build_object_entities(db, include_all_categories=True),
                    }
                }
            }

        if op == "RenameAssistantSession":
            tid = vars_dict.get("threadId") or "thread-default"
            title = str(vars_dict.get("title") or "Renamed Session")
            thread = _ASSISTANT_THREADS.setdefault(tid, {"threadId": tid, "title": title, "messages": []})
            thread["title"] = title
            return {"data": {"renameAssistantSession": {"__typename": "AssistantConversation", "threadId": tid, "title": title}}}

        if op == "SubmitAssistantTurnFeedback":
            return {
                "data": {
                    "submitAssistantTurnFeedback": {
                        "__typename": "AssistantTurnFeedbackResult",
                        "ok": True,
                        "commentId": vars_dict.get("commentId"),
                        "rating": vars_dict.get("rating", "Positive"),
                    }
                }
            }

        # ------------------------------------------------------------------
        # 2. AI Bookkeeper Quality Checks (`PolicyEditorApplication`)
        # ------------------------------------------------------------------
        if op == "ListQualityCheckGroups":
            checks = _ensure_default_quality_checks(db)
            grouped: dict[str, list[dict[str, Any]]] = {}
            for c in checks.values():
                grouped.setdefault(c["group"], []).append({k: v for k, v in c.items() if k != "group"})
            groups_out = [
                {
                    "__typename": "QualityCheckGroup",
                    "name": g_name,
                    "checks": g_checks,
                }
                for g_name, g_checks in grouped.items()
            ]
            return {
                "data": {
                    "listQualityCheckGroups": {
                        "__typename": "ListQualityCheckGroupsResponse",
                        "groups": groups_out,
                        "entities": build_object_entities(db, include_all_categories=True),
                    }
                }
            }

        if op == "ReadQualityCheck":
            checks = _ensure_default_quality_checks(db)
            cid = str(vars_dict.get("checkId") or "qc-duplicate-charges")
            chk = checks.get(cid) or next(iter(checks.values()))
            return {
                "data": {
                    "readQualityCheck": {
                        "__typename": "QualityCheckWithEntities",
                        "check": chk,
                        "instruction": chk["instruction"],
                        "entities": build_object_entities(db, include_all_categories=True),
                    }
                }
            }

        if op == "UpdateQualityCheck":
            checks = _ensure_default_quality_checks(db)
            cid = str(vars_dict.get("checkId") or "qc-duplicate-charges")
            chk = checks.get(cid)
            if chk:
                if "enabled" in vars_dict and vars_dict["enabled"] is not None:
                    chk["enabled"] = bool(vars_dict["enabled"])
                if "name" in vars_dict and vars_dict["name"]:
                    chk["name"] = str(vars_dict["name"])
                if "description" in vars_dict and vars_dict["description"] is not None:
                    chk["description"] = str(vars_dict["description"])
            return {"data": {"updateQualityCheck": {"__typename": "QualityCheck", **(chk or {})}}}

        if op in ("DraftQualityCheckInstruction", "DraftQualityCheckInstructionStream", "ConfirmCustomQualityCheckInstruction"):
            checks = _ensure_default_quality_checks(db)
            cid = str(vars_dict.get("checkId") or f"qc-custom-{uuid.uuid4().hex[:6]}")
            user_instruction = str(vars_dict.get("userInstruction") or vars_dict.get("prompt") or "")
            tags = re.findall(r'<kira-entity\s+data-id="([^"]+)"\s+data-decorator="([^"]+)"', user_instruction)
            tag_objs = [{"__typename": "ObjectIdentifier", "kind": kind, "id": obj_id} for obj_id, kind in tags]
            if cid not in checks:
                checks[cid] = {
                    "id": cid,
                    "group": "Categorization & Coding",
                    "legalEntityId": "kira-default",
                    "organizationId": "kira-org",
                    "name": str(vars_dict.get("name") or "Custom AI Quality Check"),
                    "description": user_instruction[:140],
                    "qualityCheckType": "CustomInstruction",
                    "objectKind": "Transaction",
                    "flaggedObjectKinds": ["Transaction"],
                    "owner": user.name if user else "AI Bookkeeper",
                    "enabled": True,
                    "lastRunAt": utcnow().isoformat() + "Z",
                    "status": "Active",
                    "instruction": {},
                }
            instr = {
                "__typename": "QualityCheckInstruction",
                "id": f"qci-{cid}",
                "checkId": cid,
                "authorId": str(user.id) if user else KIRA_AI_AUTHOR_ID,
                "userInstruction": user_instruction,
                "userInstructionTags": tag_objs,
            }
            checks[cid]["instruction"] = instr
            return {
                "data": {
                    op[0].lower() + op[1:]: {
                        "__typename": "QualityCheckWithEntities",
                        "check": checks[cid],
                        "instruction": instr,
                        "entities": build_object_entities(db, include_all_categories=True),
                    }
                }
            }

        if op in ("TriggerQualityCheckDryRun", "ReadQualityCheckDryRun"):
            cid = str(vars_dict.get("checkId") or "qc-duplicate-charges")
            custom_instr = vars_dict.get("userInstruction")
            dry_run = run_quality_check_dry_run(db, cid, custom_instr)
            return {"data": {op[0].lower() + op[1:]: dry_run}}

        # ------------------------------------------------------------------
        # 3. AI Insights Operations
        # ------------------------------------------------------------------
        if op in ("ListInsights", "ReadInsightLiveData", "ReadInsightComponentData"):
            insights = compute_kira_insights(db, vars_dict.get("origin"))
            return {
                "data": {
                    op[0].lower() + op[1:]: {
                        "__typename": "InsightsPayload",
                        "insights": insights,
                        "entities": build_object_entities(db, include_all_categories=True),
                    }
                }
            }

        # ------------------------------------------------------------------
        # 4. Reconciliations & AI Reconciliation Flags
        # ------------------------------------------------------------------
        if op == "ListReconciliationFlags":
            flags = compute_reconciliation_flags(db)
            return {
                "data": {
                    "listReconciliationFlags": {
                        "__typename": "ListReconciliationFlagsPayload",
                        "flags": flags,
                        "entities": build_object_entities(db, include_all_categories=True),
                    }
                }
            }

        if op in ("UpdateReconciliationFlagResolution", "ResolvePotentialMismatchFlag"):
            fid = str(vars_dict.get("flagId") or "")
            res_type = str(vars_dict.get("resolutionType") or "Resolved")
            _FLAG_RESOLUTIONS[fid] = {
                "resolvedAt": utcnow().isoformat() + "Z",
                "resolutionType": res_type,
                "resolvedByUser": {
                    "__typename": "EntityUser",
                    "id": str(user.id) if user else "1",
                    "givenName": user.name if user else "Admin",
                },
            }
            return {
                "data": {
                    op[0].lower() + op[1:]: {
                        "__typename": "ReconciliationFlagResolutionPayload",
                        "flagId": fid,
                        "resolutionType": res_type,
                        "resolvedAt": _FLAG_RESOLUTIONS[fid]["resolvedAt"],
                    }
                }
            }

        if op == "ReadReconciliationPeriodStats":
            bank_accts = db.scalars(select(Account).where(Account.subtype.in_(("bank", "credit_card")))).all()
            recs = db.scalars(select(Reconciliation)).all()
            # The column is `state` (draft or finalized); reading `status` crashed this operation.
            drafts = sum(1 for r in recs if r.state == "draft")
            finalized = sum(1 for r in recs if r.state == "finalized")
            return {
                "data": {
                    "readReconciliationPeriodStats": {
                        "__typename": "ReconciliationPeriodStats",
                        "notStarted": max(0, len(bank_accts) - drafts - finalized),
                        "noActivity": 0,
                        "drafts": drafts,
                        "finalized": finalized,
                        "totalCategories": len(bank_accts),
                    }
                }
            }

        # ------------------------------------------------------------------
        # 5. Category Manager Operations (`CategoryManagerDetails` / `categoryManagerMolecule`)
        # ------------------------------------------------------------------
        if op in ("ListCategories", "ListRawCategories"):
            all_accts = db.scalars(select(Account).order_by(Account.code)).all()
            accounts_by_id = {a.id: a for a in all_accts}
            line_counts = dict(db.execute(select(JournalLine.account_id, func.count(JournalLine.id)).group_by(JournalLine.account_id)).all())
            categories_out = [
                {
                    "__typename": "CategoryNode",
                    "dimension": serialize_kira_category(a, accounts_by_id),
                    "category": serialize_kira_category(a, accounts_by_id),
                    "count": int(line_counts.get(a.id, 0)),
                }
                for a in all_accts
            ]
            # Include inactive ready-made suggestions when requested
            existing_codes = {a.code for a in all_accts}
            existing_names = {a.name.lower() for a in all_accts}
            suggestions_out = []
            for key, code, name, t_type, subtype, desc in SUGGESTED:
                if code in existing_codes or name.lower() in existing_names:
                    continue
                g_key = group_key(t_type, subtype)
                d_key = default_detail(t_type, subtype, name)
                suggestions_out.append(
                    {
                        "__typename": "SuggestedCategory",
                        "key": key,
                        "code": code,
                        "name": name,
                        "type": t_type,
                        "subtype": subtype,
                        "detail": d_key,
                        "group": g_key,
                        "description": desc,
                        "displayKey": SUBTYPE_DEFAULT_ICON.get(d_key) or GROUP_DEFAULT_ICON.get(g_key, "Wallet02"),
                    }
                )
            return {
                "data": {
                    "listCategories": {
                        "__typename": "ListCategoriesPayload",
                        "categories": categories_out,
                        "suggestions": suggestions_out,
                        "subtypes": [
                            {
                                "key": k,
                                "kiraSubtype": DETAIL_TO_KIRA_SUBTYPE.get(k, k),
                                "label": label,
                                "group": g,
                                "type": t,
                                "subtype": st,
                                "displayKey": SUBTYPE_DEFAULT_ICON.get(k, "Wallet02"),
                            }
                            for k, label, g, t, st in SUBTYPE_DETAILS
                        ],
                    }
                }
            }

        if op == "ListCategoryIntegrations":
            all_accts = db.scalars(select(Account).order_by(Account.code)).all()
            essential_subtypes = {"bank", "credit_card", "ar", "ap", "suspense", "retained"}
            integrations = [
                {
                    "__typename": "CategoryIntegration",
                    "categoryId": str(a.id),
                    "connect": [
                        {
                            "__typename": "CategoryIntegrationParty",
                            "party": {"__typename": "EntityParty", "id": "kira", "name": "Kira"},
                        }
                    ]
                    if a.subtype in essential_subtypes
                    else [],
                    "pay": None,
                }
                for a in all_accts
            ]
            return {"data": {"listCategoryIntegrations": integrations}}

        if op == "ReadCategory":
            cid = vars_dict.get("categoryId") or vars_dict.get("id")
            all_accts = db.scalars(select(Account).order_by(Account.code)).all()
            accounts_by_id = {a.id: a for a in all_accts}
            acct = accounts_by_id.get(int(cid)) if cid and str(cid).isdigit() else None
            if not acct:
                return {"errors": [{"message": "Category not found"}], "data": None}
            return {"data": {"readCategory": serialize_kira_category(acct, accounts_by_id)}}

        if op == "CreateCategory":
            cat_in = vars_dict.get("category") or vars_dict
            name = str(cat_in.get("name") or "").strip()
            if not name:
                return {"errors": [{"message": "Give the category a name."}], "data": None}
            existing_accts = db.scalars(select(Account)).all()
            clash_name = next((a for a in existing_accts if a.name.lower() == name.lower()), None)
            if clash_name:
                return {"errors": [{"message": f"There's already a category called {clash_name.name}."}], "data": None}
            parent_raw = cat_in.get("parentCategoryId") or cat_in.get("parent_id")
            parent_acct = db.get(Account, int(parent_raw)) if parent_raw and str(parent_raw).isdigit() else None
            raw_subtype = str(cat_in.get("subtype") or cat_in.get("detail") or "")
            detail_key = KIRA_SUBTYPE_TO_DETAIL.get(raw_subtype, raw_subtype)
            if parent_acct:
                t_type = parent_acct.type
                st = parent_acct.subtype
                detail_key = parent_acct.detail or default_detail(t_type, st, parent_acct.name)
            elif detail_key in SUBTYPE_BY_KEY:
                _, _, _, t_type, st = SUBTYPE_BY_KEY[detail_key]
            else:
                g_key = KIRA_TYPE_TO_GROUP.get(str(cat_in.get("type") or ""), str(cat_in.get("type") or "opex"))
                t_type = "revenue" if g_key in ("revenue", "other_income") else ("expense" if g_key in ("cogs", "opex", "other_expense") else g_key)
                st = "other" if g_key in ("other_income", "other_expense") else ("cogs" if g_key == "cogs" else ("operating" if g_key == "revenue" else "opex"))
                detail_key = default_detail(t_type, st, name)
            existing_codes = {a.code for a in existing_accts}
            code = str(cat_in.get("chartOfAccountsDisplayNumber") or cat_in.get("code") or "").strip()
            if code:
                if code in existing_codes:
                    return {"errors": [{"message": f"Category code {code} is already used."}], "data": None}
            else:
                base = int(parent_acct.code) + 1 if (parent_acct and parent_acct.code.isdigit()) else 6001
                while str(base) in existing_codes:
                    base += 1
                code = str(base)
            icon_key = str(cat_in.get("displayKey") or cat_in.get("icon") or "").strip()
            desc = str(cat_in.get("description") or "").strip()
            new_acct = Account(
                name=name,
                code=code,
                type=t_type,
                subtype=st,
                detail=detail_key,
                icon=icon_key,
                description=desc,
                parent_id=parent_acct.id if parent_acct else None,
                active=True,
            )
            db.add(new_acct)
            db.commit()
            db.refresh(new_acct)
            all_accts = {a.id: a for a in db.scalars(select(Account)).all()}
            return {
                "data": {
                    "createCategory": {
                        "__typename": "CreateCategoryPayload",
                        "categoryId": str(new_acct.id),
                        "category": serialize_kira_category(new_acct, all_accts),
                    }
                }
            }

        if op in ("UpdateCategory", "UpdateCategoryStatus"):
            cat_in = vars_dict.get("category") or vars_dict
            cid = cat_in.get("categoryId") or cat_in.get("id")
            acct = db.get(Account, int(cid)) if cid and str(cid).isdigit() else None
            if not acct:
                return {"errors": [{"message": "Category not found"}], "data": None}
            all_existing = db.scalars(select(Account)).all()
            if "name" in cat_in and cat_in["name"]:
                new_name = str(cat_in["name"]).strip()
                clash_name = next((a for a in all_existing if a.id != acct.id and a.name.lower() == new_name.lower()), None)
                if clash_name:
                    return {"errors": [{"message": f"There's already a category called {clash_name.name}."}], "data": None}
                acct.name = new_name
            new_code = str(cat_in.get("chartOfAccountsDisplayNumber") or cat_in.get("code") or "").strip()
            if new_code:
                clash_code = next((a for a in all_existing if a.id != acct.id and a.code == new_code), None)
                if clash_code:
                    return {"errors": [{"message": f"Category code {new_code} is already used."}], "data": None}
                acct.code = new_code
            if "description" in cat_in and cat_in["description"] is not None:
                acct.description = str(cat_in["description"]).strip()
            if "displayKey" in cat_in and cat_in["displayKey"] is not None:
                acct.icon = str(cat_in["displayKey"]).strip()
            elif "icon" in cat_in and cat_in["icon"] is not None:
                acct.icon = str(cat_in["icon"]).strip()
            next_active = None
            if "active" in cat_in and cat_in["active"] is not None:
                next_active = bool(cat_in["active"])
            elif "categoryState" in cat_in:
                next_active = cat_in["categoryState"] == "CategoryActive"
            if next_active is not None and next_active != (acct.active is not False):
                if next_active:
                    parent = db.get(Account, acct.parent_id) if acct.parent_id else None
                    if parent and parent.active is False:
                        return {"errors": [{"message": f"Activate {parent.name} first, since {acct.name} sits under it."}], "data": None}
                    acct.active = True
                else:
                    essential = {"bank", "credit_card", "ar", "ap", "suspense", "retained"}
                    kids: dict[int, list[Account]] = {}
                    for x in all_existing:
                        if x.parent_id is not None:
                            kids.setdefault(x.parent_id, []).append(x)
                    branch, todo = [], [acct]
                    while todo:
                        node = todo.pop()
                        branch.append(node)
                        todo.extend(kids.get(node.id, []))
                    for node in branch:
                        if node.subtype in essential:
                            return {"errors": [{"message": f"{node.name} can't be deactivated because Kira's books rely on it."}], "data": None}
                    db.execute(delete(Rule).where(Rule.account_id.in_([node.id for node in branch])))
                    for node in branch:
                        node.active = False
            db.commit()
            db.refresh(acct)
            all_accts = {a.id: a for a in db.scalars(select(Account)).all()}
            return {
                "data": {
                    op[0].lower() + op[1:]: {
                        "__typename": "UpdateCategoryPayload",
                        "categoryId": str(acct.id),
                        "category": serialize_kira_category(acct, all_accts),
                    }
                }
            }

        if op == "ListLedgerTransactions":
            all_accts = {a.id: a for a in db.scalars(select(Account)).all()}
            all_parties = {p.id: p for p in db.scalars(select(Party)).all()}
            limit = int(vars_dict.get("limit") or 100)
            txns = db.scalars(select(Transaction).order_by(Transaction.date.desc(), Transaction.id.desc()).limit(limit)).all()
            return {
                "data": {
                    "listLedgerTransactions": {
                        "__typename": "ListLedgerTransactionsPayload",
                        "transactions": [serialize_kira_transaction(t, all_accts, all_parties) for t in txns],
                        "entities": build_object_entities(db, transaction_ids={t.id for t in txns}, include_all_categories=True),
                    }
                }
            }

        if op in ("SearchLedgerParties", "SearchGlobalParties"):
            q = str(vars_dict.get("query") or "").strip().lower()
            parties = db.scalars(select(Party).order_by(Party.name)).all()
            if q:
                parties = [p for p in parties if q in p.name.lower()]
            return {
                "data": {
                    op[0].lower() + op[1:]: {
                        "__typename": "SearchPartiesPayload",
                        "parties": [serialize_kira_party(p) for p in parties[:50]],
                    }
                }
            }

        # ------------------------------------------------------------------
        # 6. Statements & Live Data Operations (`useStatementRuntime`)
        # ------------------------------------------------------------------
        if op in ("ReadFlexibleStatement", "ReadReportStatementLiveData"):
            stmt_kind = str(vars_dict.get("statementKind") or vars_dict.get("kind") or "ProfitAndLoss").lower()
            start, end = _resolve_origin_dates(vars_dict.get("origin"))
            if "balance" in stmt_kind:
                report_data = balance_sheet(db, end)
            elif "cash" in stmt_kind:
                report_data = cash_flow(db, start, end)
            else:
                report_data = pnl(db, start, end)
            insights = compute_kira_insights(db, vars_dict.get("origin"))
            return {
                "data": {
                    op[0].lower() + op[1:]: {
                        "__typename": "FlexibleStatementPayload",
                        "statement": report_data,
                        "insights": insights,
                        "entities": build_object_entities(db, include_all_categories=True),
                    }
                }
            }

        # ------------------------------------------------------------------
        # 7. Default Entity & Session Bootstrap
        # ------------------------------------------------------------------
        return {
            "data": {
                op[0].lower() + op[1:]: {
                    "__typename": "KiraOperationPayload",
                    "ok": True,
                    "operationName": op,
                    "entities": build_object_entities(db, include_all_categories=True),
                }
            }
        }
    except Exception as exc:
        return {
            "errors": [
                {
                    "message": str(exc),
                    "extensions": {"code": "INTERNAL_SERVER_ERROR", "operationName": op},
                }
            ],
            "data": None,
        }
