"""Cross-company Merchant Graph (Kira AGL network layer).

Maps 200+ real-world global, US, and APAC startup/SMB merchants from noisy card/bank descriptors
to canonical entities with default account codes, subtype hints (for custom Charts of Accounts),
party kinds, domains, and MCC tags.
"""
from __future__ import annotations

import re
from dataclasses import dataclass


@dataclass(frozen=True)
class MerchantNode:
    pattern: str
    canonical_name: str | None
    account_code: str
    kind: str  # vendor | customer | investor | other
    category_hint: str  # fallback category/subtype match when custom CoA codes differ
    domain: str = ""
    mcc: str = ""


# (regex, canonical_name|None, default_code, kind, category_hint, domain, mcc)
MERCHANT_GRAPH: list[MerchantNode] = [
    # ---- Cloud & Infrastructure (COGS / Hosting) ----
    MerchantNode(r"AMAZON WEB SERVICES|AWS EMEA|AMZN WEB SVCS|\bAWS\b", "Amazon Web Services", "5000", "vendor", "hosting", "aws.amazon.com", "7372"),
    MerchantNode(r"GOOGLE \*?CLOUD|GOOGLE CLOUD|\bGCP\b", "Google Cloud", "5000", "vendor", "hosting", "cloud.google.com", "7372"),
    MerchantNode(r"MICROSOFT AZURE|MSFT \*?AZURE|\bAZURE\b", "Microsoft Azure", "5000", "vendor", "hosting", "azure.microsoft.com", "7372"),
    MerchantNode(r"\bVERCEL\b", "Vercel", "5000", "vendor", "hosting", "vercel.com", "7372"),
    MerchantNode(r"\bNETLIFY\b", "Netlify", "5000", "vendor", "hosting", "netlify.com", "7372"),
    MerchantNode(r"RENDER\.COM|\bRENDER INC\b", "Render", "5000", "vendor", "hosting", "render.com", "7372"),
    MerchantNode(r"FLY\.IO|FLYIO", "Fly.io", "5000", "vendor", "hosting", "fly.io", "7372"),
    MerchantNode(r"\bHEROKU\b", "Heroku", "5000", "vendor", "hosting", "heroku.com", "7372"),
    MerchantNode(r"DIGITALOCEAN|DIGITAL OCEAN", "DigitalOcean", "5000", "vendor", "hosting", "digitalocean.com", "7372"),
    MerchantNode(r"\bRAILWAY\b|RAILWAY\.APP", "Railway", "5000", "vendor", "hosting", "railway.app", "7372"),
    MerchantNode(r"\bDATADOG\b", "Datadog", "5000", "vendor", "hosting", "datadoghq.com", "7372"),
    MerchantNode(r"\bSENTRY\.IO\b|FUNCTIONAL SOFTWARE", "Sentry", "5000", "vendor", "hosting", "sentry.io", "7372"),
    MerchantNode(r"NEW RELIC", "New Relic", "5000", "vendor", "hosting", "newrelic.com", "7372"),
    MerchantNode(r"\bSNOWFLAKE\b", "Snowflake", "5000", "vendor", "hosting", "snowflake.com", "7372"),
    MerchantNode(r"\bDATABRICKS\b", "Databricks", "5000", "vendor", "hosting", "databricks.com", "7372"),
    MerchantNode(r"\bCLOUDFLARE\b", "Cloudflare", "5000", "vendor", "hosting", "cloudflare.com", "7372"),
    MerchantNode(r"\bFASTLY\b", "Fastly", "5000", "vendor", "hosting", "fastly.com", "7372"),
    MerchantNode(r"\bMONGODB\b", "MongoDB", "5000", "vendor", "hosting", "mongodb.com", "7372"),
    MerchantNode(r"\bSUPABASE\b", "Supabase", "5000", "vendor", "hosting", "supabase.com", "7372"),
    MerchantNode(r"\bPLANETSCALE\b", "PlanetScale", "5000", "vendor", "hosting", "planetscale.com", "7372"),
    MerchantNode(r"NEON\.TECH|\bNEON INC\b", "Neon", "5000", "vendor", "hosting", "neon.tech", "7372"),
    MerchantNode(r"\bPINECONE\b", "Pinecone", "5000", "vendor", "hosting", "pinecone.io", "7372"),
    MerchantNode(r"\bELASTIC\.CO\b|ELASTICSEARCH", "Elastic", "5000", "vendor", "hosting", "elastic.co", "7372"),
    MerchantNode(r"\bCONFLUENT\b", "Confluent", "5000", "vendor", "hosting", "confluent.io", "7372"),
    MerchantNode(r"\bTWILIO\b", "Twilio", "5000", "vendor", "hosting", "twilio.com", "4814"),
    MerchantNode(r"\bSENDGRID\b", "SendGrid", "5000", "vendor", "hosting", "sendgrid.com", "7372"),
    MerchantNode(r"\bPOSTMARK\b", "Postmark", "5000", "vendor", "hosting", "postmarkapp.com", "7372"),
    MerchantNode(r"\bMAILGUN\b", "Mailgun", "5000", "vendor", "hosting", "mailgun.com", "7372"),
    MerchantNode(r"\bRESEND\b|RESEND\.COM", "Resend", "5000", "vendor", "hosting", "resend.com", "7372"),
    MerchantNode(r"\bAUTH0\b", "Auth0", "5000", "vendor", "hosting", "auth0.com", "7372"),
    MerchantNode(r"\bOKTA\b", "Okta", "5000", "vendor", "hosting", "okta.com", "7372"),
    MerchantNode(r"\bPAGERDUTY\b", "PagerDuty", "5000", "vendor", "hosting", "pagerduty.com", "7372"),
    MerchantNode(r"\bLAUNCHDARKLY\b", "LaunchDarkly", "5000", "vendor", "hosting", "launchdarkly.com", "7372"),
    MerchantNode(r"\bHASHICORP\b", "HashiCorp", "5000", "vendor", "hosting", "hashicorp.com", "7372"),
    MerchantNode(r"\bDOCKER\b", "Docker", "5000", "vendor", "hosting", "docker.com", "7372"),
    MerchantNode(r"\bCIRCLECI\b", "CircleCI", "5000", "vendor", "hosting", "circleci.com", "7372"),
    MerchantNode(r"\bBUILDKITE\b", "Buildkite", "5000", "vendor", "hosting", "buildkite.com", "7372"),
    MerchantNode(r"\bALGOLIA\b", "Algolia", "5000", "vendor", "hosting", "algolia.com", "7372"),
    MerchantNode(r"\bPLAID\b", "Plaid", "5000", "vendor", "hosting", "plaid.com", "7372"),
    MerchantNode(r"\bGODADDY\b", "GoDaddy", "5000", "vendor", "hosting", "godaddy.com", "7372"),
    MerchantNode(r"\bNAMECHEAP\b", "Namecheap", "5000", "vendor", "hosting", "namecheap.com", "7372"),

    # ---- Payment Processing Fees ----
    MerchantNode(r"STRIPE (BILLING )?FEE", "Stripe", "5100", "vendor", "processing", "stripe.com", "6012"),
    MerchantNode(r"\bADYEN\b", "Adyen", "5100", "vendor", "processing", "adyen.com", "6012"),
    MerchantNode(r"\bBRAINTREE\b", "Braintree", "5100", "vendor", "processing", "braintreepayments.com", "6012"),
    MerchantNode(r"PAYPAL FEE", "PayPal", "5100", "vendor", "processing", "paypal.com", "6012"),
    MerchantNode(r"\bBILLPLZ\b", "Billplz", "5100", "vendor", "processing", "billplz.com", "6012"),
    MerchantNode(r"\bRAZORPAY\b", "Razorpay", "5100", "vendor", "processing", "razorpay.com", "6012"),

    # ---- Payroll, Benefits & Contractors ----
    MerchantNode(r"GUSTO (NET|PAY|SALARY|WAGES)", "Gusto", "6000", "vendor", "payroll", "gusto.com", "8931"),
    MerchantNode(r"GUSTO TAX", "Gusto Taxes", "6010", "vendor", "benefits", "gusto.com", "8931"),
    MerchantNode(r"GUSTO FEE|GUSTO SUB", "Gusto", "6200", "vendor", "software", "gusto.com", "7372"),
    MerchantNode(r"\bRIPPLING\b", "Rippling", "6000", "vendor", "payroll", "rippling.com", "8931"),
    MerchantNode(r"\bJUSTWORKS\b", "Justworks", "6000", "vendor", "payroll", "justworks.com", "8931"),
    MerchantNode(r"\bADP (PAYROLL|WAGE|TAX)\b|\bADP INC\b", "ADP", "6000", "vendor", "payroll", "adp.com", "8931"),
    MerchantNode(r"\bPAYCHEX\b", "Paychex", "6000", "vendor", "payroll", "paychex.com", "8931"),
    MerchantNode(r"\bTRINET\b", "TriNet", "6000", "vendor", "payroll", "trinet.com", "8931"),
    MerchantNode(r"\bDEEL\b", "Deel", "6050", "vendor", "contractors", "deel.com", "7361"),
    MerchantNode(r"REMOTE\.COM|REMOTE TECHNOLOGY", "Remote", "6050", "vendor", "contractors", "remote.com", "7361"),
    MerchantNode(r"OYSTER HR", "Oyster HR", "6050", "vendor", "contractors", "oysterhr.com", "7361"),
    MerchantNode(r"\bUPWORK\b", "Upwork", "6050", "vendor", "contractors", "upwork.com", "7361"),
    MerchantNode(r"\bFIVERR\b", "Fiverr", "6050", "vendor", "contractors", "fiverr.com", "7361"),
    MerchantNode(r"\bTOPTAL\b", "Toptal", "6050", "vendor", "contractors", "toptal.com", "7361"),
    MerchantNode(r"KAISER|ANTHEM|BLUE SHIELD|BLUE CROSS|AETNA|CIGNA|UNITEDHEALTH|METLIFE|GUARDIAN LIFE", "Health Insurance", "6010", "vendor", "benefits", "", "6300"),
    MerchantNode(r"GUIDELINE 401K|HUMAN INTEREST", "Guideline 401(k)", "6010", "vendor", "benefits", "guideline.com", "6211"),
    MerchantNode(r"\bEPF\b|\bKWSP\b|\bCPF BOARD\b", "Retirement Fund (401)", "6010", "vendor", "benefits", "", "9399"),
    MerchantNode(r"\bSOCSO\b|\bPERKESO\b|\bEIS\b|\bHRDF\b|\bHRD CORP\b", "Statutory Payroll Contributions", "6010", "vendor", "benefits", "", "9399"),

    # ---- Office, Rent & Utilities ----
    MerchantNode(r"\bWEWORK\b", "WeWork", "6100", "vendor", "office", "wework.com", "6513"),
    MerchantNode(r"\bREGUS\b", "Regus", "6100", "vendor", "office", "regus.com", "6513"),
    MerchantNode(r"\bINDUSTRIOUS\b", "Industrious", "6100", "vendor", "office", "industriousoffice.com", "6513"),
    MerchantNode(r"PG&E|PACIFIC GAS|CON ?EDISON|TENAGA NASIONAL|\bTNB\b|SP GROUP", "Utilities", "6100", "vendor", "office", "", "4900"),
    MerchantNode(r"COMCAST|XFINITY|AT&T|VERIZON|T-MOBILE|TM UNIFI|TIME FIBRE|MAXIS|SINGTEL|STARHUB|CELCOM ?DIGI|\bCELCOM\b|\bDIGI TELECOM|\bU MOBILE\b|\bYES 4G\b", "Telecom & Internet", "6100", "vendor", "office", "", "4814"),

    # ---- Software, AI APIs & SaaS ----
    MerchantNode(r"\bSLACK\b", "Slack", "6200", "vendor", "software", "slack.com", "7372"),
    MerchantNode(r"GOOGLE \*?(GSUITE|WORKSPACE)|GOOGLE WORKSPACE", "Google Workspace", "6200", "vendor", "software", "workspace.google.com", "7372"),
    MerchantNode(r"MICROSOFT 365|MSFT \*?(OFFICE|365)|OFFICE 365", "Microsoft 365", "6200", "vendor", "software", "microsoft.com", "7372"),
    MerchantNode(r"\bGITHUB\b", "GitHub", "6200", "vendor", "software", "github.com", "7372"),
    MerchantNode(r"\bGITLAB\b", "GitLab", "6200", "vendor", "software", "gitlab.com", "7372"),
    MerchantNode(r"\bFIGMA\b", "Figma", "6200", "vendor", "software", "figma.com", "7372"),
    MerchantNode(r"\bNOTION\b", "Notion", "6200", "vendor", "software", "notion.so", "7372"),
    MerchantNode(r"\bLINEAR\b|LINEAR\.APP", "Linear", "6200", "vendor", "software", "linear.app", "7372"),
    MerchantNode(r"ZOOM\.?US|ZOOM VIDEO", "Zoom", "6200", "vendor", "software", "zoom.us", "7372"),
    MerchantNode(r"\bATLASSIAN\b|\bJIRA\b|\bCONFLUENCE\b|\bBITBUCKET\b", "Atlassian", "6200", "vendor", "software", "atlassian.com", "7372"),
    MerchantNode(r"\bOPENAI\b|CHATGPT", "OpenAI", "6200", "vendor", "software", "openai.com", "7372"),
    MerchantNode(r"\bANTHROPIC\b|CLAUDE\.AI", "Anthropic", "6200", "vendor", "software", "anthropic.com", "7372"),
    MerchantNode(r"PERPLEXITY AI|\bPERPLEXITY\b", "Perplexity", "6200", "vendor", "software", "perplexity.ai", "7372"),
    MerchantNode(r"CURSOR\.SH|ANYSPEHERE|CURSOR AI", "Cursor", "6200", "vendor", "software", "cursor.com", "7372"),
    MerchantNode(r"\bMIDJOURNEY\b", "Midjourney", "6200", "vendor", "software", "midjourney.com", "7372"),
    MerchantNode(r"REPLICATE\.COM|\bREPLICATE INC\b", "Replicate", "6200", "vendor", "software", "replicate.com", "7372"),
    MerchantNode(r"HUGGING ?FACE", "Hugging Face", "6200", "vendor", "software", "huggingface.co", "7372"),
    MerchantNode(r"ELEVENLABS|ELEVEN LABS", "ElevenLabs", "6200", "vendor", "software", "elevenlabs.io", "7372"),
    MerchantNode(r"\b1PASSWORD\b|AGILEBITS", "1Password", "6200", "vendor", "software", "1password.com", "7372"),
    MerchantNode(r"\bBITWARDEN\b", "Bitwarden", "6200", "vendor", "software", "bitwarden.com", "7372"),
    MerchantNode(r"\bDOCUSIGN\b", "DocuSign", "6200", "vendor", "software", "docusign.com", "7372"),
    MerchantNode(r"\bPANDADOC\b", "PandaDoc", "6200", "vendor", "software", "pandadoc.com", "7372"),
    MerchantNode(r"\bSALESFORCE\b", "Salesforce", "6200", "vendor", "software", "salesforce.com", "7372"),
    MerchantNode(r"\bZENDESK\b", "Zendesk", "6200", "vendor", "software", "zendesk.com", "7372"),
    MerchantNode(r"\bINTERCOM\b", "Intercom", "6200", "vendor", "software", "intercom.com", "7372"),
    MerchantNode(r"\bFRESHDESK\b|FRESHWORKS", "Freshworks", "6200", "vendor", "software", "freshworks.com", "7372"),
    MerchantNode(r"\bAIRTABLE\b", "Airtable", "6200", "vendor", "software", "airtable.com", "7372"),
    MerchantNode(r"\bMIRO\.COM\b|REALTIMEBOARD|\bMIRO\b", "Miro", "6200", "vendor", "software", "miro.com", "7372"),
    MerchantNode(r"\bLOOM\.COM\b|\bLOOM INC\b", "Loom", "6200", "vendor", "software", "loom.com", "7372"),
    MerchantNode(r"\bCALENDLY\b", "Calendly", "6200", "vendor", "software", "calendly.com", "7372"),
    MerchantNode(r"\bCANVA\b", "Canva", "6200", "vendor", "software", "canva.com", "7372"),
    MerchantNode(r"\bADOBE\b", "Adobe", "6200", "vendor", "software", "adobe.com", "7372"),
    MerchantNode(r"\bDROPBOX\b", "Dropbox", "6200", "vendor", "software", "dropbox.com", "7372"),
    MerchantNode(r"\bZAPIER\b", "Zapier", "6200", "vendor", "software", "zapier.com", "7372"),
    MerchantNode(r"\bRETOOL\b", "Retool", "6200", "vendor", "software", "retool.com", "7372"),
    MerchantNode(r"\bAMPLITUDE\b", "Amplitude", "6200", "vendor", "software", "amplitude.com", "7372"),
    MerchantNode(r"\bMIXPANEL\b", "Mixpanel", "6200", "vendor", "software", "mixpanel.com", "7372"),
    MerchantNode(r"\bPOSTHOG\b", "PostHog", "6200", "vendor", "software", "posthog.com", "7372"),
    MerchantNode(r"\bSEGMENT\.IO\b|SEGMENT INC", "Segment", "6200", "vendor", "software", "segment.com", "7372"),
    MerchantNode(r"\bCARTA\b|ESHARES", "Carta", "6200", "vendor", "software", "carta.com", "7372"),
    MerchantNode(r"\bPULLEY\b", "Pulley", "6200", "vendor", "software", "pulley.com", "7372"),
    MerchantNode(r"\bLATTICE\b", "Lattice", "6200", "vendor", "software", "lattice.com", "7372"),
    MerchantNode(r"\bGREENHOUSE\b", "Greenhouse", "6200", "vendor", "software", "greenhouse.io", "7372"),
    MerchantNode(r"\bASHBY\b", "Ashby", "6200", "vendor", "software", "ashbyhq.com", "7372"),
    MerchantNode(r"\bWEBFLOW\b", "Webflow", "6200", "vendor", "software", "webflow.com", "7372"),
    MerchantNode(r"\bFRAMER\b", "Framer", "6200", "vendor", "software", "framer.com", "7372"),
    MerchantNode(r"\bSHOPIFY\b", "Shopify", "6200", "vendor", "software", "shopify.com", "7372"),
    MerchantNode(r"\bTYPEFORM\b", "Typeform", "6200", "vendor", "software", "typeform.com", "7372"),
    MerchantNode(r"\bGRAMMARLY\b", "Grammarly", "6200", "vendor", "software", "grammarly.com", "7372"),
    MerchantNode(r"\bGONG\.IO\b|\bGONG INC\b", "Gong", "6200", "vendor", "software", "gong.io", "7372"),
    MerchantNode(r"\bAPOLLO\.IO\b", "Apollo.io", "6200", "vendor", "software", "apollo.io", "7372"),
    MerchantNode(r"\bVANTA\b", "Vanta", "6200", "vendor", "software", "vanta.com", "7372"),
    MerchantNode(r"\bDRATA\b", "Drata", "6200", "vendor", "software", "drata.com", "7372"),
    MerchantNode(r"\bJETBRAINS\b", "JetBrains", "6200", "vendor", "software", "jetbrains.com", "7372"),
    MerchantNode(r"\bXERO\b", "Xero", "6200", "vendor", "software", "xero.com", "7372"),
    MerchantNode(r"INTUIT|QUICKBOOKS", "Intuit QuickBooks", "6200", "vendor", "software", "quickbooks.intuit.com", "7372"),
    MerchantNode(r"\bBILL\.COM\b", "BILL", "6200", "vendor", "software", "bill.com", "7372"),

    # ---- Marketing & Advertising ----
    MerchantNode(r"\bHUBSPOT\b", "HubSpot", "6300", "vendor", "marketing", "hubspot.com", "7311"),
    MerchantNode(r"GOOGLE \*?ADS|GOOGLE ADWORDS", "Google Ads", "6300", "vendor", "marketing", "ads.google.com", "7311"),
    MerchantNode(r"\bLINKEDIN\b", "LinkedIn", "6300", "vendor", "marketing", "linkedin.com", "7311"),
    MerchantNode(r"FACEBK|META ADS|FACEBOOK|INSTAGRAM ADS", "Meta Ads", "6300", "vendor", "marketing", "meta.com", "7311"),
    MerchantNode(r"TIKTOK ADS|BYTEDANCE", "TikTok Ads", "6300", "vendor", "marketing", "ads.tiktok.com", "7311"),
    MerchantNode(r"TWITTER ADS|X CORP ADS", "X Ads", "6300", "vendor", "marketing", "ads.x.com", "7311"),
    MerchantNode(r"REDDIT ADS", "Reddit Ads", "6300", "vendor", "marketing", "ads.reddit.com", "7311"),
    MerchantNode(r"\bMAILCHIMP\b", "Mailchimp", "6300", "vendor", "marketing", "mailchimp.com", "7311"),
    MerchantNode(r"\bKLAVIYO\b", "Klaviyo", "6300", "vendor", "marketing", "klaviyo.com", "7311"),
    MerchantNode(r"\bBRAZE\b", "Braze", "6300", "vendor", "marketing", "braze.com", "7311"),
    MerchantNode(r"CUSTOMER\.IO", "Customer.io", "6300", "vendor", "marketing", "customer.io", "7311"),
    MerchantNode(r"\bSEMRUSH\b", "Semrush", "6300", "vendor", "marketing", "semrush.com", "7311"),
    MerchantNode(r"\bAHREFS\b", "Ahrefs", "6300", "vendor", "marketing", "ahrefs.com", "7311"),
    MerchantNode(r"\bEVENTBRITE\b", "Eventbrite", "6300", "vendor", "marketing", "eventbrite.com", "7311"),
    MerchantNode(r"\bSWAGUP\b", "SwagUp", "6300", "vendor", "marketing", "swagup.com", "7311"),

    # ---- Travel ----
    MerchantNode(r"UBER( |\*)?(TRIP|RIDES)?(?! ?\*? ?EATS)", "Uber", "6400", "vendor", "travel", "uber.com", "4121"),
    MerchantNode(r"\bLYFT\b", "Lyft", "6400", "vendor", "travel", "lyft.com", "4121"),
    MerchantNode(r"GRAB(?!FOOD)( |\*)?(RIDE|CAR|TRANSPORT)?", "Grab", "6400", "vendor", "travel", "grab.com", "4121"),
    MerchantNode(r"DELTA AIR|DELTA \d", "Delta Air Lines", "6400", "vendor", "travel", "delta.com", "3058"),
    MerchantNode(r"UNITED AIR", "United Airlines", "6400", "vendor", "travel", "united.com", "3000"),
    MerchantNode(r"AMERICAN AIR|AA\.COM", "American Airlines", "6400", "vendor", "travel", "aa.com", "3001"),
    MerchantNode(r"SOUTHWEST AIR|SOUTHWES", "Southwest Airlines", "6400", "vendor", "travel", "southwest.com", "3066"),
    MerchantNode(r"\bJETBLUE\b", "JetBlue", "6400", "vendor", "travel", "jetblue.com", "3174"),
    MerchantNode(r"ALASKA AIR", "Alaska Airlines", "6400", "vendor", "travel", "alaskaair.com", "3256"),
    MerchantNode(r"BRITISH AIR", "British Airways", "6400", "vendor", "travel", "ba.com", "3005"),
    MerchantNode(r"SINGAPORE AIR", "Singapore Airlines", "6400", "vendor", "travel", "singaporeair.com", "3075"),
    MerchantNode(r"\bAIRASIA\b", "AirAsia", "6400", "vendor", "travel", "airasia.com", "3000"),
    MerchantNode(r"MALAYSIA AIR", "Malaysia Airlines", "6400", "vendor", "travel", "malaysiaairlines.com", "3000"),
    MerchantNode(r"\bEMIRATES\b", "Emirates", "6400", "vendor", "travel", "emirates.com", "3099"),
    MerchantNode(r"\bMARRIOTT\b|COURTYARD BY MARRIOTT|WESTIN|SHERATON", "Marriott", "6400", "vendor", "travel", "marriott.com", "3509"),
    MerchantNode(r"\bHILTON\b|HAMPTON INN|DOUBLETREE", "Hilton", "6400", "vendor", "travel", "hilton.com", "3504"),
    MerchantNode(r"\bHYATT\b", "Hyatt", "6400", "vendor", "travel", "hyatt.com", "3640"),
    MerchantNode(r"\bAIRBNB\b", "Airbnb", "6400", "vendor", "travel", "airbnb.com", "7011"),
    MerchantNode(r"BOOKING\.COM|\bEXPEDIA\b", "Expedia / Booking", "6400", "vendor", "travel", "expedia.com", "4722"),
    MerchantNode(r"\bHERTZ\b|\bAVIS\b|ENTERPRISE RENT|NATIONAL CAR", "Car Rental", "6400", "vendor", "travel", "", "7512"),

    # ---- Meals & Entertainment ----
    MerchantNode(r"\bDOORDASH\b|DD \*", "DoorDash", "6410", "vendor", "meals", "doordash.com", "5812"),
    MerchantNode(r"UBER ?\*? ?EATS", "Uber Eats", "6410", "vendor", "meals", "ubereats.com", "5812"),
    MerchantNode(r"\bGRUBHUB\b|\bSEAMLESS\b", "Grubhub", "6410", "vendor", "meals", "grubhub.com", "5812"),
    MerchantNode(r"\bGRABFOOD\b|GRAB\*FOOD", "GrabFood", "6410", "vendor", "meals", "grab.com", "5812"),
    MerchantNode(r"\bFOODPANDA\b", "Foodpanda", "6410", "vendor", "meals", "foodpanda.com", "5812"),
    MerchantNode(r"BLUE BOTTLE", "Blue Bottle Coffee", "6410", "vendor", "meals", "bluebottlecoffee.com", "5814"),
    MerchantNode(r"\bSTARBUCKS\b", "Starbucks", "6410", "vendor", "meals", "starbucks.com", "5814"),
    MerchantNode(r"\bSWEETGREEN\b", "Sweetgreen", "6410", "vendor", "meals", "sweetgreen.com", "5812"),
    MerchantNode(r"\bCHIPOTLE\b", "Chipotle", "6410", "vendor", "meals", "chipotle.com", "5814"),
    MerchantNode(r"SHAKE SHACK", "Shake Shack", "6410", "vendor", "meals", "shakeshack.com", "5814"),
    MerchantNode(r"PANERA BREAD", "Panera Bread", "6410", "vendor", "meals", "panerabread.com", "5814"),
    MerchantNode(r"PHILZ COFFEE|PEET'?S COFFEE", "Coffee Shop", "6410", "vendor", "meals", "", "5814"),
    MerchantNode(r"\bINSTACART\b", "Instacart", "6410", "vendor", "meals", "instacart.com", "5411"),

    # ---- Professional, Legal & Accounting ----
    MerchantNode(r"\bCOOLEY\b", "Cooley LLP", "6500", "vendor", "legal", "cooley.com", "8111"),
    MerchantNode(r"WILSON SONSINI|\bWSGR\b", "Wilson Sonsini", "6500", "vendor", "legal", "wsgr.com", "8111"),
    MerchantNode(r"GUNDERSON DETTMER", "Gunderson Dettmer", "6500", "vendor", "legal", "gunder.com", "8111"),
    MerchantNode(r"\bORRICK\b|\bFENWICK\b|LATHAM & WATKINS|DLA PIPER", "Legal Counsel", "6500", "vendor", "legal", "", "8111"),
    MerchantNode(r"\bCLERKY\b|STRIPE ATLAS", "Clerky / Incorporation", "6500", "vendor", "legal", "clerky.com", "8111"),
    MerchantNode(r"PILOT\.COM|PILOT TECH", "Pilot", "6500", "vendor", "legal", "pilot.com", "8931"),
    MerchantNode(r"KRUZE CONSULTING|BENCH ACCOUNTING", "Accounting Services", "6500", "vendor", "legal", "", "8931"),
    MerchantNode(r"\bPWC\b|PRICEWATERHOUSE|\bDELOITTE\b|\bKPMG\b|ERNST & YOUNG", "Audit & Advisory", "6500", "vendor", "legal", "", "8931"),

    # ---- Office Supplies, Shipping & Equipment ----
    MerchantNode(r"\bAMZN\b|AMAZON\.COM|AMAZON MKTP", "Amazon", "6600", "vendor", "supplies", "amazon.com", "5942"),
    MerchantNode(r"\bSTAPLES\b|OFFICE DEPOT|\bULINE\b|\bIKEA\b", "Office Supplies", "6600", "vendor", "supplies", "", "5943"),
    MerchantNode(r"\bFEDEX\b|\bUPS\b|\bUSPS\b|\bDHL\b|EASYPOST|SHIPSTATION", "Shipping & Postage", "6600", "vendor", "supplies", "", "4215"),
    MerchantNode(r"APPLE STORE|APPLE\.COM/US|APPLE\.COM/BILL", "Apple", "1500", "vendor", "equipment", "apple.com", "5732"),
    MerchantNode(r"\bDELL\b|\bLENOVO\b|B&H PHOTO|BEST BUY|\bCDW\b|HERMAN MILLER", "Hardware & Equipment", "1500", "vendor", "equipment", "", "5732"),

    # ---- Insurance ----
    MerchantNode(r"\bVOUCH\b", "Vouch Insurance", "6700", "vendor", "insurance", "vouch.us", "6300"),
    MerchantNode(r"\bEMBROKER\b", "Embroker", "6700", "vendor", "insurance", "embroker.com", "6300"),
    MerchantNode(r"\bCOALITION\b|\bHISCOX\b|\bCHUBB\b|NEXT INSURANCE|THE HARTFORD", "Business Insurance", "6700", "vendor", "insurance", "", "6300"),

    # ---- Seen on Kira' global model (Developer Sandbox test 2026-11-27) ----
    MerchantNode(r"STATE FARM", "State Farm", "6700", "vendor", "insurance", "statefarm.com", "6300"),
    MerchantNode(r"\bGEICO\b|ALLSTATE|PROGRESSIVE INS|LIBERTY MUTUAL|\bALLIANZ\b|GREAT EASTERN|\bETIQA\b|TAKAFUL", "Insurance", "6700", "vendor", "insurance", "", "6300"),
    MerchantNode(r"THE HOME DEPOT|\bHOME DEPOT\b", "Home Depot", "6600", "vendor", "supplies", "homedepot.com", "5200"),
    MerchantNode(r"\bCOSTCO\b", "Costco", "6600", "vendor", "supplies", "costco.com", "5300"),
    MerchantNode(r"\bSHOPEE\b", "Shopee", "6600", "vendor", "supplies", "shopee.com.my", "5399"),
    MerchantNode(r"\bLAZADA\b", "Lazada", "6600", "vendor", "supplies", "lazada.com.my", "5399"),
    MerchantNode(r"TOUCH ?'?N ?'?GO|\bTNG EWALLET\b", "Touch 'n Go", "6600", "vendor", "supplies", "touchngo.com.my", "4784"),
    MerchantNode(r"\bPETRONAS\b|\bSHELL (OIL|SERVICE|STATION|MALAYSIA)\b|\bCALTEX\b|\bPETRON\b|\bCHEVRON\b|\bEXXON\b|\bMOBIL\b", "Fuel", "6400", "vendor", "fuel", "", "5541"),
    MerchantNode(r"\bSP\+ PARKING\b|\bPARKWHIZ\b|\bSPOTHERO\b|\bPARKING\b|\bFASTRAK\b|E-?ZPASS|\bTOLL\b", "Parking", "6400", "vendor", "fuel", "", "7523"),
    MerchantNode(r"OLIVE GARDEN|CHEESECAKE FACTORY|\bMCDONALD|\bKFC\b|\bSUBWAY \d|PIZZA HUT|DOMINO'?S|\bNANDO'?S\b|\bOLDTOWN\b|SECRET RECIPE|TEALIVE|ZUS COFFEE", "Restaurant", "6410", "vendor", "meals", "", "5812"),
    MerchantNode(r"IRS USATAXPYMT|\bEFTPS\b|\bIRS\b", "Internal Revenue Service", "6800", "vendor", "taxes", "irs.gov", "9311"),

    # ---- Banking, Cards, Taxes & Financing ----
    MerchantNode(r"BREX (PAYMENT|AUTOPAY)", "Brex", "2000", "vendor", "credit_card", "brex.com", "6012"),
    MerchantNode(r"RAMP (PAYMENT|AUTOPAY|STATEMENT)", "Ramp", "2000", "vendor", "credit_card", "ramp.com", "6012"),
    MerchantNode(r"AMEX EPAYMENT|AMERICAN EXPRESS AUTOPAY", "American Express", "2000", "vendor", "credit_card", "americanexpress.com", "6012"),
    MerchantNode(r"WIRE FEE|SERVICE FEE|MONTHLY FEE|OVERDRAFT FEE|FX FEE|BANK CHARGE", "Bank Fees", "6800", "vendor", "bank_fees", "", "6012"),
    MerchantNode(r"DELAWARE (DIV|CORP|FRANCHISE)|IRS USATAXPYMT|EFTPS|FRANCHISE TAX|\bLHDN\b|\bIRAS\b", "Taxes & Filing Fees", "6800", "vendor", "taxes", "", "9311"),
    MerchantNode(r"INTEREST (PAYMENT|EARNED|CREDIT)|TREASURY YIELD", "Mercury", "4900", "other", "interest", "mercury.com", "6012"),
    MerchantNode(r"STRIPE (TRANSFER|PAYOUT)", "Stripe", "4000", "customer", "revenue", "stripe.com", "6012"),
    MerchantNode(r"SQUARE INC (DEPOSIT|PAYOUT)|\bSQ (DEPOSIT|PAYOUT)\b|SQUARE (DEPOSIT|PAYOUT)", "Square", "4000", "customer", "revenue_tx", "squareup.com", "6012"),

    # ---- Venture / Equity Investors ----
    MerchantNode(
        r"SEQUOIA|ANDREESSEN|A16Z|ACCEL|BENCHMARK|Y COMBINATOR|INDEX VENTURES|FOUNDERS FUND|LIGHTSPEED|GREYLOCK|BESSEMER|KHOSLA|GENERAL CATALYST|THRIVE CAPITAL|FIRST ROUND",
        None,
        "3100",
        "investor",
        "equity",
        "",
        "6211",
    ),
]

# Backward-compatible tuple list for any callers inspecting MERCHANTS directly.
MERCHANTS: list[tuple[str, str | None, str, str]] = [
    (m.pattern, m.canonical_name, m.account_code, m.kind) for m in MERCHANT_GRAPH
]

_COMPILED: list[tuple[re.Pattern, MerchantNode]] = [(re.compile(m.pattern, re.I), m) for m in MERCHANT_GRAPH]


_DELIVERY = {"DoorDash", "Uber Eats", "Grubhub", "GrabFood", "Foodpanda"}


def lookup_rich(text: str) -> MerchantNode | None:
    """Return the matching MerchantNode from Kira's cross-company merchant graph, or None. A delivery app in front of
    a known restaurant ("DOORDASH*CHIPOTLE") is the restaurant, as Kira names the party."""
    if not text:
        return None
    hits = [node for rx, node in _COMPILED if rx.search(text)]
    if not hits:
        return None
    if hits[0].canonical_name in _DELIVERY:
        inner = next((n for n in hits[1:] if n.category_hint == "meals" and n.canonical_name not in _DELIVERY), None)
        if inner:
            return inner
    return hits[0]


# Nodes whose canonical name describes a kind of merchant, not the merchant: the party is named from the descriptor
# (Kira names Comcast "Comcast", not "Telecom & Internet"). Bank fees and interest have no party on Kira.
_GENERIC = {"Utilities", "Telecom & Internet", "Health Insurance", "Statutory Payroll Contributions", "Car Rental",
            "Coffee Shop", "Legal Counsel", "Accounting Services", "Audit & Advisory", "Office Supplies",
            "Shipping & Postage", "Hardware & Equipment", "Business Insurance", "Insurance", "Fuel",
            "Taxes & Filing Fees", "Expedia / Booking", "Parking", "Restaurant", "Retirement Fund (401)"}
_NO_PARTY = {"bank_fees", "interest"}
_ACRONYMS = {"SP+ PARKING": "SP+ Parking", "CELCOMDIGI": "CelcomDigi", "CELCOM DIGI": "CelcomDigi", "U MOBILE": "U Mobile",
             "YES 4G": "Yes", "TNB": "TNB", "TENAGA NASIONAL": "TNB", "PG&E": "PG&E", "PACIFIC GAS": "PG&E", "AT&T": "AT&T", "UPS": "UPS",
             "USPS": "USPS", "DHL": "DHL", "CDW": "CDW", "PWC": "PwC", "KPMG": "KPMG", "LHDN": "LHDN", "IRAS": "IRAS",
             "KWSP": "KWSP", "EPF": "KWSP", "SOCSO": "PERKESO", "PERKESO": "PERKESO", "CPF BOARD": "CPF Board",
             "SP GROUP": "SP Group", "TM UNIFI": "TM Unifi", "B&H PHOTO": "B&H Photo", "IKEA": "IKEA",
             "BOOKING.COM": "Booking.com"}


def party_label(node: MerchantNode, raw: str) -> str:
    """The party name a merchant-graph hit gives: the canonical brand, the brand found in the descriptor for
    kind-of-merchant nodes, or "" where Kira leaves the party empty."""
    if node.category_hint in _NO_PARTY:
        return ""
    if node.canonical_name and node.canonical_name not in _GENERIC:
        return node.canonical_name
    m = re.search(node.pattern, raw or "", re.I)
    if not m:
        return node.canonical_name or ""
    hit = re.sub(r"\s+", " ", m.group(0).strip().upper())
    if hit in _ACRONYMS:
        return _ACRONYMS[hit]
    return " ".join(w if len(w) <= 2 else w.capitalize() for w in hit.split())


# Kira' default categories for each kind of merchant, best first: what Kira' global model booked in the Developer
# Sandbox on 2026-11-27; kinds it wasn't shown map to the closest Kira category by name. Used when the books don't
# carry Kira's own demo account codes (e.g. a business started fresh on Kira' chart).
_KIRA_CATEGORIES: dict[str, tuple[str, ...]] = {
    "hosting": ("Business Applications & Software", "Hosting Fees"),
    "processing": ("Bank Fees", "Payment Processing Fees"),  # Kira: STRIPE BILLING FEE -> Bank Fees
    "payroll": ("Salaries", "Payroll Expenses"),
    "benefits": ("Employee Benefits", "Payroll Expenses"),
    "software": ("Business Applications & Software",),
    "contractors": ("Consultants and Contractors", "Professional Fees"),
    "office": ("Utilities", "Facilities"),
    "marketing": ("Advertising", "Sales & Marketing"),
    "travel": ("Travel & Entertainment",),
    "fuel": ("Ground Transportation", "Travel & Entertainment"),
    "meals": ("Meals", "Travel & Entertainment"),
    "legal": ("Legal", "Professional Fees"),
    "supplies": ("Office Supplies", "Supplies & Materials"),
    "equipment": ("Computers Expense", "Supplies & Materials"),
    "insurance": ("Insurance", "General Operations"),
    "credit_card": ("Uncategorized Liabilities", "Credit Cards"),
    "bank_fees": ("Bank Fees", "General Operations"),
    "taxes": ("Taxes",),
    "interest": ("Interest & Dividends", "Other Miscellaneous Income"),
    "revenue": ("Sales Revenue",),
    "revenue_tx": ("Transaction Revenue", "Sales Revenue"),
    # Kira booked "INCOMING WIRE SEQUOIA CAPITAL SAFE" to Convertible Notes - Principal
    "equity": ("Convertible Notes - Principal", "SAFEs", "Preferred Stock", "Common Stock"),
}
_AIRLINES = re.compile(r"AIR|EMIRATES|JETBLUE|SOUTHWEST", re.I)
_LODGING = {"Marriott", "Hilton", "Hyatt", "Airbnb", "Expedia / Booking"}
_RENT = {"WeWork", "Regus", "Industrious"}
_AD_NETWORKS = {"Google Ads", "LinkedIn", "Meta Ads", "TikTok Ads", "X Ads", "Reddit Ads"}


def kira_categories(node: MerchantNode, raw: str = "") -> tuple[str, ...]:
    """Kira category names for a merchant-graph hit, best first."""
    name, hint, text = node.canonical_name or "", node.category_hint, (raw or "").upper()
    if hint == "travel":
        if name in _LODGING:
            return ("Lodging", "Travel & Entertainment")
        if _AIRLINES.search(name):
            return ("Airfare", "Travel & Entertainment")
        return ("Ground Transportation", "Travel & Entertainment")
    if hint == "payroll" and re.search(r"\bFEES?\b", text):
        return ("Payroll Processing Fees", "Payroll Expenses")
    if hint == "benefits":
        if name == "Health Insurance":
            return ("Health Insurance", "Employee Benefits")
        if "401" in name:
            return ("Retirement Contributions", "Employee Benefits")
        return ("Employer Payroll Taxes", "Payroll Expenses")
    if hint == "office" and name in _RENT:
        return ("Rent", "Facilities")
    if hint == "marketing":
        if name == "Eventbrite":
            return ("Conference and Trade Shows", "Sales & Marketing")
        if name == "SwagUp":
            return ("Promotional Items and Gifts", "Sales & Marketing")
        if name not in _AD_NETWORKS:
            return ("Business Applications & Software", "Sales & Marketing")
    if hint == "legal" and name in {"Pilot", "Accounting Services", "Audit & Advisory"}:
        return ("Tax & Accounting", "Professional Fees")
    if hint == "supplies" and name == "Shipping & Postage":  # Kira: FEDEX -> Office Supplies
        return ("Office Supplies", "Other Supplies & Materials")
    return _KIRA_CATEGORIES.get(hint, ())


def lookup(text: str) -> tuple[str | None, str, str] | None:
    """Return (canonical_name|None, account_code, kind) for the first matching merchant, else None."""
    node = lookup_rich(text)
    if not node:
        return None
    return node.canonical_name, node.account_code, node.kind
