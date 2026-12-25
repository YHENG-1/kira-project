"""Sending email: the one-time sign-in links (Kira signs people in with these, never a password).

Mail goes out through the SMTP server set on Kira’s email page (/kira/email) (host, port, user, sender; the password is kept in
Windows Credential Manager, never in a database) or through KIRA_SMTP_* environment variables. With no server set
up, an email is kept in the platform outbox only, and someone on the computer running Kira can open it from the
"Please check your email!" screen — so nobody is locked out before email is set up.
"""
from __future__ import annotations

import base64
import html
import os
import re
import smtplib
import ssl
from datetime import datetime
from email.message import EmailMessage, MIMEPart
from pathlib import Path

from sqlalchemy.orm import Session

from . import platform

KEYRING_SERVICE = os.getenv("KIRA_SMTP_KEYRING", "kira-smtp")
FIELDS = ("host", "port", "user", "sender", "security")


def _keyring():
    import keyring

    return keyring


def config(db: Session) -> dict:
    """The mail server settings (environment first, then Settings). The password is never returned."""
    out = {f: os.getenv(f"KIRA_SMTP_{f.upper()}") or platform.setting(db, f"smtp_{f}") for f in FIELDS}
    out["port"] = int(out["port"] or (465 if out["security"] == "ssl" else 587))
    out["security"] = out["security"] or ("ssl" if out["port"] == 465 else "starttls")
    out["sender"] = out["sender"] or out["user"] or ""
    return out


def _password(user: str) -> str:
    env = os.getenv("KIRA_SMTP_PASSWORD")
    if env:
        return env
    try:
        return _keyring().get_password(KEYRING_SERVICE, user) or ""
    except Exception:
        return ""


def _smtp_ready(db: Session) -> bool:
    c = config(db)
    return bool(c["host"] and c["sender"])


def transport(db: Session) -> str:
    """How email goes out: "gmail" (a connected Gmail account, through the Gmail API), "smtp", or "" (outbox only)."""
    from . import google_auth

    if google_auth.gmail_sender(db) and google_auth.is_ready(db):
        return "gmail"
    return "smtp" if _smtp_ready(db) else ""


def sending_mailbox(db: Session, mailbox: str) -> str:
    """The Gmail mailbox an email goes from: a notification uses the notifications mailbox when it's connected, else
    the onboarding one (which sign-in links and invitations always use)."""
    from . import google_auth

    if mailbox == "notifications" and google_auth.gmail_sender(db, "notifications"):
        return "notifications"
    return "onboarding"


def is_configured(db: Session) -> bool:
    return bool(transport(db))


def save_config(db: Session, host: str, port: int, user: str, sender: str, security: str, password: str | None) -> None:
    for key, value in (("host", host), ("port", str(port or "")), ("user", user), ("sender", sender), ("security", security)):
        platform.set_setting(db, f"smtp_{key}", (value or "").strip())
    db.commit()
    if password:
        _keyring().set_password(KEYRING_SERVICE, user.strip(), password)


def failure_text(e: Exception, to: str) -> str:
    """Why an email didn't go, in words a person can act on (shown when an invite or link isn't sent)."""
    def reply(code, msg) -> str:
        text = msg.decode("utf-8", "replace") if isinstance(msg, bytes) else str(msg)
        return f"{code} {' '.join(text.split())}".strip()

    if isinstance(e, smtplib.SMTPRecipientsRefused):
        why = "; ".join(reply(*v) for v in e.recipients.values())
        return f"The mail server refused {to} ({why})."
    if isinstance(e, smtplib.SMTPSenderRefused):
        return f"The mail server refused the sending address ({reply(e.smtp_code, e.smtp_error)})."
    if isinstance(e, smtplib.SMTPAuthenticationError):
        return "The mail server didn't accept Kira's sign-in. Kira’s mail server settings need checking."
    if isinstance(e, smtplib.SMTPResponseException):
        return f"The mail server said: {reply(e.smtp_code, e.smtp_error)}."
    if isinstance(e, (smtplib.SMTPConnectError, smtplib.SMTPServerDisconnected, ConnectionError, TimeoutError, OSError)):
        return "Kira couldn't reach the mail server. Kira’s mail server settings need checking."
    return str(e) or e.__class__.__name__


def send(db: Session, to: str, subject: str, html_body: str, text_body: str, mailbox: str = "onboarding") -> platform.OutboxEmail:
    """Send an email (or keep it in the outbox when no server is set up). Returns the outbox record. `mailbox` is
    "onboarding" (sign-in links, invitations) or "notifications"."""
    record = platform.OutboxEmail(to=to, subject=subject, html=html_body, text=text_body)
    db.add(record)
    db.flush()
    how = transport(db)
    if how == "gmail":
        from . import google_auth

        try:
            box = sending_mailbox(db, mailbox)
            if box == "onboarding":
                google_auth.send_with_gmail(db, to, subject, html_body, text_body)
            else:
                google_auth.send_with_gmail(db, to, subject, html_body, text_body, mailbox=box)
            record.sent = True
        except Exception as e:  # kept in the outbox, as when SMTP fails
            record.error = failure_text(e, to)[:500]
    elif how == "smtp":
        c = config(db)
        msg = build_message(subject, c["sender"], to, text_body, html_body)
        try:
            if c["security"] == "ssl":
                server = smtplib.SMTP_SSL(c["host"], c["port"], context=ssl.create_default_context(), timeout=20)
            else:
                server = smtplib.SMTP(c["host"], c["port"], timeout=20)
                if c["security"] == "starttls":
                    server.starttls(context=ssl.create_default_context())
            with server:
                password = _password(c["user"])
                if c["user"] and password:
                    server.login(c["user"], password)
                server.send_message(msg)
            record.sent = True
        except Exception as e:  # shown on the check-your-email screen; the link stays in the outbox
            record.error = failure_text(e, to)[:500]
    db.commit()
    return record


# ---------------------------------------------------------------- building and sending a message
ASSETS = Path(__file__).with_name("email_assets")
CID = re.compile(r"cid:([A-Za-z0-9_.-]+)")


def _asset(cid: str) -> Path | None:
    """cid:kira-logo → kira-logo.png; cid:kira-initial-K → initials/K.png."""
    if cid == "kira-logo":
        return ASSETS / "kira-logo.png"
    if cid.startswith("kira-initial-"):
        return ASSETS / "initials" / f"{cid[len('kira-initial-'):]}.png"
    return None


def build_message(subject: str, sender: str, to: str, text_body: str, html_body: str) -> EmailMessage:
    """A text + HTML email whose images (cid:…) travel inside it, so mail apps show them without Kira being online."""
    images = [(cid, path) for cid in dict.fromkeys(CID.findall(html_body)) if (path := _asset(cid)) and path.is_file()]
    body = MIMEPart() if images else EmailMessage()
    body.set_content(text_body)
    body.add_alternative(html_body, subtype="html")
    if not images:
        msg = body
    else:
        # Gmail's own layout for inline images (otherwise Gmail lists them as attachments): multipart/related holding
        # the text/HTML alternative first, then each image with its Content-ID and X-Attachment-Id.
        msg = EmailMessage()
        msg.set_type("multipart/related")
        msg.set_param("type", "multipart/alternative")
        msg.attach(body)
        for cid, path in images:
            img = MIMEPart()
            img.set_content(path.read_bytes(), maintype="image", subtype="png", cid=f"<{cid}>", filename=path.name, disposition="inline")
            img["X-Attachment-Id"] = cid
            msg.attach(img)
    msg["Subject"], msg["From"], msg["To"] = subject, sender, to
    return msg


def inline_images(html_body: str) -> str:
    """The same email for a browser (the outbox): cid: images become data: URLs."""
    def data(m: re.Match) -> str:
        path = _asset(m.group(1))
        return f"data:image/png;base64,{base64.b64encode(path.read_bytes()).decode()}" if path and path.is_file() else m.group(0)

    return CID.sub(data, html_body)


# ---------------------------------------------------------------- the emails
FONT = "font-family:'Avenir', Arial, sans-serif"
# Kira' email head: client resets and the phone layout (max-width 480px).
HEAD = """<meta http-equiv="Content-type" content="text/html; charset=utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<meta name="format-detection" content="date=no" /><meta name="format-detection" content="address=no" />
<meta name="format-detection" content="telephone=no" /><meta name="x-apple-disable-message-reformatting" />
<style type="text/css" media="screen">
body { padding:0 !important; margin:0 auto !important; display:block !important; min-width:100% !important; width:100% !important; background:#eaf2ff; -webkit-text-size-adjust:none }
a { color:#32497F; text-decoration:none }
p { margin:0 !important }
table { mso-table-lspace:0pt; mso-table-rspace:0pt; }
img { margin:0 !important; -ms-interpolation-mode:bicubic; }
img, a img { border:0; outline:none; text-decoration:none; }
a[x-apple-data-detectors] { color:inherit !important; text-decoration:none !important; font-size:inherit !important; font-family:inherit !important; font-weight:inherit !important; line-height:inherit !important; }
u + #body a { color:inherit !important; font-size:inherit !important; font-family:inherit !important; font-weight:inherit !important; line-height:inherit !important; }
.btn a { display:block; text-decoration:none; }
@media only screen and (max-device-width: 480px), only screen and (max-width: 480px) {
  .mpy-40 { padding-top:40px !important; padding-bottom:40px !important; }
  .mpx-20 { padding-left:20px !important; padding-right:20px !important; }
  .m-shell { width:100% !important; min-width:100% !important; }
  .m-hide { display:none !important; width:0 !important; height:0 !important; font-size:0 !important; line-height:0 !important; min-height:0 !important; }
}
</style>"""
LOGO_IMG = '<img src="cid:kira-logo" width="112" height="33" border="0" alt="Kira" style="display:block" />'
LOGO = f'<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 28px"><tr><td>{LOGO_IMG}</td></tr></table>'


def _initial(name: str) -> str:
    """The initials image for a name (Kira' initials/v1/<letter>.png): its first letter or digit, else K."""
    ch = next((c for c in (name or "").strip().upper() if c.isascii() and c.isalnum()), "K")
    return f"cid:kira-initial-{ch}"


def _preheader(text: str) -> str:
    return (f'<tr class="m-hide" style="mso-hide: all;"><td style="font-size: 0pt; line-height: 0pt;">{html.escape(text)}</td></tr>'
            '<tr class="m-hide" style="mso-hide: all;"><td style="font-size: 0pt; line-height: 0pt;">' + "&#8199;&#847; " * 60 + "</td></tr>")


def _card(title: str, paragraphs: list[str], button: str, url: str, support: str) -> str:
    """Kira' sign-in email: logo on a pale blue band, a white rounded card, a title, two paragraphs, an italic
    'did not request' note and a green button."""
    body = "".join(f'<p style="margin:0 0 26px;color:#32497f;font:400 20px/27px Arial,sans-serif">{p}</p>' for p in paragraphs)
    return f"""<!doctype html><html lang="en"><head>{HEAD}</head><body class="body" id="body" style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e9f0fd;padding:36px 16px 0">
<tr><td align="center">
{LOGO}
<table role="presentation" width="510" cellpadding="0" cellspacing="0" class="m-shell" style="max-width:510px;width:100%;background:#fdfdfd;border:1px solid #dfe6f5;border-radius:16px">
<tr><td class="mpy-40 mpx-20" style="padding:62px 66px 64px">
<h1 style="margin:0 0 34px;color:#2c3e76;font:700 28px/34px Arial,sans-serif">{title}</h1>
{body}
<p style="margin:0 0 34px;color:#32497f;font:italic 400 14px/29px Arial,sans-serif">If you did not request this link, contact us at<br>{html.escape(support)}</p>
<a href="{html.escape(url, quote=True)}" style="display:inline-block;padding:12px 27px;border-radius:24px;background:#00ffbe;color:#223358;font:700 16px/21px Arial,sans-serif;text-decoration:none">{button}</a>
</td></tr></table>
<div style="height:36px"></div>
</td></tr></table></body></html>"""


def sign_in_email(url: str, support: str) -> tuple[str, str, str]:
    subject = "Your Kira sign-in link"
    paragraphs = [
        "Here is your one-time link to access Kira without a password.",
        "This link will expire after use. A friendly reminder to keep this email private!",
    ]
    text = f"Welcome Back to Kira!\n\n{paragraphs[0]}\n{paragraphs[1]}\n\nLaunch Kira: {url}\n\nIf you did not request this link, contact us at {support}\n"
    return subject, _card("Welcome Back to Kira!", paragraphs, "Launch Kira", url, support), text


KIRA_AVATAR_PALETTE = ["#7597E8", "#FF9F5A", "#26CD73", "#FF4FA4", "#31D0E6", "#EC7474", "#5868F5", "#649863", "#BA5AB6", "#3C96FF",
                         "#9F8050", "#594398", "#B53E3E", "#317533", "#C87343", "#3159A6", "#CE4C8A", "#79B355", "#845FB3", "#223F6A",
                         "#E76548", "#11A242", "#AF5400", "#1018D6", "#655047", "#184B00"]


def _avatar_color(name: str) -> str:
    """Kira' ColorIcon colour (the same rule as frontend/src/api.ts getKiraAvatarColor)."""
    ch = (name or "").strip()[:1].upper()
    if not ch:
        return KIRA_AVATAR_PALETTE[0]
    return KIRA_AVATAR_PALETTE[max(0, ord(ch) - 13) % len(KIRA_AVATAR_PALETTE)]


def invite_email(url: str, org_name: str, inviter_first: str, inviter_name: str, support: str, *, note: str = "",
                 subject: str = "") -> tuple[str, str, str]:
    """The invitation email. `note` replaces the grey note (an accounting firm's own message to its client)."""
    first = inviter_first or inviter_name or "Your teammate"
    full = inviter_name or first
    subject = subject or f"{first} has invited you to join {org_name} on Kira"
    e = html.escape
    font = "font-family:'Avenir',Arial,sans-serif"
    body = f"""<!doctype html><html lang="en"><head>{HEAD}</head><body class="body" id="body" style="margin:0;padding:0;background:#e9f2ff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#e9f2ff">
<tr><td align="center" style="padding:24px 10px 0">
<table role="presentation" width="474" cellpadding="0" cellspacing="0" border="0" class="m-shell" style="width:474px;max-width:100%">
<tr><td style="padding-bottom:24px">{LOGO_IMG}</td></tr>
<tr><td style="border-radius:16px 16px 0 0;background:#2490ce;background-image:linear-gradient(180deg,#2196f3 0%,#3a7bd5 100%);padding:21px 24px 14px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
  <td style="border-radius:8px;background:rgba(255,255,255,0.12);padding:13px 12px;{font};font-weight:bold;font-size:18px;line-height:22px;color:#ffffff">Welcome to Kira!</td>
  </tr></table></td></tr>
<tr><td style="border-radius:0 0 16px 16px;background:#ffffff;padding:0 24px 24px;border:1px solid #cae0ff;border-top:0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #cae0ff;border-radius:12px;margin-top:-1px">
  <tr><td style="padding:22px 24px 0">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px"><tr>
      <td width="48" style="padding-right:12px;font-size:0pt;line-height:0pt"><img src="{_initial(full)}" width="48" height="48" border="0" alt="" style="display:block;border-radius:100px" /></td>
      <td><div style="font-weight:bold;color:#32497f;{font};font-size:18px;line-height:20px">{e(full)}</div>
          <div style="color:#32497f;{font};font-size:14px;line-height:16px">{e(org_name)}</div></td>
    </tr></table>
    <div style="color:#32497f;{font};font-size:18px;line-height:25px;padding-bottom:24px"><b>{e(first)}</b> from <b>{e(org_name)}</b> has invited you to join them on Kira. To get started, accept their invite.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:23px"><tr>
      <td align="center" bgcolor="#00ffbe" style="border-radius:50px;background:#00ffbe"><a href="{e(url)}" style="display:block;padding:15px 24px;{font};font-weight:bold;font-size:14px;line-height:18px;color:#223358;text-decoration:none">Accept Invite</a></td>
    </tr></table>
  </td></tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;border-radius:12px;background:#f3f5f9"><tr>
    <td style="color:#32497f;{font};font-size:14px;line-height:19px;padding:24px">{e(note).replace(chr(10), "<br>") if note.strip() else f"Hi there,<br><br>Excited to introduce you to Kira!<br><br>We are using their platform to manage our accounting.<br><br>{e(first)}"}</td>
  </tr></table>
</td></tr>
<tr><td style="padding:8px 8px 40px;font-weight:500;color:#32497f;{font};font-size:10px;line-height:14px">Questions? Contact us at {e(support)}.</td></tr>
</table></td></tr></table></body></html>"""
    text = (f"Welcome to Kira!\n\n{full} — {org_name}\n\n{first} from {org_name} has invited you to join them on Kira. To get started, accept their invite.\n\n"
            f"Accept Invite: {url}\n\n" + (note.strip() + "\n" if note.strip() else f"Hi there,\nExcited to introduce you to Kira!\nWe are using their platform to manage our accounting.\n{first}\n")
            + f"\nQuestions? Contact us at {support}\n")
    return subject, body, text


def client_access_email(url: str, inviter_name: str, firm_name: str, clients: list[str], support: str) -> tuple[str, str, str]:
    """Kira' "You're invited" email (sent when a firm invites a colleague with access to a client): the inviter's
    initials and firm, "<b>X</b> added you to a client on Kira:", the client, and View <client>."""
    e = html.escape
    name = inviter_name or "Your colleague"
    first = name.split()[0]
    one = len(clients) == 1
    subject = f"{first} invited you to {clients[0]}" if one else f"{first} invited you to {len(clients)} clients"
    button = f"View {clients[0]}" if one else "View Clients"
    lead = f"<strong>{e(name)}</strong> added you to {'a client' if one else 'clients'} on Kira:\n<br/><br/>\n" + "<br/>".join(e(c) for c in clients)
    year = datetime.now().year
    body = f"""<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html lang="en" xmlns="http://www.w3.org/1999/xhtml"><head>{HEAD}<title>Kira</title></head>
<body class="body" id="body" style="padding:0 !important; margin:0 auto !important; display:block !important; min-width:100% !important; width:100% !important; background:#eaf2ff; -webkit-text-size-adjust:none;">
<center>
<table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin: 0; padding: 0; width: 100%; height: 100%;" bgcolor="#eaf2ff">
{_preheader(f"{first} invited you to {'a client' if one else 'clients'} on Kira")}
<tr><td style="margin: 0; padding: 0; width: 100%; height: 100%;" align="center" valign="top">
<table width="480" border="0" cellspacing="0" cellpadding="0" class="m-shell">
<tr><td style="padding: 24px 13px;">
<table width="100%" border="0" cellspacing="0" cellpadding="0">
<tr><td style="padding-bottom: 22px;"><a href="{e(url, quote=True)}" target="_blank">{LOGO_IMG}</a></td></tr>
<tr><td class="mpy-40 mpx-20" style="border: 1px solid #CAE0FF; border-radius: 16px; padding-top: 62px; padding-bottom: 58px; padding-left: 60px; padding-right: 60px;" bgcolor="#fffffe">
<table width="100%" border="0" cellspacing="0" cellpadding="0">
<tr><td style="font-weight: bold; color:#32497F; {FONT}; text-align:left; font-size: 24px; line-height: 28px; padding-bottom: 26px;">You&#39;re invited</td></tr>
<tr><td style="padding-bottom: 22px;" align="left">
<table border="0" cellspacing="0" cellpadding="0"><tr>
<td width="50" style="font-size:0pt; line-height:0pt; text-align:left;"><img src="{_initial(name)}" style="border-radius: 100px;" width="50" height="50" border="0" alt="" /></td>
<td style="padding-left: 12px;"><table width="100%" border="0" cellspacing="0" cellpadding="0">
<tr><td style="font-weight: bold; color:#32497F; {FONT}; text-align:left; font-size: 18px; line-height: 24px;">{e(name)}</td></tr>
<tr><td style="color:#32497F; {FONT}; text-align:left; font-size: 14px; line-height: 18px;">{e(firm_name)}</td></tr>
</table></td>
</tr></table>
</td></tr>
<tr><td style="color:#32497F; {FONT}; text-align:left; font-size: 18px; line-height: 24px; padding-bottom: 24px;">{lead}</td></tr>
<tr><td align="left"><table border="0" cellspacing="0" cellpadding="0"><tr><td>
<table border="0" cellspacing="0" cellpadding="0" style="border-radius: 100px;" bgcolor="#00FFBE"><tr>
<td class="btn" style="font-weight: bold; {FONT}; text-align:center; mso-padding-alt:11px 24px; font-size: 14px; line-height: 18px; color:#223358;">
<a href="{e(url, quote=True)}" target="_blank" style="display: block; padding: 11px 24px; text-decoration:none; color:#223358;">{e(button)}</a>
</td></tr></table>
</td></tr></table></td></tr>
</table>
</td></tr>
<tr><td><table width="100%" border="0" cellspacing="0" cellpadding="0"><tr>
<td style="color:#32497F; {FONT}; text-align:left; font-size: 10px; line-height: 14px; padding-top: 24px; padding-bottom: 24px;">&copy; {year} Kira. All rights reserved.<br />Questions? Contact us at {e(support)}.</td>
</tr></table></td></tr>
</table>
</td></tr></table>
</td></tr>
</table>
</center>
</body></html>"""
    text = f"{name} added you to {'a client' if one else 'clients'} on Kira:\n\n" + "\n".join(clients) + f"\n\n{button}: {url}\n\nQuestions? Contact us at {support}\n"
    return subject, body, text


def sign_up_email(url: str, support: str) -> tuple[str, str, str]:
    subject = "Finish creating your Kira account"
    paragraphs = [
        "Here is your one-time link to create your Kira account without a password.",
        "This link will expire after use. A friendly reminder to keep this email private!",
    ]
    text = f"Welcome to Kira!\n\n{paragraphs[0]}\n{paragraphs[1]}\n\nLaunch Kira: {url}\n\nIf you did not request this link, contact us at {support}\n"
    return subject, _card("Welcome to Kira!", paragraphs, "Launch Kira", url, support), text
