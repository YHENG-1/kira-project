"""Detailed subtypes: the finer kinds of category offered in each of the eight groups.

Kira's own `subtype` (bank, credit_card, ar, ap, cogs, opex, ...) drives the bookkeeping, so
it stays as it is. Each detailed subtype sits inside one group and maps onto one of those.
"""
from __future__ import annotations

# key, label, group, account type, Kira subtype
DETAILS: list[tuple[str, str, str, str, str]] = [
    # Assets
    ("accounts_receivable", "Accounts Receivable", "asset", "asset", "ar"),
    ("accrued_revenue", "Accrued Revenue", "asset", "asset", "current"),
    ("asset_clearing", "Asset Clearing", "asset", "asset", "current"),
    ("bank_accounts", "Bank Accounts", "asset", "asset", "bank"),
    ("fixed_assets", "Fixed Assets", "asset", "asset", "fixed"),
    ("goodwill", "Goodwill", "asset", "asset", "other"),
    ("intangible_assets", "Intangible Assets", "asset", "asset", "other"),
    ("inventory", "Inventory", "asset", "asset", "current"),
    ("investments", "Investments", "asset", "asset", "other"),
    ("other_current_assets", "Other Current Assets", "asset", "asset", "current"),
    ("other_long_term_assets", "Other Long-Term Assets", "asset", "asset", "other"),
    ("prepaid_expenses", "Prepaid Expenses", "asset", "asset", "current"),
    ("shareholder_loans", "Shareholder Loans", "asset", "asset", "other"),
    ("uncategorized_assets", "Uncategorized Assets", "asset", "asset", "current"),
    # Liabilities
    ("accounts_payable", "Accounts Payable", "liability", "liability", "ap"),
    ("accrued_expenses", "Accrued Expenses", "liability", "liability", "current"),
    ("convertible_notes", "Convertible Notes", "liability", "liability", "long_term"),
    ("credit_cards", "Credit Cards", "liability", "liability", "credit_card"),
    ("deferred_revenue", "Deferred Revenue", "liability", "liability", "current"),
    ("liability_clearing", "Liability Clearing", "liability", "liability", "current"),
    ("long_term_debt", "Long-Term Debt", "liability", "liability", "long_term"),
    ("other_current_liabilities", "Other Current Liabilities", "liability", "liability", "current"),
    ("other_long_term_liabilities", "Other Long-Term Liabilities", "liability", "liability", "long_term"),
    ("short_term_debt", "Short-Term Debt", "liability", "liability", "current"),
    # Equity
    ("additional_paid_in_capital", "Additional Paid-In Capital", "equity", "equity", "stock"),
    ("common_stock", "Common Stock", "equity", "equity", "stock"),
    ("other_comprehensive_income", "Other Comprehensive Income", "equity", "equity", "other"),
    ("owners_equity", "Owner's Equity", "equity", "equity", "other"),
    ("preferred_stock", "Preferred Stock", "equity", "equity", "stock"),
    ("retained_earnings", "Retained Earnings", "equity", "equity", "retained"),
    ("safes", "SAFEs", "equity", "equity", "other"),
    ("treasury_stock", "Treasury Stock", "equity", "equity", "stock"),
    ("uncategorized_equity", "Uncategorized Equity", "equity", "equity", "other"),
    # Revenue
    ("partner_revenue", "Partner Revenue", "revenue", "revenue", "operating"),
    ("refunds_discounts", "Refunds & Discounts", "revenue", "revenue", "operating"),
    ("sales_revenue", "Sales Revenue", "revenue", "revenue", "operating"),
    ("subscription_revenue", "Subscription Revenue", "revenue", "revenue", "operating"),
    ("transaction_revenue", "Transaction Revenue", "revenue", "revenue", "operating"),
    # Kept on the operating subtype: Kira's one suspense account per side stays the only one.
    ("uncategorized_income", "Uncategorized Income", "revenue", "revenue", "operating"),
    # Cost of Revenue
    ("cost_of_goods", "Cost of Goods", "cogs", "expense", "cogs"),
    ("cost_of_labor", "Cost of Labor", "cogs", "expense", "cogs"),
    ("hosting_fees", "Hosting Fees", "cogs", "expense", "cogs"),
    ("other_cost_of_revenue", "Other Cost of Revenue", "cogs", "expense", "cogs"),
    ("payment_processing_fees", "Payment Processing Fees", "cogs", "expense", "cogs"),
    # Operating Expenses
    ("bad_debt_expense", "Bad Debt Expense", "opex", "expense", "opex"),
    ("business_applications_software", "Business Applications & Software", "opex", "expense", "opex"),
    ("facilities", "Facilities", "opex", "expense", "opex"),
    ("general_operations", "General Operations", "opex", "expense", "opex"),
    ("payroll_expenses", "Payroll Expenses", "opex", "expense", "opex"),
    ("professional_fees", "Professional Fees", "opex", "expense", "opex"),
    ("sales_marketing", "Sales & Marketing", "opex", "expense", "opex"),
    ("supplies_materials", "Supplies & Materials", "opex", "expense", "opex"),
    ("travel_entertainment", "Travel & Entertainment", "opex", "expense", "opex"),
    ("uncategorized_expenses", "Uncategorized Expenses", "opex", "expense", "opex"),
    # Other Income
    ("credit_card_rewards", "Credit Card Rewards", "other_income", "revenue", "other"),
    ("interest_dividends", "Interest & Dividends", "other_income", "revenue", "other"),
    ("other_misc_income", "Other Miscellaneous Income", "other_income", "revenue", "other"),
    # Other Expenses
    ("depreciation_amortization", "Depreciation & Amortization", "other_expense", "expense", "other"),
    ("interest_expense", "Interest Expense", "other_expense", "expense", "other"),
    ("other_misc_expenses", "Other Miscellaneous Expenses", "other_expense", "expense", "other"),
    ("taxes", "Taxes", "other_expense", "expense", "other"),
]
BY_KEY = {d[0]: d for d in DETAILS}

# What a category gets when nothing more specific fits, by Kira's type and subtype.
_DEFAULTS = {
    ("asset", "bank"): "bank_accounts",
    ("asset", "ar"): "accounts_receivable",
    ("asset", "fixed"): "fixed_assets",
    ("asset", "current"): "other_current_assets",
    ("asset", "other"): "other_long_term_assets",
    ("liability", "credit_card"): "credit_cards",
    ("liability", "ap"): "accounts_payable",
    ("liability", "current"): "other_current_liabilities",
    ("liability", "long_term"): "long_term_debt",
    ("equity", "stock"): "common_stock",
    ("equity", "retained"): "retained_earnings",
    ("equity", "other"): "owners_equity",
    ("revenue", "operating"): "sales_revenue",
    ("revenue", "suspense"): "uncategorized_income",
    ("revenue", "other"): "other_misc_income",
    ("expense", "cogs"): "other_cost_of_revenue",
    ("expense", "opex"): "general_operations",
    ("expense", "suspense"): "uncategorized_expenses",
    ("expense", "other"): "other_misc_expenses",
}

# Name hints, checked in order; the first that fits the category's own group wins.
_HINTS: list[tuple[tuple[str, ...], str]] = [
    (("uncategorized",), "uncategorized_assets"),
    (("uncategorized",), "uncategorized_equity"),
    (("uncategorized",), "uncategorized_income"),
    (("uncategorized",), "uncategorized_expenses"),
    (("prepaid",), "prepaid_expenses"),
    (("inventory",), "inventory"),
    (("goodwill",), "goodwill"),
    (("intangible",), "intangible_assets"),
    (("investment",), "investments"),
    (("accrued revenue", "unbilled"), "accrued_revenue"),
    (("shareholder loan",), "shareholder_loans"),
    (("clearing",), "asset_clearing"),
    (("clearing",), "liability_clearing"),
    (("deferred revenue", "unearned"), "deferred_revenue"),
    (("accrued",), "accrued_expenses"),
    (("convertible",), "convertible_notes"),
    (("line of credit", "short-term", "short term"), "short_term_debt"),
    (("paid-in", "paid in", "apic"), "additional_paid_in_capital"),
    (("preferred",), "preferred_stock"),
    (("treasury stock",), "treasury_stock"),
    (("safe",), "safes"),
    (("comprehensive",), "other_comprehensive_income"),
    (("owner", "distribution", "draw"), "owners_equity"),
    (("subscription", "saas revenue"), "subscription_revenue"),
    (("partner",), "partner_revenue"),
    (("refund", "discount"), "refunds_discounts"),
    (("transaction revenue", "transaction fee"), "transaction_revenue"),
    (("hosting", "cloud", "infrastructure"), "hosting_fees"),
    (("payment processing", "merchant", "processing fee"), "payment_processing_fees"),
    (("labor", "labour"), "cost_of_labor"),
    (("goods", "materials"), "cost_of_goods"),
    (("bad debt",), "bad_debt_expense"),
    (("software", "saas", "subscription", "application"), "business_applications_software"),
    (("rent", "office", "utilit", "facilit"), "facilities"),
    (("payroll", "salar", "wage", "benefit", "contractor"), "payroll_expenses"),
    (("legal", "accounting", "professional", "consult"), "professional_fees"),
    (("marketing", "advertis"), "sales_marketing"),
    (("supplies", "materials"), "supplies_materials"),
    (("travel", "meal", "entertainment"), "travel_entertainment"),
    (("reward", "cashback", "cash back"), "credit_card_rewards"),
    (("interest", "dividend"), "interest_dividends"),
    (("depreciation", "amortization"), "depreciation_amortization"),
    (("interest",), "interest_expense"),
    (("tax",), "taxes"),
]


def group_key(type_: str, subtype: str) -> str:
    if type_ in ("asset", "liability", "equity"):
        return type_
    if type_ == "revenue":
        return "other_income" if subtype == "other" else "revenue"
    if subtype == "cogs":
        return "cogs"
    return "other_expense" if subtype == "other" else "opex"


def default_detail(type_: str, subtype: str, name: str = "") -> str:
    """The detailed subtype a category most likely is, from its kind and its name."""
    group = group_key(type_, subtype)
    text = (name or "").lower()
    for words, key in _HINTS:
        d = BY_KEY[key]
        # A hint only applies inside the category's own group, and never moves it to another Kira subtype
        # (so a bank account stays a bank account, whatever its name says).
        if d[2] == group and d[4] == subtype and any(w in text for w in words):
            return key
    return _DEFAULTS.get((type_, subtype), "")


def catalog() -> list[dict]:
    return [{"key": k, "label": label, "group": g, "type": t, "subtype": st} for k, label, g, t, st in DETAILS]
